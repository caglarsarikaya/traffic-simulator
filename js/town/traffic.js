// Cars on the road network.
//
// Every car follows a path of tiles and keeps a safe gap to the car ahead
// (a simplified Intelligent Driver Model). Junctions let one car through at a
// time, a full car park makes visitors wait on the road, and slow roads cap how
// many cars can pass. Jams therefore emerge from the layout, they are never
// scripted. The world decides who comes and where they shop; this module only
// moves them.

import { CAR_LEN, ROADS, TRAFFIC as T } from './data.js';
import { NN, tk, tx, ty } from './roads.js';

const COLORS = ['#e74c3c', '#3498db', '#f1c40f', '#ecf0f1', '#2ecc71', '#9b59b6', '#e67e22', '#1abc9c', '#34495e', '#c0392b'];

/**
 * @typedef {object} Car
 * @property {number} id
 * @property {number[]} path tile ids; the last one may be a shop tile
 * @property {number} i index of the segment path[i] → path[i+1]
 * @property {number} s progress along that segment, 0..1
 * @property {number} v speed, tiles/s
 * @property {number|null} target building id the driver wants to visit
 * @property {number} exitTo tile id where the driver leaves the map
 * @property {number} frus frustration 0..1
 * @property {number} stuck s standing still
 * @property {number} wait s waiting for a parking space
 * @property {number|null} lock junction tile this car holds
 * @property {string|null} cause why this car is crawling right now (see World#complain), or null
 * @property {boolean} visited
 * @property {number} wx world x for drawing
 * @property {number} wy world y for drawing
 * @property {number} dirX
 * @property {number} dirY
 */

/**
 * @typedef {object} Shopper a customer inside a shop
 * @property {number} t s left inside
 * @property {number} exitTo
 * @property {string} color
 * @property {number} frus
 */

export class Traffic {
  /** @param {import('./world.js').World} world */
  constructor(world) {
    this.w = world;
    /** @type {Car[]} */
    this.cars = [];
    this.locks = new Map(); // junction tile → car id
    this.nextId = 1;
    this.arrivalAcc = 0;
    /** Travellers waiting to drive in, per gate tile. */
    this.entryQueue = new Map();
  }

  /** Cars waiting at the town limits. */
  get waiting() {
    let n = 0;
    for (const v of this.entryQueue.values()) n += v;
    return n;
  }

  speedAt(k) {
    const l = this.w.roads.levels[k];
    return l ? ROADS[l].speed : T.driveway;
  }

  segKey(c) {
    return c.path[c.i] * NN + c.path[c.i + 1];
  }

  newCar(props) {
    /** @type {Car} */
    const c = { id: this.nextId++, i: 0, s: 0, v: 0, target: null, frus: 0, stuck: 0, wait: 0, lock: null, cause: null, visited: false, wx: 0, wy: 0, dirX: 0, dirY: 0, ...props };
    this.cars.push(c);
    return c;
  }

  // ------------------------------------------------------------- entering
  /**
   * Where a traveller leaves town: usually a gate near `at` (people don't
   * cross all of Manhattan for nothing), sometimes anywhere. Never back out
   * through `not` if there is another way.
   */
  pickExit(at, not = null) {
    const w = this.w;
    const gates = w.gates.filter((g) => g !== not);
    if (!gates.length) return not;
    const d = w.roads.dist(at);
    const weights = gates.map((g) => (d[g] >= 0 ? 1 / (1 + (d[g] / 8) ** 2) : 0));
    let r = w.r() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < gates.length; i++) {
      r -= weights[i];
      if (r <= 0) return gates[i];
    }
    return gates[Math.floor(w.r() * gates.length)];
  }

  /** Try to put one waiting traveller on the road at gate tile `from`. */
  spawn(from) {
    const w = this.w;
    const to = this.pickExit(from, from);
    const through = to === from ? null : w.roads.route(from, to);
    if (!(through && through.length >= 2) && this.anyNext(from) == null) return false;
    // Room at the gate: nobody just setting off from it in any direction.
    for (const c of this.cars) if (c.path[c.i] === from && c.s < 0.5) return false;
    const shop = w.pickShop(from);
    let path = through && through.length >= 2 ? through : null;
    let target = null;
    if (shop) {
      const p = w.roads.route(from, shop.entry);
      if (p) {
        path = [...p, tk(shop.x, shop.y)];
        target = shop.id;
      }
    }
    if (!path) return true; // a dead end with nothing to visit: they turn back at once
    // Half the through traffic takes the ring roads around town instead of our streets.
    if (!target && w.r() < 0.5) return true;
    this.newCar({ path, v: this.speedAt(from) * 0.8, target, exitTo: to, color: COLORS[Math.floor(w.r() * COLORS.length)] });
    w.stats.day.visitors++;
    return true;
  }

  /** A shopper is done: back onto the road towards their exit, if there's a gap. */
  enterFromShop(b, p) {
    const w = this.w;
    // Leave by a gate near the shop (or the one planned, if it is still open and close).
    let exit = p.exitTo;
    if (!w.roads.levels[exit] || !w.gates.includes(exit) || w.r() < 0.7) exit = w.gates.length ? this.pickExit(b.entry) : null;
    const path = exit == null ? null : w.roads.route(b.entry, exit);
    if (!path) return true; // nowhere to drive: they simply go home
    const e = b.entry;
    for (const c of this.cars) {
      const a = c.path[c.i];
      const n = c.path[c.i + 1];
      if ((n === e && c.s > 0.72) || (a === e && c.s < 0.22)) return false;
    }
    this.newCar({ path: [tk(b.x, b.y), ...path], s: 0.4, v: 0.3, exitTo: exit, color: p.color, frus: p.frus * 0.5, visited: true });
    return true;
  }

  // -------------------------------------------------------------- removal
  releaseLock(c) {
    if (c.lock != null && this.locks.get(c.lock) === c.id) this.locks.delete(c.lock);
    c.lock = null;
  }

  /** Remove every car whose route uses tile k (the road was demolished). */
  dropRoutesThrough(k) {
    this.cars = this.cars.filter((c) => {
      const hit = c.path.includes(k);
      if (hit) this.releaseLock(c);
      return !hit;
    });
  }

  // ------------------------------------------------------------------ step
  step(dt) {
    const w = this.w;
    this.arrive(dt);

    // Index cars by the segment they are on, sorted front to back.
    const segs = new Map();
    for (const c of this.cars) {
      const key = this.segKey(c);
      let arr = segs.get(key);
      if (!arr) segs.set(key, (arr = []));
      arr.push(c);
    }
    for (const arr of segs.values()) arr.sort((a, b) => a.s - b.s);

    const gone = new Set();
    for (const c of this.cars) {
      const res = this.drive(c, dt, segs);
      if (res) {
        gone.add(c);
        if (res !== 'parked') w.driverLeft(c, res === 'gaveUp');
      }
    }
    if (gone.size) this.cars = this.cars.filter((c) => !gone.has(c));
    for (const c of this.cars) this.place(c);
  }

  /** A road tile next to k (for a car that turns into town at a dead end). */
  anyNext(k) {
    const x = tx(k);
    const y = ty(k);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.w.roads.at(x + dx, y + dy)) return tk(x + dx, y + dy);
    return null;
  }

  // Poisson arrivals, spread over the gates into town.
  arrive(dt) {
    const w = this.w;
    const gates = w.gates;
    // Gates that closed (the road beyond was bought) lose their queue.
    for (const k of this.entryQueue.keys()) if (!gates.includes(k)) this.entryQueue.delete(k);
    if (!gates.length) return;
    this.arrivalAcc += w.arrivalRate() * dt;
    while (this.arrivalAcc >= 1) {
      this.arrivalAcc -= 1 + (w.r() - 0.5) * 0.8;
      const g = gates[Math.floor(w.r() * gates.length)];
      this.entryQueue.set(g, (this.entryQueue.get(g) || 0) + 1);
    }
    for (const [g, n] of this.entryQueue) {
      if (n > 0 && this.spawn(g)) this.entryQueue.set(g, n - 1);
      // Nobody waits forever at the town limits.
      if (this.entryQueue.get(g) > T.entryQueueMax) {
        this.entryQueue.set(g, this.entryQueue.get(g) - 1);
        w.rep = Math.max(0, w.rep - 0.15);
        w.complain('entry', 3);
      }
    }
  }

  /** The car ahead of c and the gap (tiles) to it. */
  leader(c, segs) {
    const a = c.path[c.i];
    const b = c.path[c.i + 1];
    const arr = segs.get(a * NN + b);
    const idx = arr.indexOf(c);
    if (idx < arr.length - 1) return { car: arr[idx + 1], gap: arr[idx + 1].s - c.s - CAR_LEN };
    if (c.i + 2 < c.path.length) {
      const next = segs.get(b * NN + c.path[c.i + 2]);
      if (next && next.length) return { car: next[0], gap: 1 - c.s + next[0].s - CAR_LEN };
    }
    return { car: null, gap: Infinity };
  }

  // A premium road has a turning bay in front of shops: visitors waiting for
  // a parking space pull off the lane instead of blocking it.
  hasBay(entry) {
    return this.w.roads.levels[entry] >= 3;
  }

  /**
   * Move one car. Returns null while it keeps driving, or why it left the road:
   * 'parked' | 'exited' | 'gaveUp'.
   */
  drive(c, dt, segs) {
    const w = this.w;
    const a = c.path[c.i];
    const b = c.path[c.i + 1];
    const v0 = this.speedAt(c.s < 0.5 ? a : b);
    const lead = this.leader(c, segs);
    let gap = lead.gap;
    let why = 'leader'; // what limits this car: 'leader' | 'parking' | 'junction'
    const limit = (g, reason) => {
      if (g < gap) {
        gap = g;
        why = reason;
      }
    };

    // Visitors: wait before the driveway if the car park is full, give up after a while.
    const shop = c.target != null ? w.buildings.get(c.target) : null;
    if (shop) {
      const full = shop.parked.length >= w.lv(shop).slots || !w.isOpen(shop);
      const approaching = c.i + 2 === c.path.length - 1;
      const onDriveway = c.i + 1 === c.path.length - 1;
      if (full && approaching && !this.hasBay(b)) limit(0.95 - c.s, 'parking');
      if (full && onDriveway) limit((this.hasBay(a) ? 0.45 : 0.1) - c.s, 'parking');
      if (full && (approaching || onDriveway) && c.s > 0.5) {
        c.wait += dt;
        if (c.wait > T.parkingPatience && approaching) this.skipShop(c, a, b, shop);
      }
    }

    // Junctions: one car at a time, unless it's a premium (smart) junction.
    if (w.roads.isJunction(b) && w.roads.levels[b] < 3 && c.lock !== b) {
      if (c.s > 0.4 && !this.locks.has(b)) {
        this.releaseLock(c);
        this.locks.set(b, c.id);
        c.lock = b;
      } else limit(T.junctionStop - c.s, 'junction');
    }
    if (c.lock != null && c.lock !== b && (c.lock !== a || c.s > 0.45)) this.releaseLock(c);

    // Car following (IDM-like).
    const sStar = T.minGap + c.v * T.timeGap;
    const g = Math.max(gap, 0.005);
    const acc = Math.max(-10, T.accel * (1 - Math.pow(c.v / v0, 4) - (sStar / g) ** 2));
    c.v = Math.max(0, c.v + acc * dt);
    let ds = c.v * dt;
    if (ds > Math.max(0, gap)) {
      ds = Math.max(0, gap);
      c.v = Math.min(c.v, ds / dt);
    }
    c.s += ds;

    // Mood: crawling is frustrating, and the town learns why.
    if (c.v < 0.35 * v0) {
      c.frus = Math.min(1, c.frus + dt / T.frustrationTime);
      c.cause = this.causeOf(c, why, lead.car, shop, a, b);
      w.complain(c.cause, dt);
    } else c.cause = null;
    c.stuck = c.v < 0.03 ? c.stuck + dt : 0;
    if (c.stuck > T.giveUpAfter) {
      this.place(c);
      this.releaseLock(c);
      w.complain(c.cause || `congestion:${b}`, 10);
      return 'gaveUp';
    }

    while (c.s >= 1 && c.i < c.path.length - 1) {
      c.s -= 1;
      c.i++;
    }
    if (c.i < c.path.length - 1) return null;
    return this.arriveAtEnd(c, shop);
  }

  /**
   * Why a slow car is slow. Queues inherit the cause from the car in front, so
   * a whole jam is blamed on whatever holds its head: a full car park, a
   * junction, or simply too many cars for the road.
   */
  causeOf(c, why, leadCar, shop, a, b) {
    if (why === 'parking') return this.w.isOpen(shop) ? `parking:${shop.id}` : `closed:${shop.id}`;
    if (why === 'junction') return `junction:${b}`;
    if (leadCar && leadCar.cause) return leadCar.cause;
    if (leadCar && leadCar.target != null && leadCar.wait > 0) return `parking:${leadCar.target}`;
    return `congestion:${c.s < 0.5 ? a : b}`;
  }

  // The car park is full: drive on past the shop.
  skipShop(c, a, entry, shop) {
    const rest = this.w.roads.route(entry, c.exitTo);
    if (!rest) return;
    c.path = [a, ...rest];
    c.i = 0;
    c.target = null;
    c.frus = Math.min(1, c.frus + 0.25);
    this.w.events.push({ type: 'full', id: shop.id });
  }

  arriveAtEnd(c, shop) {
    const w = this.w;
    const end = c.path[c.path.length - 1];
    this.releaseLock(c);
    if (shop && tk(shop.x, shop.y) === end) {
      if (w.park(shop, c)) return 'parked';
      if (!w.isOpen(shop)) w.complain(`closed:${shop.id}`, 4);
      // Closed or full on arrival: back out and drive on.
      const rest = w.roads.route(shop.entry, c.exitTo);
      if (!rest) return 'exited';
      c.path = [end, ...rest];
      c.i = 0;
      c.s = 0.5;
      c.target = null;
      c.frus = Math.min(1, c.frus + 0.3);
      return null;
    }
    return 'exited';
  }

  // World position for drawing: on the right-hand side of the road.
  place(c) {
    const a = c.path[c.i];
    const b = c.path[Math.min(c.i + 1, c.path.length - 1)];
    const dx = tx(b) - tx(a);
    const dy = ty(b) - ty(a);
    c.dirX = dx;
    c.dirY = dy;
    c.wx = tx(a) + 0.5 + dx * c.s - dy * T.laneOffset;
    c.wy = ty(a) + 0.5 + dy * c.s + dx * T.laneOffset;
  }
}
