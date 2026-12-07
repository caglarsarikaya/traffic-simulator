// Manhattan Lord: buildings as classes. Every building shares the base class
// (position, footprint, roof, power); shops, homes, power sources, decoration
// and ruins add what is special about them. The world keeps the rules that
// involve several buildings at once (power grid, residents, money).

import { BUILD } from './data.js';

export class Building {
  /** Fields written to a save. Subclasses add their own. */
  static fields = ['id', 'type', 'x', 'y', 'level', 'customers', 'income', 'roof'];

  constructor(data) {
    this.id = data.id;
    this.type = data.type;
    this.x = data.x;
    this.y = data.y;
    this.level = data.level || 1;
    this.customers = data.customers || 0;
    this.income = data.income || 0;
    /** Rooftop power unit: null, 'roofGenerator' or 'roofSolar'. */
    this.roof = data.roof && BUILD[data.roof]?.cat === 'roof' ? data.roof : null;
    // Derived every recompute (not saved):
    /** kW this building gets, from its roof and from the grid. */
    this.gotPower = 0;
    /** gotPower / powerNeed, 1 when it needs nothing. */
    this.powerRatio = 1;
    this.powered = true;
    /** Can people reach it from the main road? */
    this.reachable = true;
    /** Average land value under the building, 0..1. */
    this.value = 0.5;
  }

  get def() {
    return BUILD[this.type];
  }
  get cat() {
    return this.def.cat;
  }
  /** Tiles per side: 1 for small buildings, 2-3 for big ones. */
  get size() {
    return this.def.size || 1;
  }
  /** Stats at the current level (buildings with levels) or the definition. */
  get stats() {
    const d = this.def;
    return d.levels ? d.levels[this.level - 1] : d;
  }
  /** Every tile the building stands on. */
  tiles() {
    return footprint(this.x, this.y, this.size);
  }
  covers(x, y) {
    return x >= this.x && y >= this.y && x < this.x + this.size && y < this.y + this.size;
  }

  // power
  get powerNeed() {
    return this.stats.power || 0;
  }
  get canHaveRoof() {
    return false;
  }
  /** kW from the rooftop unit: more roof, more power. */
  get roofSupply() {
    return this.roof ? BUILD[this.roof].perTile * this.size * this.size : 0;
  }
  /** kW this building puts into the grid. */
  get gridSupply() {
    return 0;
  }

  /** What the building adds to the town's appeal. */
  get appeal() {
    return (this.stats.appeal || 0) + (this.roof ? BUILD[this.roof].appeal : 0);
  }
  /** Shops and homes need a road to the main road, or nobody can get there. */
  get needsRoad() {
    return false;
  }

  toJSON() {
    const out = {};
    for (const f of this.constructor.fields) out[f] = this[f];
    return out;
  }
}

/** Restaurants, cafés, cinemas…: visitors park here, residents walk in. */
export class Shop extends Building {
  constructor(data) {
    super(data);
    /** Customers inside: {t, exitTo, color, frus}. */
    this.parked = [];
    /** Road tile used as driveway, or null. */
    this.entry = null;
    this.walkIns = 0;
    this.walkAcc = 0;
    this.walkFull = false;
  }
  get canHaveRoof() {
    return true;
  }
  get needsRoad() {
    return true;
  }
  /** How much people like it: green power draws more customers. */
  get draw() {
    return this.def.draw * (1 + this.stats.appeal / 5) * (this.roof && BUILD[this.roof].green ? 1.25 : 1);
  }
}

/** Housing: people live here and spend money at the shops around. */
export class Home extends Building {
  static fields = [...Building.fields, 'residents', 'spent'];
  constructor(data) {
    super(data);
    this.residents = data.residents || 0;
    /** Money residents spent in town, in total. */
    this.spent = data.spent || 0;
  }
  get canHaveRoof() {
    return true;
  }
  get needsRoad() {
    return true;
  }
  get capacity() {
    return this.def.cap;
  }
}

/** Power plants and turbines: feed the grid through power lines. */
export class PowerSource extends Building {
  get gridSupply() {
    return this.stats.supply || 0;
  }
}

export class Decor extends Building {}

/** Iconic places: one of each in the city. */
export class Landmark extends Decor {}

/** An abandoned shop from an older save, waiting to be restored. */
export class Ruin extends Building {}

const CLASSES = { shop: Shop, home: Home, power: PowerSource, decor: Decor, landmark: Landmark, ruin: Ruin };

/** Make the right kind of building for its type (from a save or brand new). */
export function createBuilding(data) {
  const cls = CLASSES[BUILD[data.type].cat] || Building;
  return new cls(data);
}

/** Tiles of a size×size building whose top corner is (x, y). */
export function footprint(x, y, size) {
  const out = [];
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) out.push([x + dx, y + dy]);
  return out;
}
