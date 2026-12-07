// Manhattan Lord: the rules of the town. Buildings, money, power, fame, reputation,
// goals and saving. Roads live in roads.js and cars in traffic.js. No DOM here,
// so the whole game runs headlessly in Node for balancing.

import { N, GAME_MIN_PER_SEC, ROADS, BUILD, RESTORE_DISCOUNT, BULLDOZE_COST, TOWN_LEVELS, QUESTS, START, TRAFFIC, RESIDENTS, LAND, landPay } from './data.js';
import { HOODS, BRIDGES, HOOD_AT, BRIDGE_AT, MAIN, SITES, SITE_AT, SHORE, HUB, MAIN_HOODS, START_HOOD, hoodIndex, bridgeIndex, isWater } from './nyc.js';
import { createBuilding, footprint, Shop, Home } from './buildings.js';
import { PowerGrid } from './power.js';
import { NN, tk, tx, ty, DIRS, inMap, RoadNetwork } from './roads.js';
import { Traffic } from './traffic.js';
import { ISSUE, normaliseCause, baselineOf, isFixed, describe } from './issues.js';

export { tk, tx, ty } from './roads.js';

// v3: New York, bought neighbourhood by neighbourhood (v2 towns had square plots and cannot be moved over).
export const SAVE_VERSION = 3;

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
const NOT_OWNED = 'Bu mahalle senin değil: önce satın al';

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
    this.computeGates();
    this.refreshEntries();
    this.recompute();
  }

  // ------------------------------------------------------------------ setup
  fresh(seed) {
    this.seed = seed;
    this.r = rng(seed);
    this.roadLevels = new Uint8Array(NN);
    this.grid = new Int32Array(NN); // building id per tile, 0 = none
    this.scenery = new Uint8Array(NN); // 0 none, 1 oak, 2 rock, 3 pine
    /** @type {Map<number, import('./buildings.js').Building>} */
    this.buildings = new Map();
    this.lines = new PowerGrid();
    /** 1 = the player owns this neighbourhood / bridge (index into HOODS / BRIDGES). */
    this.hoods = new Uint8Array(HOODS.length);
    this.hoods[START_HOOD] = 1;
    this.bridges = new Uint8Array(BRIDGES.length);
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
    this.revealRoads();
    this.place('coffee', ...START.coffee);
    // Old New York: trees and rocks on the empty land (not in Central Park, which draws its own).
    for (let k = 0; k < NN; k++) {
      const h = HOOD_AT[k];
      if (h < 0 || HOODS[h].park || this.grid[k] || SITE_AT[k] >= 0) continue;
      const v = this.r();
      this.scenery[k] = v < 0.06 ? 1 : v < 0.09 ? 2 : v < 0.1 ? 3 : 0;
    }
  }

  save() {
    return {
      v: SAVE_VERSION,
      seed: this.seed,
      roads: Array.from(this.roadLevels),
      scenery: Array.from(this.scenery),
      hoods: Array.from(this.hoods),
      bridges: Array.from(this.bridges),
      buildings: [...this.buildings.values()].map((b) => b.toJSON()),
      lines: this.lines.save(),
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
      const size = BUILD[b.type]?.size || 1;
      if (!BUILD[b.type] || !inMap(b.x, b.y) || !inMap(b.x + size - 1, b.y + size - 1)) throw new Error(`Malformed building ${JSON.stringify(b)}`);
    }
    this.seed = s.seed;
    this.r = rng(s.seed + Math.floor(s.time));
    this.roadLevels = Uint8Array.from(s.roads);
    this.scenery = Uint8Array.from(s.scenery);
    if (!Array.isArray(s.hoods) || s.hoods.length !== HOODS.length || !Array.isArray(s.bridges) || s.bridges.length !== BRIDGES.length) throw new Error('Malformed save');
    this.hoods = Uint8Array.from(s.hoods);
    this.bridges = Uint8Array.from(s.bridges);
    this.grid = new Int32Array(NN);
    this.buildings = new Map();
    for (const data of s.buildings) {
      const b = createBuilding(data);
      this.buildings.set(b.id, b);
      for (const [x, y] of b.tiles()) this.grid[tk(x, y)] = b.id;
    }
    this.lines = new PowerGrid(s.lines);
    this.revealRoads();
    Object.assign(this, { nextId: s.nextId, money: s.money, rep: s.rep, time: s.time, questIdx: s.questIdx, level: s.level, stats: s.stats });
    // Added after save v1 shipped: older saves start with a clean slate.
    this.score = Number.isFinite(s.score) ? s.score : s.rep;
    this.issues = Array.isArray(s.issues) ? s.issues.filter((i) => i && typeof i.key === 'string' && i.base) : [];
    this.nextIssue = s.nextIssue || this.issues.length + 1;
  }

  place(type, x, y, level = 1) {
    const b = createBuilding({ id: this.nextId++, type, x, y, level });
    this.buildings.set(b.id, b);
    for (const [tx_, ty_] of b.tiles()) {
      this.grid[tk(tx_, ty_)] = b.id;
      this.scenery[tk(tx_, ty_)] = 0;
    }
    return b;
  }

  removeBuilding(b) {
    this.buildings.delete(b.id);
    for (const [x, y] of b.tiles()) this.grid[tk(x, y)] = 0;
  }

  // ---------------------------------------------------------------- queries
  inMap(x, y) {
    return inMap(x, y);
  }
  /** Does the player own tile (x, y)? (Land in a bought neighbourhood.) */
  owns(x, y) {
    if (!inMap(x, y)) return false;
    const h = HOOD_AT[tk(x, y)];
    return h >= 0 && this.hoods[h] === 1;
  }
  /** Neighbourhood index of a tile, or -1. */
  hoodAt(x, y) {
    return inMap(x, y) ? HOOD_AT[tk(x, y)] : -1;
  }
  bridgeAt(x, y) {
    return inMap(x, y) ? BRIDGE_AT[tk(x, y)] : -1;
  }
  /** Locked famous place covering (x, y): its index in SITES, or -1 (also -1 once opened). */
  siteAt(x, y) {
    if (!inMap(x, y)) return -1;
    const i = SITE_AT[tk(x, y)];
    return i >= 0 && !this.siteOpen(i) ? i : -1;
  }
  siteOpen(i) {
    const s = SITES[i];
    const b = this.buildingAt(s.x, s.y);
    return !!b && b.type === s.type;
  }
  isMain(x, y) {
    return inMap(x, y) && MAIN[tk(x, y)] === 1;
  }
  isPark(x, y) {
    const h = this.hoodAt(x, y);
    return h >= 0 && !!HOODS[h].park;
  }
  /** Roads the player may upgrade: on owned land, or a main road they have opened up. */
  canEditRoad(x, y) {
    return this.owns(x, y) || (this.isMain(x, y) && this.roadLevels[tk(x, y)] > 0);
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
    return b.stats;
  }
  count(type) {
    let n = 0;
    for (const b of this.buildings.values()) if (b.type === type) n++;
    return n;
  }
  /** People living in town. */
  population() {
    let n = 0;
    for (const b of this.buildings.values()) if (b instanceof Home) n += Math.floor(b.residents);
    return n;
  }
  /** Open shops a resident of housing b can walk to, with how much residents like each. */
  shopsNear(b) {
    const out = [];
    const cx = b.x + (b.size - 1) / 2;
    const cy = b.y + (b.size - 1) / 2;
    for (const s of this.buildings.values()) {
      if (!(s instanceof Shop) || RESIDENTS.skip.includes(s.type)) continue;
      if (Math.abs(s.x - cx) + Math.abs(s.y - cy) > RESIDENTS.walk + (b.size - 1) / 2) continue;
      out.push({ shop: s, weight: s.draw * (RESIDENTS.fun[s.type] || 1) });
    }
    return out;
  }
  shopCount() {
    let n = 0;
    for (const b of this.buildings.values()) if (this.def(b).cat === 'shop') n++;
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
  /** Open main-road tiles at or above a level. */
  mainTiles(minLevel = 1) {
    let n = 0;
    for (let k = 0; k < NN; k++) if (MAIN[k] && this.roadLevels[k] >= minLevel) n++;
    return n;
  }
  hoodsOwned() {
    return this.hoods.reduce((n, v) => n + v, 0);
  }
  bridgesOwned() {
    return this.bridges.reduce((n, v) => n + v, 0);
  }
  connectedRoad(x, y) {
    return this.roads.connected(x, y);
  }

  /** A shop is open if it has a driveway and either (at least half its) power or daylight. */
  isOpen(b) {
    if (!(b instanceof Shop) || b.entry == null) return false;
    return (b.powerNeed > 0 && b.powerRatio >= 0.5) || this.daylight;
  }

  // ---------------------------------------------------------- derived state
  /** Road tiles next to a building that lead to the main road. */
  accessRoads(b) {
    const reach = this.roads.dist(HUB);
    const out = [];
    for (const [x, y] of b.tiles()) {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (b.covers(nx, ny) || !this.roadAt(nx, ny)) continue;
        const k = tk(nx, ny);
        if (reach[k] >= 0 && !out.includes(k)) out.push(k);
      }
    }
    return out;
  }

  /** Who can be reached by road, and which road tile each shop uses as its driveway (main road preferred). */
  refreshEntries() {
    for (const b of this.buildings.values()) {
      if (!b.needsRoad) continue;
      const roads = this.accessRoads(b);
      b.reachable = roads.length > 0;
      if (b instanceof Shop) b.entry = roads.find((k) => MAIN[k]) ?? roads[0] ?? null;
    }
  }

  roadsChanged() {
    this.roads.rebuild();
    this.computeGates();
    this.refreshEntries();
    this.recompute();
  }

  /**
   * Main roads appear once the player owns land next to them (or the bridge
   * they are on). Hidden ones are not roads at all, so nobody can drive there.
   */
  revealRoads() {
    for (let k = 0; k < NN; k++) {
      if (!MAIN[k] || this.roadLevels[k]) continue;
      const br = BRIDGE_AT[k];
      let open = br >= 0 ? this.bridges[br] === 1 : false;
      if (br < 0) open = !!MAIN_HOODS[k]?.some((h) => this.hoods[h]);
      if (open) {
        // Bridges come paved; so do the avenues of an industrial-age city.
        this.roadLevels[k] = br >= 0 || this.level >= 2 ? 2 : 1;
        this.scenery[k] = 0;
      }
    }
  }

  /**
   * Gates: where visitors drive in from the rest of the world and leave again.
   * The end of an open main road that runs on into land not yet bought, a
   * bridge end, or the edge of the map. Only gates connected to the hub count.
   */
  computeGates() {
    const reach = this.roads.dist(HUB);
    const gates = [];
    for (let k = 0; k < NN; k++) {
      if (!MAIN[k] || !this.roadLevels[k] || reach[k] < 0) continue;
      const x = tx(k);
      const y = ty(k);
      let gate = x === 0 || y === 0 || x === N - 1 || y === N - 1;
      for (const [dx, dy] of DIRS) {
        const nk = tk(x + dx, y + dy);
        if (inMap(x + dx, y + dy) && MAIN[nk] && !this.roadLevels[nk] && BRIDGE_AT[nk] < 0) gate = true;
      }
      if (gate) gates.push(k);
    }
    this.gates = gates;
  }

  /** Power, appeal, fame and town level. Call after anything changes. */
  recompute() {
    this.computePower();
    this.computeLand();
    this.computeFame();
    let c = 0;
    let n = 0;
    for (let k = 0; k < NN; k++) {
      if (!MAIN[k] || !this.roadLevels[k]) continue;
      c += ROADS[this.roadLevels[k]].comfort;
      n++;
    }
    /** How pleasant the main roads are: more travellers pick a good road. */
    this.roadFactor = n ? c / n : 0.3;
  }

  /** Rooftop units and the power grid (see power.js). */
  computePower() {
    const oldestFirst = [...this.buildings.values()].sort((a, b) => a.id - b.id);
    this.power = this.lines.compute(oldestFirst, (x, y) => this.buildingAt(x, y));
    // A shack with no wiring at all has nothing to light up at night.
    for (const b of oldestFirst) if (b instanceof Shop && !b.powerNeed) b.powered = false;
  }

  /** Land value per tile (0..1): what is nearby that people like or dislike. */
  computeLand() {
    const v = new Float32Array(NN).fill(LAND.base);
    const spread = (cx, cy, src) => {
      const [amount, r] = src || [0, 0];
      if (!amount || !r) return;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          if (!inMap(x, y)) continue;
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (d < r) v[tk(x, y)] += amount * (1 - d / r);
        }
      }
    };
    for (const b of this.buildings.values()) {
      const cx = b.x + b.size / 2;
      const cy = b.y + b.size / 2;
      if (b instanceof Shop && b.entry != null) spread(cx, cy, RESIDENTS.fun[b.type] ? LAND.fun : LAND.shop);
      if (b.cat === 'decor') spread(cx, cy, LAND.decor[b.type]);
      if (b.cat === 'landmark') spread(cx, cy, LAND.landmark[b.type]);
      if (b.cat === 'power') spread(cx, cy, LAND.power[b.type]);
      if (b.roof) spread(cx, cy, LAND[b.roof]);
    }
    // Central Park makes everything around it worth more, once it is the town's.
    HOODS.forEach((h, i) => {
      if (h.park && this.hoods[i]) for (const k of h.tiles) spread(tx(k) + 0.5, ty(k) + 0.5, [LAND.park[0] / 6, LAND.park[1]]);
    });
    const reach = this.roads.dist(HUB);
    for (let k = 0; k < NN; k++) {
      const x = tx(k);
      const y = ty(k);
      if (isWater(x, y)) {
        v[k] = 0;
        continue;
      }
      // a view of the water is worth something
      const shore = SHORE[k];
      if (shore <= LAND.sea[1]) v[k] += LAND.sea[0] * (1 - (shore - 1) / LAND.sea[1]);
      let main = false;
      for (const [dx, dy] of DIRS) if (inMap(x + dx, y + dy) && MAIN[tk(x + dx, y + dy)] && this.roadLevels[tk(x + dx, y + dy)]) main = true;
      if (main && !MAIN[k]) v[k] += LAND.mainRoad;
      let road = false;
      for (let dy = -2; dy <= 2 && !road; dy++) for (let dx = -2; dx <= 2; dx++) if (inMap(x + dx, y + dy) && reach[tk(x + dx, y + dy)] >= 0) road = true;
      if (!road) v[k] += LAND.noRoad;
      v[k] = Math.max(0, Math.min(1, v[k]));
    }
    this.landValue = v;
    for (const b of this.buildings.values()) {
      const t = b.tiles();
      b.value = t.reduce((s, [x, y]) => s + v[tk(x, y)], 0) / t.length;
    }
  }

  /** 'green' | 'yellow' | 'red' for a land value. */
  static landBand(v) {
    return v >= LAND.green ? 'green' : v >= LAND.yellow ? 'yellow' : 'red';
  }

  computeFame() {
    // Appeal: what the town offers. A second identical statue impresses less (×0.7 each).
    let appeal = 0;
    const seen = {};
    for (const b of this.buildings.values()) {
      const a = b.appeal;
      if (b instanceof Shop) appeal += b.entry == null ? 0 : a * (0.6 + 0.4 * b.powerRatio);
      else if (b.cat === 'landmark') appeal += (0.3 + 0.7 * b.powerRatio) * a;
      else if (b.cat === 'decor') {
        seen[b.type] = (seen[b.type] || 0) + 1;
        appeal += (0.3 + 0.7 * b.powerRatio) * a * 0.7 ** (seen[b.type] - 1);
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

  // ------------------------------------------------------------------- land
  /** Why the player cannot buy neighbourhood i yet ('' if they can). */
  canBuyHood(i) {
    const h = HOODS[i];
    if (!h) return 'Böyle bir mahalle yok';
    if (this.hoods[i]) return 'Bu mahalle zaten senin';
    if (h.bridges) {
      if (!h.bridges.some((id) => this.bridges[bridgeIndex[id]])) return `Önce köprüyü aç: ${h.bridges.map((id) => BRIDGES[bridgeIndex[id]].name).join(' ya da ')}`;
    } else if (h.adj.length && !h.adj.some((id) => this.hoods[hoodIndex[id]])) {
      return `Önce yanındaki mahalleyi al: ${h.adj.map((id) => HOODS[hoodIndex[id]].name).join(' ya da ')}`;
    }
    if (this.money < h.cost) return 'Yeterli para yok';
    return '';
  }

  buyHood(i) {
    const err = this.canBuyHood(i);
    if (err) return err;
    this.money -= HOODS[i].cost;
    this.hoods[i] = 1;
    this.revealRoads();
    this.events.push({ type: 'land', hood: i });
    this.roadsChanged();
    return '';
  }

  canBuyBridge(i) {
    const br = BRIDGES[i];
    if (!br) return 'Böyle bir köprü yok';
    if (this.bridges[i]) return 'Bu köprü zaten açık';
    if (!this.hoods[br.fromHood]) return `Önce ${HOODS[br.fromHood].name} mahallesini al`;
    if (this.money < br.cost) return 'Yeterli para yok';
    return '';
  }

  buyBridge(i) {
    const err = this.canBuyBridge(i);
    if (err) return err;
    this.money -= BRIDGES[i].cost;
    this.bridges[i] = 1;
    this.revealRoads();
    this.events.push({ type: 'bridge', bridge: i });
    this.roadsChanged();
    return '';
  }

  /** Why famous place i cannot be opened yet ('' if it can). */
  canOpenSite(i) {
    const site = SITES[i];
    if (!site) return 'Böyle bir yer yok';
    if (this.siteOpen(i)) return 'Zaten açık';
    if (!this.hoods[site.hoodIndex]) return `Önce ${HOODS[site.hoodIndex].name} mahallesini al`;
    for (const [x, y] of footprint(site.x, site.y, site.size)) if (this.grid[tk(x, y)]) return 'Önce buradaki binayı kaldır';
    if (this.money < this.costOf(site.type)) return 'Yeterli para yok';
    return '';
  }

  openSite(i) {
    const err = this.canOpenSite(i);
    if (err) return err;
    const site = SITES[i];
    this.money -= this.costOf(site.type);
    for (const [x, y] of footprint(site.x, site.y, site.size)) {
      const k = tk(x, y);
      if (this.roadLevels[k]) {
        this.roadLevels[k] = 0;
        this.traffic.dropRoutesThrough(k);
      }
    }
    const b = this.place(site.type, site.x, site.y);
    this.roads.rebuild();
    this.computeGates();
    this.refreshEntries();
    this.recompute();
    this.events.push({ type: 'site', id: b.id });
    if (b.needsRoad && !b.reachable) this.events.push({ type: 'noRoad', id: b.id });
    return '';
  }

  // ------------------------------------------------------------------ build
  // Every action returns '' on success or a message saying why it failed.
  costOf(type, ruin = false) {
    const d = BUILD[type];
    const c = d.levels ? d.levels[0].cost : d.cost;
    return Math.round(ruin ? c * RESTORE_DISCOUNT : c);
  }

  /** Can a building of this type stand with its top corner on (x, y)? Big ones cover several tiles. */
  canPlace(type, x, y) {
    const d = BUILD[type];
    const tiles = footprint(x, y, d.size || 1);
    if (!tiles.every(([px, py]) => inMap(px, py))) return 'Harita dışında';
    if (!tiles.every(([px, py]) => this.owns(px, py))) return NOT_OWNED;
    if (d.req > this.level) return `"${TOWN_LEVELS[d.req].name}" çağında açılır`;
    if (d.site) return 'Bu ünlü yer haritada kendi yerinde: kilidi açmak için ona dokun';
    if (d.unique && this.count(type)) return 'Şehirde zaten bir tane var';
    if (tiles.some(([px, py]) => SITE_AT[tk(px, py)] >= 0)) return 'Burası ünlü bir yerin arsası';
    if (d.cat !== 'decor' && tiles.some(([px, py]) => this.isPark(px, py))) return 'Central Park\'a bina yapılamaz (süs olur)';
    if (tiles.some(([px, py]) => this.roadLevels[tk(px, py)])) return 'Burada yol var';
    if (tiles.some(([px, py]) => this.grid[tk(px, py)])) return 'Burası dolu';
    if (this.money < this.costOf(type)) return 'Yeterli para yok';
    return '';
  }

  /** Build it. It may stand away from roads, but then nobody can get there until a road does. */
  build(type, x, y) {
    const err = this.canPlace(type, x, y);
    if (err) return err;
    this.money -= this.costOf(type);
    const b = this.place(type, x, y);
    this.refreshEntries();
    this.recompute();
    if (b.needsRoad && !b.reachable) this.events.push({ type: 'noRoad', id: b.id });
    return '';
  }

  // ------------------------------------------------------------------- power
  /** Put a generator or solar panels on a building's roof (replaces what was there). */
  installRoof(id, unit) {
    const b = this.buildings.get(id);
    const d = BUILD[unit];
    if (!b || !b.canHaveRoof) return 'Sadece dükkân ve konutların çatısına kurulur';
    if (!this.owns(b.x, b.y)) return NOT_OWNED;
    if (d.req > this.level) return `"${TOWN_LEVELS[d.req].name}" çağında açılır`;
    if (b.roof === unit) return 'Çatıda zaten var';
    if (this.money < d.cost) return 'Yeterli para yok';
    this.money -= d.cost;
    b.roof = unit;
    this.recompute();
    return '';
  }

  removeRoof(id) {
    const b = this.buildings.get(id);
    if (!b?.roof) return '';
    b.roof = null;
    this.recompute();
    return '';
  }

  canLine(e) {
    if (!PowerGrid.valid(e)) return 'Harita dışında';
    if (BUILD.line.req > this.level) return `"${TOWN_LEVELS[BUILD.line.req].name}" çağında açılır`;
    if (!PowerGrid.tiles(e).some(([x, y]) => this.owns(x, y))) return NOT_OWNED;
    if (PowerGrid.tiles(e).every(([x, y]) => isWater(x, y))) return 'Suyun üstüne hat çekilemez';
    if (this.lines.has(e)) return 'Zaten hat var';
    if (this.money < BUILD.line.cost) return 'Yeterli para yok';
    return '';
  }

  buildLine(e) {
    const err = this.canLine(e);
    if (err) return err;
    this.money -= BUILD.line.cost;
    this.lines.set(e, true);
    this.recompute();
    return '';
  }

  removeLine(e) {
    if (!this.lines.has(e)) return '';
    if (!PowerGrid.tiles(e).some(([x, y]) => this.owns(x, y))) return NOT_OWNED;
    this.lines.set(e, false);
    this.recompute();
    return '';
  }

  canRoad(x, y) {
    if (!inMap(x, y)) return 'Harita dışında';
    if (!this.owns(x, y)) return NOT_OWNED;
    if (this.roadLevels[tk(x, y)]) return 'Zaten yol';
    if (SITE_AT[tk(x, y)] >= 0 && !this.siteOpen(SITE_AT[tk(x, y)])) return 'Burası ünlü bir yerin arsası';
    if (this.isPark(x, y)) return 'Central Park\'a yol yapılamaz';
    if (this.grid[tk(x, y)]) return 'Burası dolu';
    if (this.money < ROADS[1].cost) return 'Yeterli para yok';
    // (roads may cross power lines: the lines run above them)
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
    if (!this.canEditRoad(x, y)) return NOT_OWNED;
    const cost = this.roadUpgradeCost(x, y);
    if (cost == null) return 'Bu yol en üst seviyede';
    if (this.money < cost) return 'Yeterli para yok';
    this.money -= cost;
    this.roadLevels[tk(x, y)]++;
    this.recompute();
    return '';
  }

  /** Connected tiles of the same level the player may upgrade: what "upgrade all" changes. */
  upgradableRoad(x, y) {
    return this.roads.connected(x, y).filter((k) => this.canEditRoad(tx(k), ty(k)));
  }

  /** Upgrade every connected tile of the same level, e.g. "the whole dirt road". */
  upgradeRoadAll(x, y) {
    if (!this.canEditRoad(x, y)) return NOT_OWNED;
    const tiles = this.upgradableRoad(x, y);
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
    if (!this.owns(b.x, b.y)) return NOT_OWNED;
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
    if (!this.owns(b.x, b.y)) return NOT_OWNED;
    const d = BUILD[type];
    if (d.cat !== 'shop') return 'Sadece dükkân olarak restore edilebilir';
    if (d.req > this.level) return `"${TOWN_LEVELS[d.req].name}" çağında açılır`;
    const cost = this.costOf(type, true);
    if (this.money < cost) return 'Yeterli para yok';
    this.money -= cost;
    // A ruin becomes a shop: a different kind of building, same id and place.
    this.buildings.set(id, createBuilding({ ...b.toJSON(), type, level: 1 }));
    this.stats.restored++;
    this.refreshEntries();
    this.recompute();
    return '';
  }

  bulldoze(x, y) {
    if (!inMap(x, y)) return '';
    const k = tk(x, y);
    const b = this.buildings.get(this.grid[k]);
    if (MAIN[k] && this.roadLevels[k] && !b) return 'Ana yol yıkılamaz';
    if (!this.owns(x, y)) return this.scenery[k] || b || this.roadLevels[k] ? NOT_OWNED : '';
    if (this.scenery[k] && !b && !this.roadLevels[k]) {
      this.scenery[k] = 0;
      return '';
    }
    if (!b && !this.roadLevels[k]) return '';
    if (this.money < BULLDOZE_COST) return 'Yeterli para yok';
    if (b) {
      if (b.type === 'coffee' && this.count('coffee') === 1) return 'Şehrin ilk hanını yıkamazsın!';
      if (b.def.site) return 'Ünlü yerler yıkılamaz';
      this.removeBuilding(b);
    } else {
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

  /**
   * Travellers per second arriving at all gates together. More ways into town
   * (bridges, new neighbourhoods) bring more people, with diminishing returns.
   */
  arrivalRate() {
    const scoreF = 0.35 + (this.score / 100) * 0.95;
    const g = this.gates?.length || 0;
    if (!g) return 0;
    const gatesF = 2 * Math.min(1.4, 0.6 + 0.1 * g);
    return TRAFFIC.baseArrivals * gatesF * (1 + (this.appeal / 15) ** 0.7) * this.roadFactor * scoreF * this.hourFactor();
  }

  /** Which open shop (if any) a new traveller will visit. */
  pickShop(from = null) {
    const open = [...this.buildings.values()].filter((b) => this.isOpen(b));
    if (!open.length || this.r() > Math.min(0.8, 0.35 + 0.05 * open.length)) return null;
    // People mostly stop somewhere near where they came into town.
    const d = from != null ? this.roads.dist(from) : null;
    // ...and skip a place with a queue already down the street (word gets around).
    const inbound = new Map();
    for (const c of this.cars) if (c.target != null) inbound.set(c.target, (inbound.get(c.target) || 0) + 1);
    const weights = open.map((b) => {
      const far = d && d[b.entry] >= 0 ? d[b.entry] : 0;
      const queue = ((inbound.get(b.id) || 0) + b.parked.length) / this.lv(b).slots;
      return (b.draw / (1 + (far / 10) ** 2)) * (queue > 1.5 ? 0.15 / queue : 1);
    });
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
      if (!(b instanceof Shop) || !b.parked.length) continue;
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
    const earned = Math.round(this.priceAt(b) * (1 - 0.4 * p.frus));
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

  // ------------------------------------------------------------- residents
  /** How full housing gets: a liked, famous town fills up; no power caps it. */
  homeTarget(b) {
    if (!b.reachable) return 0; // no road: nobody can move in
    const green = b.roof && BUILD[b.roof].green ? 0.1 : 0;
    const want = Math.min(1, 0.25 + (this.score / 100) * 0.4 + this.appeal / 150 + b.value * 0.3 + green);
    const power = RESIDENTS.unpowered + (1 - RESIDENTS.unpowered) * b.powerRatio;
    return b.capacity * want * power;
  }

  /** What one customer pays at a shop now: less without power, more on good land. */
  priceAt(shop, value = shop.value) {
    return shop.stats.price * (0.6 + 0.4 * shop.powerRatio) * landPay(value);
  }

  /** Once a second: people move in or out, and residents walk to the shops near them. */
  updateResidents(dt) {
    const h = this.hour;
    const out = h >= RESIDENTS.openFrom && h < RESIDENTS.openTo;
    const perSec = RESIDENTS.tripsPerDay / (((RESIDENTS.openTo - RESIDENTS.openFrom) * 60) / GAME_MIN_PER_SEC);
    for (const s of this.buildings.values()) {
      s.walkIns = 0;
      s.walkFull = false;
    }
    for (const b of this.buildings.values()) {
      if (!(b instanceof Home)) continue;
      b.residents += (this.homeTarget(b) - b.residents) * RESIDENTS.moveIn * dt;
      if (!out || b.residents < 1) continue;
      const near = this.shopsNear(b).filter(({ shop }) => this.isOpen(shop));
      if (!near.length) continue;
      const total = near.reduce((s, n) => s + n.weight, 0);
      // Expected trips this second, split by how much residents like each shop.
      let trips = b.residents * perSec * dt;
      for (const { shop, weight } of near) {
        let n = (trips * weight) / total;
        // Walk-ins share the shop's throughput (slots per dwell time) with nobody but each other.
        const lv = this.lv(shop);
        const room = (lv.slots / lv.dwell) * dt - shop.walkIns;
        if (n > room) shop.walkFull = true; // more residents want in than the shop can serve
        n = Math.max(0, Math.min(n, room));
        shop.walkIns += n;
        shop.walkAcc = (shop.walkAcc || 0) + n;
        while (shop.walkAcc >= 1) {
          shop.walkAcc--;
          const earned = this.walkInPay(shop, b);
          b.spent += earned;
        }
      }
    }
  }

  /** A resident of `home` buys something at a shop: people on poor land (e.g. next to a power plant) spend less. */
  walkInPay(b, home) {
    const earned = Math.round(this.priceAt(b, home.value));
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
    return earned;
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
      this.updateResidents(1);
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
