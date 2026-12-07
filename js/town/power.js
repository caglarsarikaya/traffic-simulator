// Manhattan Lord: electricity.
//
// Every building that needs power gets it from its own roof first (a diesel
// generator or solar panels), then from the grid. The grid is made of power
// lines that run along the edges between tiles: a line between two tiles
// feeds the buildings on both of those tiles, and lines that meet at a corner
// are connected. A network of lines that touches a power plant carries the
// plant's power to every building it touches, oldest building first, until
// the plant runs out.

import { N } from './data.js';
import { inMap } from './roads.js';

/**
 * An edge between tiles.
 * 'v' (vertical): the boundary at x = a, between tiles (a-1, b) and (a, b), from corner (a, b) to (a, b+1).
 * 'h' (horizontal): the boundary at y = b, between tiles (a, b-1) and (a, b), from corner (a, b) to (a+1, b).
 * @typedef {{o: 'v'|'h', a: number, b: number}} Edge
 */

const C = N + 1; // corners per side
const corner = (x, y) => y * C + x;

export class PowerGrid {
  /** @param {{v?: number[], h?: number[]}} [saved] */
  constructor(saved) {
    this.v = new Uint8Array(C * N); // index a + b * C, a in 0..N, b in 0..N-1
    this.h = new Uint8Array(N * C); // index a + b * N, a in 0..N-1, b in 0..N
    if (saved?.v?.length === this.v.length) this.v.set(saved.v);
    if (saved?.h?.length === this.h.length) this.h.set(saved.h);
    /** Derived: 1 where a line carries power. */
    this.liveV = new Uint8Array(this.v.length);
    this.liveH = new Uint8Array(this.h.length);
  }

  save() {
    return { v: Array.from(this.v), h: Array.from(this.h) };
  }

  static valid(e) {
    if (!e) return false;
    return e.o === 'v' ? e.a >= 0 && e.a <= N && e.b >= 0 && e.b < N : e.a >= 0 && e.a < N && e.b >= 0 && e.b <= N;
  }
  idx(e) {
    return e.o === 'v' ? e.a + e.b * C : e.a + e.b * N;
  }
  has(e) {
    return PowerGrid.valid(e) && (e.o === 'v' ? this.v : this.h)[this.idx(e)] === 1;
  }
  set(e, on) {
    (e.o === 'v' ? this.v : this.h)[this.idx(e)] = on ? 1 : 0;
  }
  isLive(e) {
    return (e.o === 'v' ? this.liveV : this.liveH)[this.idx(e)] === 1;
  }

  /** The two tiles on either side of an edge (some may be off the map). */
  static tiles(e) {
    const t = e.o === 'v' ? [[e.a - 1, e.b], [e.a, e.b]] : [[e.a, e.b - 1], [e.a, e.b]];
    return t.filter(([x, y]) => inMap(x, y));
  }
  /** Its two corner points, in tile coordinates. */
  static ends(e) {
    return e.o === 'v' ? [[e.a, e.b], [e.a, e.b + 1]] : [[e.a, e.b], [e.a + 1, e.b]];
  }

  /** Does any line run along the building's outline? */
  touches(b) {
    for (let i = 0; i < b.size; i++) {
      if (this.has({ o: 'v', a: b.x, b: b.y + i }) || this.has({ o: 'v', a: b.x + b.size, b: b.y + i })) return true;
      if (this.has({ o: 'h', a: b.x + i, b: b.y }) || this.has({ o: 'h', a: b.x + i, b: b.y + b.size })) return true;
    }
    return false;
  }

  /** Every edge that has a line. */
  *edges() {
    for (let i = 0; i < this.v.length; i++) if (this.v[i]) yield { o: 'v', a: i % C, b: Math.floor(i / C) };
    for (let i = 0; i < this.h.length; i++) if (this.h[i]) yield { o: 'h', a: i % N, b: Math.floor(i / N) };
  }

  /**
   * Share out power. Sets gotPower, powerRatio and powered on every building
   * and returns the town totals.
   * @param {Iterable<import('./buildings.js').Building>} buildings oldest first
   * @param {(x: number, y: number) => import('./buildings.js').Building|null} buildingAt
   */
  compute(buildings, buildingAt) {
    const list = [...buildings];
    let roofSupply = 0;
    let demand = 0;
    for (const b of list) {
      const need = b.powerNeed;
      demand += need;
      const roof = Math.min(need, b.roofSupply);
      roofSupply += b.roofSupply;
      b.gotPower = roof;
    }

    // Group lines into networks: lines meeting at a corner are connected.
    const parent = new Int32Array(C * C).map((_, i) => i);
    const find = (i) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    const edges = [...this.edges()];
    for (const e of edges) {
      const [[x0, y0], [x1, y1]] = PowerGrid.ends(e);
      parent[find(corner(x0, y0))] = find(corner(x1, y1));
    }
    /** network id → {sources, consumers, edges} */
    const nets = new Map();
    for (const e of edges) {
      const [[x0, y0]] = PowerGrid.ends(e);
      const id = find(corner(x0, y0));
      if (!nets.has(id)) nets.set(id, { sources: new Set(), consumers: new Set(), edges: [] });
      const net = nets.get(id);
      net.edges.push(e);
      for (const [x, y] of PowerGrid.tiles(e)) {
        const b = buildingAt(x, y);
        if (!b) continue;
        if (b.gridSupply > 0) net.sources.add(b);
        if (b.powerNeed > 0) net.consumers.add(b);
      }
    }

    this.liveV.fill(0);
    this.liveH.fill(0);
    let gridSupply = 0;
    let gridUsed = 0;
    const order = new Map(list.map((b, i) => [b, i]));
    for (const net of nets.values()) {
      let left = 0;
      for (const s of net.sources) left += s.gridSupply;
      gridSupply += left;
      if (!left) continue;
      for (const e of net.edges) (e.o === 'v' ? this.liveV : this.liveH)[this.idx(e)] = 1;
      // Older buildings are connected first.
      const consumers = [...net.consumers].sort((p, q) => order.get(p) - order.get(q));
      for (const b of consumers) {
        const want = b.powerNeed - b.gotPower;
        if (want <= 0) continue;
        const give = Math.min(want, left);
        b.gotPower += give;
        left -= give;
        gridUsed += give;
        if (!left) break;
      }
    }

    let used = gridUsed;
    for (const b of list) {
      const need = b.powerNeed;
      b.powerRatio = need ? Math.min(1, b.gotPower / need) : 1;
      b.powered = b.powerRatio >= 1;
      used += Math.min(need, b.roofSupply);
    }
    return { supply: roofSupply + gridSupply, used: Math.round(used), demand, grid: { supply: gridSupply, used: gridUsed } };
  }
}
