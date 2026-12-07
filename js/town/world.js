// Ghost Town: the rules of the town. Buildings, money, power, fame, reputation,
// goals and saving. Roads live in roads.js and cars in traffic.js. No DOM here,
// so the whole game runs headlessly in Node for balancing.

import { N, HY, GAME_MIN_PER_SEC, ROADS, BUILD, RESTORE_DISCOUNT, BULLDOZE_COST, TOWN_LEVELS, QUESTS, START, TRAFFIC } from './data.js';
import { NN, tk, ty, DIRS, inMap, RoadNetwork } from './roads.js';
import { Traffic } from './traffic.js';
import { ISSUE, normaliseCause, baselineOf, isFixed, describe } from './issues.js';

export { tk, tx, ty } from './roads.js';

export const SAVE_VERSION = 1;

/**
 * @typedef {object} Building
 * @property {number} id
 * @property {string} type key of BUILD
 * @property {number} x
 * @property {number} y
 * @property {number} level 1..3 for shops, 1 otherwise
 * @property {import('./traffic.js').Shopper[]} parked customers inside
 * @property {number} customers
 * @property {number} income
 * @property {number|null} [entry] road tile used as driveway (shops)
 * @property {boolean} [powered]
 */

/** Small deterministic random generator (LCG). */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const emptyDay = () => ({ customers: 0, income: 0, visitors: 0 });

export class World {
  /** @param {object|null} save from World#save(), or null for a new town */
  constructor(save = null, seed = (Math.random() * 1e9) | 0) {
    /** UI notifications: {type: 'coin'|'quest'|'level'|'day'|'gaveUp'|'full'|'upgrade', ...}. The UI drains it. */
    this.events = [];
    /** Recent driver complaints per cause key, cooling down over time (not saved). */
    this.heat = new Map();
    if (save) this.load(save);
    else this.fresh(seed);
    this.roads = new RoadNetwork(this.roadLevels);
    this.traffic = new Traffic(this);
    this.refreshEntries();
    this.recompute();
  }

  // ------------------------------------------------------------------ setup
  fresh(seed) {
    this.seed = seed;
    this.r = rng(seed);
    this.roadLevels = new Uint8Array(NN);
    this.grid = new Int32Array(NN); // building id per tile, 0 = none
    this.scenery = new Uint8Array(NN); // 0 none, 1 cactus, 2 rock, 3 dead tree
    /** @type {Map<number, Building>} */
    this.buildings = new Map();
    this.nextId = 1;
    this.money = START.money;
    this.rep = START.rep;
    this.score = START.rep;
    /** Open complaints the player can fix: {id, key, type, ref, base, title, cold, opened}. */
    this.issues = [];
    this.nextIssue = 1;
    this.time = (6.5 * 60) / GAME_MIN_PER_SEC; // 06:30 on day 1
    this.questIdx = 0;
    this.level = 0;
    this.stats = { customers: 0, income: 0, restored: 0, gaveUp: 0, byType: {}, day: emptyDay(), lastDay: null };
    for (let x = 0; x < N; x++) this.roadLevels[tk(x, HY)] = 1;
    this.place('coffee', ...START.coffee);
    for (const [x, y] of START.ruins) this.place('ruin', x, y);
    for (let k = 0; k < NN; k++) {
      if (this.roadLevels[k] || this.grid[k] || Math.abs(ty(k) - HY) <= 1) continue;
      const v = this.r();
      this.scenery[k] = v < 0.07 ? 1 : v < 0.11 ? 2 : v < 0.13 ? 3 : 0;
    }
  }

  save() {
    return {
      v: SAVE_VERSION,
      seed: this.seed,
      roads: Array.from(this.roadLevels),
      scenery: Array.from(this.scenery),
      buildings: [...this.buildings.values()].map(({ id, type, x, y, level, customers, income }) => ({ id, type, x, y, level, customers, income })),
      nextId: this.nextId,
      money: this.money,
      rep: this.rep,
      score: this.score,
      issues: this.issues,
      nextIssue: this.nextIssue,
      time: this.time,
      questIdx: this.questIdx,
      level: this.level,
      stats: this.stats,
    };
  }

  load(s) {
    if (s?.v !== SAVE_VERSION) throw new Error(`Unsupported save version ${s?.v}`);
    const okGrid = (a) => Array.isArray(a) && a.length === NN;
    if (!okGrid(s.roads) || !okGrid(s.scenery) || !Array.isArray(s.buildings)) throw new Error('Malformed save');
    for (const b of s.buildings) {
      if (!BUILD[b.type] || !inMap(b.x, b.y)) throw new Error(`Malformed building ${JSON.stringify(b)}`);
    }
    this.seed = s.seed;
    this.r = rng(s.seed + Math.floor(s.time));
    this.roadLevels = Uint8Array.from(s.roads);
    this.scenery = Uint8Array.from(s.scenery);
    this.grid = new Int32Array(NN);
    this.buildings = new Map();
    for (const b of s.buildings) {
      this.buildings.set(b.id, { ...b, parked: [] });
      this.grid[tk(b.x, b.y)] = b.id;
    }
    Object.assign(this, { nextId: s.nextId, money: s.money, rep: s.rep, time: s.time, questIdx: s.questIdx, level: s.level, stats: s.stats });
    // Added after save v1 shipped: older saves start with a clean slate.
    this.score = Number.isFinite(s.score) ? s.score : s.rep;
    this.issues = Array.isArray(s.issues) ? s.issues.filter((i) => i && typeof i.key === 'string' && i.base) : [];
    this.nextIssue = s.nextIssue || this.issues.length + 1;
  }

  place(type, x, y, level = 1) {
    /** @type {Building} */
    const b = { id: this.nextId++, type, x, y, level, parked: [], customers: 0, income: 0 };
    this.buildings.set(b.id, b);
    this.grid[tk(x, y)] = b.id;
    this.scenery[tk(x, y)] = 0;
    return b;
  }

  // ---------------------------------------------------------------- queries
  inMap(x, y) {
    return inMap(x, y);
  }
  roadAt(x, y) {
    return this.roads.at(x, y);
  }
  buildingAt(x, y) {
    return inMap(x, y) ? this.buildings.get(this.grid[tk(x, y)]) || null : null;
  }
  get cars() {
    return this.traffic.cars;
  }
  get queue() {
    return this.traffic.waiting;
  }
  /** Hour of the day, 0..24 (fractional). */
  get hour() {
    return ((this.time * GAME_MIN_PER_SEC) / 60) % 24;
  }
  get day() {
    return Math.floor((this.time * GAME_MIN_PER_SEC) / 60 / 24) + 1;
  }
  get daylight() {
    const h = this.hour;
    return h >= 6.5 && h < 20.5;
  }
  def(b) {
    return BUILD[b.type];
  }
  /** Stats of a building at its current level (shops) or its definition (others). */
  lv(b) {
    const d = BUILD[b.type];
    return d.levels ? d.levels[b.level - 1] : d;
  }
  count(type) {
    let n = 0;
    for (const b of this.buildings.values()) if (b.type === type) n++;
    return n;
  }
  maxLevel(type) {
    let m = 0;
    for (const b of this.buildings.values()) if (b.type === type) m = Math.max(m, b.level);
    return m;
  }
  typeCustomers(type) {
    return this.stats.byType[type] || 0;
  }
  highwayTiles(minLevel) {
    let n = 0;
    for (let x = 0; x < N; x++) if (this.roadLevels[tk(x, HY)] >= minLevel) n++;
    return n;
  }
  sideStreetShops() {
    let n = 0;
    for (const b of this.buildings.values()) if (this.def(b).cat === 'shop' && b.entry != null && ty(b.entry) !== HY) n++;
    return n;
  }
  connectedRoad(x, y) {
    return this.roads.connected(x, y);
  }

  /** A shop is open if it has a driveway and either power or daylight. */
  isOpen(b) {
    if (this.def(b).cat !== 'shop' || b.entry == null) return false;
    return b.powered || this.daylight;
  }

  // ---------------------------------------------------------- derived state
  /** Which road tile each shop uses as its driveway (main road preferred). */
  refreshEntries() {
    for (const b of this.buildings.values()) {
      b.entry = null;
      if (this.def(b).cat !== 'shop') continue;
      for (const [dx, dy] of DIRS) {
        const x = b.x + dx;
        const y = b.y + dy;
        if (!this.roadAt(x, y)) continue;
        if (b.entry == null || y === HY) b.entry = tk(x, y);
      }
    }
  }

  roadsChanged() {
    this.roads.rebuild();
    this.refreshEntries();
    this.recompute();
  }

  /** Power, appeal, fame and town level. Call after anything changes. */
  recompute() {
    this.computePower();
    this.computeFame();
    let c = 0;
    for (let x = 0; x < N; x++) {
      const l = this.roadLevels[tk(x, HY)];
      c += l ? ROADS[l].comfort : 0.3;
    }
    /** How pleasant the main road is: more travellers pick a good road. */
    this.roadFactor = c / N;
  }

  computePower() {
    let supply = 0;
    const consumers = [];
    for (const b of this.buildings.values()) {
      const d = this.def(b);
      if (d.cat === 'power') supply += d.supply;
      if (this.lv(b).power) consumers.push(b);
      else b.powered = d.cat !== 'shop';
    }
    // Older buildings are connected first.
    consumers.sort((a, b) => a.id - b.id);
    let used = 0;
    let demand = 0;
    for (const b of consumers) {
      const need = this.lv(b).power;
      demand += need;
      b.powered = used + need <= supply;
      if (b.powered) used += need;
    }
    this.power = { supply, demand, used };
  }

  computeFame() {
    // Appeal: what the town offers. A second identical statue impresses less (×0.7 each).
    let appeal = 0;
    const seen = {};
    for (const b of this.buildings.values()) {
      const d = this.def(b);
      const a = this.lv(b).appeal || 0;
      if (d.cat === 'shop') appeal += b.entry == null ? 0 : a * (b.powered || !this.lv(b).power ? 1 : 0.6);
      else if (d.cat === 'decor') {
        seen[b.type] = (seen[b.type] || 0) + 1;
        appeal += (d.power && !b.powered ? 0.3 : 1) * a * 0.7 ** (seen[b.type] - 1);
      } else appeal += a;
    }
    for (let k = 0; k < NN; k++) if (this.roadLevels[k] > 1) appeal += (this.roadLevels[k] - 1) * 0.12;
    this.appeal = Math.max(0, appeal);
    // Fame = appeal × town score: a jammed town nobody enjoys doesn't become famous.
    this.fame = this.appeal * (0.4 + (this.score / 100) * 0.9);
    let lvl = 0;
    TOWN_LEVELS.forEach((t, i) => {
      if (this.fame >= t.fame) lvl = i;
    });
    if (lvl > this.level) {
      this.level = lvl;
      this.events.push({ type: 'level', level: lvl });
    }
  }

  // ------------------------------------------------------------------ build
  // Every action returns '' on success or a message saying why it failed.
  costOf(type, ruin = false) {
    const d = BUILD[type];
    const c = d.levels ? d.levels[0].cost : d.cost;
    return Math.round(ruin ? c * RESTORE_DISCOUNT : c);
  }

  canPlace(type, x, y) {
    if (!inMap(x, y)) return 'Harita dışında';
    const d = BUILD[type];
    if (d.req > this.level) return `"${TOWN_LEVELS[d.req].name}" seviyesinde açılır`;
    if (this.roadLevels[tk(x, y)]) return 'Burada yol var';
    if (this.grid[tk(x, y)]) return 'Burası dolu';
    if (d.cat === 'shop' && !DIRS.some(([dx, dy]) => this.roadAt(x + dx, y + dy))) return 'Dükkânın yanında yol olmalı';
    if (this.money < this.costOf(type)) return 'Yeterli para yok';
    return '';
  }

  build(type, x, y) {
    const err = this.canPlace(type, x, y);
    if (err) return err;
    this.money -= this.costOf(type);
    this.place(type, x, y);
    this.refreshEntries();
    this.recompute();
    return '';
  }

  canRoad(x, y) {
    if (!inMap(x, y)) return 'Harita dışında';
    if (this.roadLevels[tk(x, y)]) return 'Zaten yol';
    if (this.grid[tk(x, y)]) return 'Burası dolu';
    if (this.money < ROADS[1].cost) return 'Yeterli para yok';
    return '';
  }

  buildRoad(x, y) {
    const err = this.canRoad(x, y);
    if (err) return err;
    this.money -= ROADS[1].cost;
    this.roadLevels[tk(x, y)] = 1;
    this.scenery[tk(x, y)] = 0;
    this.roadsChanged();
    return '';
  }

  roadUpgradeCost(x, y) {
    const l = this.roadAt(x, y);
    return l && l < 3 ? ROADS[l + 1].cost : null;
  }

  upgradeRoad(x, y) {
    const cost = this.roadUpgradeCost(x, y);
    if (cost == null) return 'Bu yol en üst seviyede';
    if (this.money < cost) return 'Yeterli para yok';
    this.money -= cost;
    this.roadLevels[tk(x, y)]++;
    this.recompute();
    return '';
  }

  /** Upgrade every connected tile of the same level, e.g. "the whole dirt road". */
  upgradeRoadAll(x, y) {
    const tiles = this.roads.connected(x, y);
    const l = this.roadAt(x, y);
    if (!tiles.length || l >= 3) return 'Bu yol en üst seviyede';
    const cost = ROADS[l + 1].cost * tiles.length;
    if (this.money < cost) return `Yeterli para yok (${cost} gerekli)`;
    this.money -= cost;
    for (const k of tiles) this.roadLevels[k]++;
    this.recompute();
    return '';
  }

  upgradeBuilding(id) {
    const b = this.buildings.get(id);
    const d = this.def(b);
    if (!d.levels || b.level >= 3) return 'En üst seviyede';
    const next = d.levels[b.level];
    if (this.money < next.cost) return 'Yeterli para yok';
    this.money -= next.cost;
    b.level++;
    this.recompute();
    this.events.push({ type: 'upgrade', id: b.id });
    return '';
  }

  restore(id, type) {
    const b = this.buildings.get(id);
    if (!b || b.type !== 'ruin') return 'Restore edilecek bina yok';
    const d = BUILD[type];
    if (d.cat !== 'shop') return 'Sadece dükkân olarak restore edilebilir';
    if (d.req > this.level) return `"${TOWN_LEVELS[d.req].name}" seviyesinde açılır`;
    const cost = this.costOf(type, true);
    if (this.money < cost) return 'Yeterli para yok';
    this.money -= cost;
    b.type = type;
    b.level = 1;
    this.stats.restored++;
    this.refreshEntries();
    this.recompute();
    return '';
  }

  bulldoze(x, y) {
    if (!inMap(x, y)) return '';
    const k = tk(x, y);
    const b = this.buildings.get(this.grid[k]);
    if (this.scenery[k] && !b && !this.roadLevels[k]) {
      this.scenery[k] = 0;
      return '';
    }
    if (!b && !this.roadLevels[k]) return '';
    if (this.money < BULLDOZE_COST) return 'Yeterli para yok';
    if (b) {
      if (b.type === 'coffee' && this.count('coffee') === 1) return 'Kasabanın kahvesini yıkamazsın!';
      this.buildings.delete(b.id);
      this.grid[k] = 0;
    } else {
      if (ty(k) === HY) return 'Ana yol yıkılamaz';
      this.roadLevels[k] = 0;
      this.traffic.dropRoutesThrough(k);
    }
    this.money -= BULLDOZE_COST;
    this.roadsChanged();
    return '';
  }

  // ---------------------------------------------------- travellers & money
  hourFactor() {
    const h = this.hour;
    if (h < 5) return 0.15;
    if (h < 7) return 0.15 + ((h - 5) / 2) * 0.75;
    if (h < 16) return 1;
    if (h < 20) return 1.15;
    return 1.15 - ((h - 20) / 4) * 1.0;
  }

  /** Travellers per second arriving at each end of the main road. */
  arrivalRate() {
    const scoreF = 0.35 + (this.score / 100) * 0.95;
    return TRAFFIC.baseArrivals * (1 + this.appeal / 15) * this.roadFactor * scoreF * this.hourFactor();
  }

  /** Which open shop (if any) a new traveller will visit. */
  pickShop() {
    const open = [...this.buildings.values()].filter((b) => this.isOpen(b));
    if (!open.length || this.r() > Math.min(0.8, 0.35 + 0.05 * open.length)) return null;
    const weights = open.map((b) => this.def(b).draw * (1 + this.lv(b).appeal / 5));
    let r = this.r() * weights.reduce((s, v) => s + v, 0);
    for (let i = 0; i < open.length; i++) {
      r -= weights[i];
      if (r <= 0) return open[i];
    }
    return open[open.length - 1];
  }

  /** A visitor arrives at a shop; false if there is no room. */
  park(b, car) {
    if (b.parked.length >= this.lv(b).slots || !this.isOpen(b)) return false;
    b.parked.push({ t: this.lv(b).dwell * (0.7 + this.r() * 0.6), exitTo: car.exitTo, color: car.color, frus: car.frus });
    return true;
  }

  /** A driver left the map: their mood moves the town's reputation. */
  driverLeft(car, gaveUp) {
    if (gaveUp) {
      this.rep += (0 - this.rep) * 0.03;
      this.stats.gaveUp++;
      this.events.push({ type: 'gaveUp', x: car.wx, y: car.wy });
    } else {
      const sat = Math.max(0, 1 - car.frus) * (car.visited ? 1.05 : 0.95);
      this.rep += (Math.min(100, sat * 100) - this.rep) * 0.012;
    }
    this.rep = Math.max(0, Math.min(100, this.rep));
  }

  // Customers finish, pay and drive off (when there's a gap in traffic).
  serveCustomers(dt) {
    for (const b of this.buildings.values()) {
      if (!b.parked.length) continue;
      for (const p of b.parked) p.t -= dt;
      while (b.parked.length && b.parked[0].t <= 0) {
        const p = b.parked[0];
        if (b.entry != null && !this.traffic.enterFromShop(b, p)) break;
        b.parked.shift();
        this.pay(b, p);
      }
    }
  }

  pay(b, p) {
    const lv = this.lv(b);
    const unpowered = lv.power && !b.powered;
    const earned = Math.round(lv.price * (unpowered ? 0.6 : 1) * (1 - 0.4 * p.frus));
    this.money += earned;
    b.customers++;
    b.income += earned;
    const s = this.stats;
    s.customers++;
    s.income += earned;
    s.day.customers++;
    s.day.income += earned;
    s.byType[b.type] = (s.byType[b.type] || 0) + 1;
    this.events.push({ type: 'coin', id: b.id, amount: earned });
  }

  // ------------------------------------------------------------------- step
  step(dt) {
    const prevDay = this.day;
    this.time += dt;
    this.traffic.step(dt);
    this.serveCustomers(dt);
    if (this.day !== prevDay) {
      this.stats.lastDay = { ...this.stats.day };
      this.events.push({ type: 'day', day: this.day, last: this.stats.lastDay });
      this.stats.day = emptyDay();
    }
    // Reputation, power at night and goals change slowly: refresh once a second.
    this.slowTimer = (this.slowTimer || 0) + dt;
    if (this.slowTimer >= 1) {
      this.slowTimer = 0;
      this.updateIssues();
      this.updateScore();
      this.recompute();
      this.checkQuests();
    }
  }

  // ------------------------------------------------- complaints & town score
  /** Traffic reports why a driver is unhappy; amount ≈ seconds of frustration. */
  complain(key, amount) {
    key = normaliseCause(key);
    this.heat.set(key, (this.heat.get(key) || 0) + amount);
  }

  /** Once a second: cool complaints, close fixed issues, open new ones. */
  updateIssues() {
    for (const [k, h] of this.heat) {
      if (h < 0.5) this.heat.delete(k);
      else this.heat.set(k, h * ISSUE.cool);
    }
    this.issues = this.issues.filter((i) => {
      if (isFixed(this, i)) {
        const reward = 40 * (this.level + 1);
        this.money += reward;
        this.score = Math.min(100, this.score + 3);
        this.heat.delete(i.key);
        this.events.push({ type: 'solved', title: i.title, reward });
        return false;
      }
      i.cold = (this.heat.get(i.key) || 0) < 3 ? i.cold + 1 : 0;
      return i.cold < ISSUE.forgetAfter; // the problem went away on its own
    });
    const open = new Set(this.issues.map((i) => i.key));
    const hot = [...this.heat].filter(([k, h]) => h >= ISSUE.openAt && !open.has(k)).sort((a, b) => b[1] - a[1]);
    for (const [key] of hot) {
      if (this.issues.length >= ISSUE.maxOpen) break;
      const [type, ref = ''] = key.split(':');
      const issue = { id: this.nextIssue++, key, type, ref, base: baselineOf(this, type, ref), cold: 0, opened: this.time };
      if (isFixed(this, issue)) continue; // e.g. the shop is gone already
      issue.title = describe(this, issue).title;
      this.issues.push(issue);
      this.events.push({ type: 'issue', id: issue.id, title: issue.title });
    }
  }

  /** Target the score drifts to: drivers' mood minus every unsolved complaint. */
  get scoreTarget() {
    return Math.max(0, Math.min(100, this.rep - ISSUE.scorePenalty * this.issues.length));
  }

  updateScore() {
    this.score += (this.scoreTarget - this.score) * 0.02;
  }

  checkQuests() {
    while (this.questIdx < QUESTS.length && QUESTS[this.questIdx].check(this)) {
      const q = QUESTS[this.questIdx];
      this.money += q.reward;
      this.events.push({ type: 'quest', text: q.text, reward: q.reward });
      this.questIdx++;
    }
  }
}
