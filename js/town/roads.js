// Road network on the tile grid: neighbours, junctions and shortest routes.
import { N } from './data.js';

export const NN = N * N;
/** Tile id of (x, y). */
export const tk = (x, y) => y * N + x;
export const tx = (k) => k % N;
export const ty = (k) => Math.floor(k / N);
export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
export const inMap = (x, y) => x >= 0 && y >= 0 && x < N && y < N;

export class RoadNetwork {
  /** @param {Uint8Array} levels road level per tile (0 = no road), shared with the world */
  constructor(levels) {
    this.levels = levels;
    this.rebuild();
  }

  at(x, y) {
    return inMap(x, y) ? this.levels[tk(x, y)] : 0;
  }

  /** Call after any road tile is added or removed. */
  rebuild() {
    this.version = (this.version || 0) + 1;
    this.distCache = new Map();
    this.deg = new Uint8Array(NN);
    for (let k = 0; k < NN; k++) {
      if (!this.levels[k]) continue;
      let d = 0;
      for (const [dx, dy] of DIRS) if (this.at(tx(k) + dx, ty(k) + dy)) d++;
      this.deg[k] = d;
    }
  }

  /** A junction (3+ connected roads) lets one car through at a time. */
  isJunction(k) {
    return this.levels[k] > 0 && this.deg[k] >= 3;
  }

  /** Breadth-first distances (in tiles) from every road tile to `target`; cached. */
  dist(target) {
    let d = this.distCache.get(target);
    if (d) return d;
    d = new Int16Array(NN).fill(-1);
    d[target] = 0;
    const q = [target];
    for (let h = 0; h < q.length; h++) {
      const k = q[h];
      for (const [dx, dy] of DIRS) {
        const nx = tx(k) + dx;
        const ny = ty(k) + dy;
        if (!this.at(nx, ny)) continue;
        const nk = tk(nx, ny);
        if (d[nk] >= 0) continue;
        d[nk] = d[k] + 1;
        q.push(nk);
      }
    }
    this.distCache.set(target, d);
    return d;
  }

  /** Shortest list of road tiles from `from` to `to` (both included), or null. */
  route(from, to) {
    const d = this.dist(to);
    if (d[from] < 0) return null;
    const path = [from];
    let cur = from;
    while (cur !== to) {
      let next = -1;
      for (const [dx, dy] of DIRS) {
        const nx = tx(cur) + dx;
        const ny = ty(cur) + dy;
        if (!inMap(nx, ny)) continue;
        const nk = tk(nx, ny);
        if (this.levels[nk] && d[nk] === d[cur] - 1) {
          next = nk;
          break;
        }
      }
      if (next < 0) return null;
      path.push(next);
      cur = next;
    }
    return path;
  }

  /** All tiles with the same road level connected to (x, y). */
  connected(x, y) {
    const l = this.at(x, y);
    if (!l) return [];
    const seen = new Set([tk(x, y)]);
    const stack = [tk(x, y)];
    while (stack.length) {
      const k = stack.pop();
      for (const [dx, dy] of DIRS) {
        const nx = tx(k) + dx;
        const ny = ty(k) + dy;
        const nk = tk(nx, ny);
        if (this.at(nx, ny) === l && !seen.has(nk)) {
          seen.add(nk);
          stack.push(nk);
        }
      }
    }
    return [...seen];
  }
}
