// Highway traffic model.
//
// Longitudinal motion: IDM+ (Schakel et al. 2010), a variant of the Intelligent
//                      Driver Model (Treiber et al. 2000) with realistic capacity.
// Lane changes:        MOBIL (Kesting, Treiber, Helbing 2007) with extra
//                      "mandatory" desire for drivers who must reach an exit,
//                      merge from an on-ramp or get around a blocked lane.
//
// Coordinates: x is the position of a vehicle's FRONT bumper in metres from
// the upstream end of the road. Lane 0 is the right-most main lane; lane -1
// is an auxiliary lane (on-ramp merge lane or off-ramp diverge lane), which
// always belongs to one ramp segment (vehicle.seg).

const KMH = 1 / 3.6;

export const PARAM_DEFAULTS = {
  lanes: 3,
  lengthKm: 3,
  onRamps: 2,
  offRamps: 2,
  mainDemand: 3600, // veh/h entering at the upstream end (all lanes)
  rampDemand: 500, // veh/h per on-ramp
  exitShare: 0.25, // share of vehicles that want to leave at some exit
  lateShare: 0.15, // share of exit-bound drivers who decide at the last moment
  aggressiveness: 0.3, // 0 = calm & polite, 1 = pushy lane-hoppers
  speedLimit: 120, // km/h
  truckShare: 0.08,
  variability: 0.4, // driver heterogeneity + random dawdling
  seed: 1,
};

// Parameters that change the road itself.
export const STRUCTURAL = ['lanes', 'lengthKm', 'onRamps', 'offRamps'];

export const GEOM = {
  startMargin: 550, // m of plain road before the first ramp
  endMargin: 150,
  approachLen: 130, // on-ramp road before the merge lane starts
  mergeLen: 260, // parallel acceleration lane
  divergeLen: 220, // parallel deceleration lane
  rampLen: 130, // off-ramp road after the gore
  minGap: 60,
};

const CAR = { len: 4.5, aMax: 1.4, b: 2.0, s0: 2.0, T: 1.4 };
const TRUCK = { len: 12, aMax: 0.9, b: 2.0, s0: 3.0, T: 1.6, vMax: 90 * KMH };
const KEEP_RIGHT = 0.08;
const LC_TIME = 2.0; // s a lane change takes (vehicle blocks both lanes)
const B_MAX = 9;

export function maxRampEvents(lengthKm) {
  const avail = lengthKm * 1000 - GEOM.startMargin - GEOM.endMargin;
  return Math.max(0, Math.floor(avail / (GEOM.approachLen + GEOM.mergeLen + GEOM.minGap)));
}

export function buildGeometry(p) {
  const L = p.lengthKm * 1000;
  let nOn = p.onRamps;
  let nOff = p.offRamps;
  const maxE = maxRampEvents(p.lengthKm);
  while (nOn + nOff > maxE) {
    if (nOn >= nOff && nOn > 0) nOn--;
    else nOff--;
  }
  // Extra on-ramps first, then interchanges (exit followed by entry), extra exits last.
  const seq = [];
  const pairs = Math.min(nOn, nOff);
  for (let i = 0; i < nOn - pairs; i++) seq.push('on');
  for (let i = 0; i < pairs; i++) seq.push('off', 'on');
  for (let i = 0; i < nOff - pairs; i++) seq.push('off');
  const ext = (t) => (t === 'on' ? [GEOM.approachLen, GEOM.mergeLen] : [GEOM.divergeLen, GEOM.rampLen]);
  const total = seq.reduce((s, t) => s + ext(t)[0] + ext(t)[1], 0);
  const avail = L - GEOM.startMargin - GEOM.endMargin;
  const gap = seq.length ? (avail - total) / seq.length : 0;
  const segs = [];
  let cursor = GEOM.startMargin + gap / 2;
  let onIdx = 0;
  let offIdx = 0;
  for (const t of seq) {
    const [b, a] = ext(t);
    const x = cursor + b;
    if (t === 'on') {
      segs.push({ type: 'on', num: ++onIdx, x, x0: x - b, xPar0: x, xPar1: x + a, x1: x + a });
    } else {
      segs.push({ type: 'off', num: ++offIdx, x, x0: x - b, xPar0: x - b, xPar1: x, x1: x + a });
    }
    cursor = x + a + gap;
  }
  segs.forEach((s, i) => {
    s.idx = i;
    s.mid = (s.xPar0 + s.xPar1) / 2;
    s.wall = { x: s.xPar1, len: 0, v: 0, wall: true };
  });
  return { L, segs, nOn, nOff };
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Equilibrium capacity (veh/h per lane) of the IDM for the current driver mix.
export function capacityPerLane(p) {
  const v0c = p.speedLimit * KMH;
  const v0t = Math.min(v0c, TRUCK.vMax);
  const tr = p.truckShare;
  // IDM+ equilibrium gap is simply s0 + vT.
  const se = (v, d) => d.s0 + v * d.T;
  let best = 0;
  const vTop = tr > 0 ? v0t : v0c;
  for (let v = 1; v <= vTop; v += 0.1) {
    const spacing = (1 - tr) * (se(v, CAR) + CAR.len) + tr * (se(v, TRUCK) + TRUCK.len);
    best = Math.max(best, v / spacing);
  }
  return best * 3600;
}

export class Simulation {
  constructor(params = {}) {
    this.p = { ...PARAM_DEFAULTS, ...params };
    this.reset();
  }

  // ---------------------------------------------------------------- setup
  reset(fill = true) {
    this.rng = mulberry32(this.p.seed * 9973 + 17);
    this.t = 0;
    this.nextId = 1;
    this.vehicles = [];
    this.geo = buildGeometry(this.p);
    this.mainQueue = 0;
    this.rampQueues = this.geo.segs.map(() => 0);
    this.nextMain = this.t + this.expRand(this.p.mainDemand);
    this.nextRamp = this.geo.segs.map(() => this.t + this.expRand(this.p.rampDemand));
    this.pendingMain = null;
    this.pendingRamp = this.geo.segs.map(() => null);
    this.resetStats();
    this.buildArrays();
    if (fill) this.fillRoad();
  }

  resetStats() {
    this.counts = { entered: 0, out: 0, exited: 0, missed: 0, laneChanges: 0 };
    this.depLog = []; // departure times (served vehicles)
    this.lcLog = []; // lane change times
    this.trips = []; // {t, dist, time}
    this.history = []; // per-second samples
    this.spaceTime = []; // columns of Float32Array mean speeds
    this.fdPoints = []; // fundamental diagram points {k, q, t}
    this.secAcc = null;
    this.lastSample = this.t;
    this.stNBins = Math.max(20, Math.min(160, Math.round(this.geo.L / 50)));
    this.sectionStats = [];
    this.recomputeSections();
  }

  expRand(ratePerHour) {
    if (!(ratePerHour > 0)) return Infinity;
    return -Math.log(1 - this.rng()) / (ratePerHour / 3600);
  }

  gauss() {
    const u = 1 - this.rng();
    const v = this.rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  setParam(key, value) {
    const old = this.p[key];
    this.p[key] = value;
    if (old === value) return;
    if (key === 'lengthKm' || key === 'seed') {
      this.reset();
    } else if (key === 'lanes') {
      this.changeLanes(value);
    } else if (key === 'onRamps' || key === 'offRamps') {
      this.rebuildRamps();
    } else if (key === 'mainDemand') {
      this.nextMain = this.t + this.expRand(value);
    } else if (key === 'rampDemand') {
      this.nextRamp = this.geo.segs.map(() => this.t + this.expRand(value));
    }
    this.recomputeSections();
  }

  changeLanes(n) {
    const N = n;
    for (const c of this.vehicles) {
      c.ghost = null;
      if (c.lane >= N) {
        c.lane = N - 1;
      }
    }
    // Drop vehicles that now overlap after squeezing lanes together.
    this.buildArrays();
    const remove = new Set();
    for (const arr of this.lanes) {
      for (let i = 0; i < arr.length - 1; i++) {
        const c = arr[i];
        const l = arr[i + 1];
        if (l.x - l.len - c.x < 1) remove.add(c.obstacle ? l : c);
      }
    }
    if (remove.size) this.vehicles = this.vehicles.filter((c) => !remove.has(c));
    this.buildArrays();
  }

  rebuildRamps() {
    this.geo = buildGeometry(this.p);
    this.vehicles = this.vehicles.filter((c) => c.lane >= 0);
    for (const c of this.vehicles) {
      c.ghost = null;
      if (c.obstacle) continue;
      if (c.dest >= 0 || c.planned >= 0) {
        c.dest = -1;
        c.planned = -1;
        this.assignDest(c, c.x);
      }
    }
    this.rampQueues = this.geo.segs.map(() => 0);
    this.nextRamp = this.geo.segs.map(() => this.t + this.expRand(this.p.rampDemand));
    this.pendingRamp = this.geo.segs.map(() => null);
    this.buildArrays();
  }

  // Vehicle factory. Driver parameters are drawn once; the global sliders
  // (speed limit, aggressiveness) apply on top of them in real time.
  spec() {
    const r = this.rng;
    const truck = r() < this.p.truckShare;
    const base = truck ? TRUCK : CAR;
    const het = 0.15 + 0.85 * this.p.variability;
    return {
      truck,
      len: base.len,
      aMax: base.aMax * (1 + (r() - 0.5) * 0.3 * het),
      b: base.b,
      s0: base.s0,
      T: base.T * (1 + (r() - 0.5) * 0.3 * het),
      v0f: 1 + (r() - 0.5) * 0.3 * het,
      aggrOff: (r() - 0.5) * 0.5 * het,
      react: 0.3 + r() * 0.5, // reaction time (s): decisions are held this long
    };
  }

  makeVehicle(spec, x, lane, seg, v) {
    const preassigned = 'dest' in spec;
    const c = {
      id: this.nextId++,
      ...spec,
      x,
      lane,
      seg,
      ly: lane,
      v,
      a: 0,
      v0e: v,
      dest: -1,
      planned: -1,
      revealAt: 0,
      urg: 0,
      blocked: 0,
      coop: false,
      spawnX: x,
      spawnT: this.t,
      nextLC: this.t + this.rng() * 0.5,
      cooldownUntil: 0,
      noise: 0,
      blocker: null,
      nextDecide: 0,
      tf: 1, // time-gap multiplier, < 1 right after a cut-in, relaxes back to 1
      idx: 0,
      hue: this.rng(),
    };
    if (preassigned) {
      c.dest = spec.dest;
      c.planned = spec.planned;
      c.revealAt = spec.revealAt;
    } else this.assignDest(c, x);
    this.vehicles.push(c);
    return c;
  }

  // Each vehicle may want to leave at one exit downstream of where it entered.
  assignDest(c, fromX) {
    const exits = this.geo.segs.filter((s) => s.type === 'off' && s.xPar0 > fromX + 30);
    if (!exits.length || this.rng() >= this.p.exitShare) return;
    const e = exits[Math.floor(this.rng() * exits.length)];
    if (this.rng() < this.p.lateShare) {
      // Late decider: drives like through traffic until close to the exit.
      c.planned = e.idx;
      c.revealAt = e.xPar1 - (160 + this.rng() * 260);
      if (c.revealAt <= fromX) c.dest = e.idx;
    } else {
      c.dest = e.idx;
    }
  }

  fillRoad() {
    const N = this.p.lanes;
    const vFree = this.p.speedLimit * KMH * 0.95;
    const qLane = this.p.mainDemand / 3600 / N;
    if (qLane <= 0) return;
    const spacing = Math.max(28, vFree / qLane);
    const L = this.geo.L;
    for (let lane = 0; lane < N; lane++) {
      let x = this.rng() * spacing;
      while (x < L - 20) {
        const sp = this.spec();
        if (!(sp.truck && N >= 3 && lane === N - 1)) {
          this.makeVehicle(sp, x, lane, -1, vFree * 0.95);
          this.counts.entered++;
        }
        x += spacing * (0.6 + this.rng() * 0.8);
      }
    }
    this.buildArrays();
  }

  toggleIncident(x, lane) {
    if (lane < 0 || lane >= this.p.lanes) return;
    const near = this.vehicles.find((c) => c.obstacle && c.lane === lane && Math.abs(c.x - 4 - x) < 40);
    if (near) {
      this.vehicles = this.vehicles.filter((c) => c !== near);
    } else {
      this.vehicles.push({
        id: this.nextId++,
        obstacle: true,
        x: x + 4,
        lane,
        seg: -1,
        ly: lane,
        len: 8,
        v: 0,
        a: 0,
        until: this.t + 120,
      });
    }
    this.buildArrays();
  }

  clearIncidents() {
    this.vehicles = this.vehicles.filter((c) => !c.obstacle);
    this.buildArrays();
  }

  addBurst(n) {
    this.mainQueue += n;
  }

  // ---------------------------------------------------------- neighbours
  buildArrays() {
    const N = this.p.lanes;
    this.lanes = Array.from({ length: N }, () => []);
    this.aux = this.geo.segs.map(() => []);
    for (const c of this.vehicles) {
      if (c.lane >= 0) this.lanes[c.lane].push(c);
      else this.aux[c.seg].push(c);
      // While changing lanes a vehicle still occupies its old lane.
      const g = c.ghost;
      if (g) {
        if (this.t >= g.until) {
          c.ghost = null;
        } else {
          g.x = c.x;
          g.v = c.v;
          if (g.lane >= 0) {
            if (g.lane < N) this.lanes[g.lane].push(g);
          } else if (this.aux[g.seg]) this.aux[g.seg].push(g);
        }
      }
    }
    const byX = (a, b) => a.x - b.x;
    for (const arr of this.lanes) {
      arr.sort(byX);
      for (let i = 0; i < arr.length; i++) arr[i].idx = i;
    }
    for (const arr of this.aux) {
      arr.sort(byX);
      for (let i = 0; i < arr.length; i++) arr[i].idx = i;
    }
  }

  arrayOf(c) {
    return c.lane >= 0 ? this.lanes[c.lane] : this.aux[c.seg];
  }

  leaderOf(c, arr, i) {
    let l = arr[i + 1] || null;
    if (c.lane === -1) {
      const s = this.geo.segs[c.seg];
      if (s.type === 'on' && (!l || l.x - l.len > s.wall.x)) l = s.wall;
    }
    return l;
  }

  // First vehicle in arr with x > pos is the leader, the one before it the follower.
  neighbours(arr, pos) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (arr[m].x > pos) hi = m;
      else lo = m + 1;
    }
    return [arr[lo] || null, arr[lo - 1] || null, lo];
  }

  // -------------------------------------------------------------- driving
  idm(c, l) {
    const v = c.v;
    const v0 = c.v0e;
    const r = v / v0;
    const r4 = r * r * r * r;
    const af = v <= v0 ? 1 - r4 : -Math.min(c.b / c.aMax, r4 - 1);
    if (!l) return c.aMax * af;
    let s = l.x - l.len - c.x;
    if (s < 0.1) s = 0.1;
    const ss = c.s0 + Math.max(0, v * c.T * c.tf + (v * (v - l.v)) / (2 * Math.sqrt(c.aMax * c.b)));
    const q = ss / s;
    const a = c.aMax * Math.min(af, 1 - q * q);
    return a < -B_MAX ? -B_MAX : a;
  }

  prepare(c, arr) {
    const p = this.p;
    const segs = this.geo.segs;
    let v0 = (c.truck ? Math.min(p.speedLimit * KMH, TRUCK.vMax) : p.speedLimit * KMH) * c.v0f;
    c.urg = 0;
    c.blocked = 0;
    c.coop = false;
    if (c.planned >= 0 && c.dest < 0 && c.x >= c.revealAt) {
      c.dest = c.planned;
      c.planned = -1;
    }
    if (c.lane === -1) {
      const s = segs[c.seg];
      if (s.type === 'on') {
        if (c.x < s.xPar0) v0 = Math.min(v0, 75 * KMH);
        c.urg = clamp((c.x - s.xPar0) / (s.xPar1 - s.xPar0), 0, 1);
      } else {
        v0 = Math.min(v0, c.x > s.xPar1 ? 60 * KMH : 85 * KMH);
      }
    } else {
      if (c.dest >= 0) {
        const s = segs[c.dest];
        const d = s.xPar1 - c.x;
        const need = (c.lane + 1) * 280 + 120;
        c.urg = clamp(1 - (d - 40) / need, 0, 1);
        // A driver close to the exit slows down to find a gap - but nobody
        // stops in the fast lane: from lane 2+ they would rather miss the exit.
        if (c.urg > 0.6 && c.lane <= 1) v0 = Math.max(v0 * (1 - 1.2 * (c.urg - 0.6)), c.lane === 0 ? 9 : 16);
      }
      const l = arr[c.idx + 1];
      if (l && l.obstacle) {
        const gap = l.x - l.len - c.x;
        if (gap < 300) c.blocked = 1 - gap / 300;
      }
      if (c.lane === 0) {
        for (const s of segs) {
          if (s.type === 'on' && c.x > s.x0 && c.x < s.xPar1 && this.aux[s.idx].length) {
            c.coop = true;
            break;
          }
        }
      }
    }
    c.v0e = v0;
  }

  desire(c, dir, toAux) {
    let b = dir < 0 ? KEEP_RIGHT : -KEEP_RIGHT;
    if (c.truck) b += dir < 0 ? 0.2 : -0.2;
    if (c.lane === -1) {
      // merging from an on-ramp
      b = 0.3 + 5 * c.urg;
    } else if (c.dest >= 0 && c.urg > 0) {
      if (dir < 0) b += 0.2 + 4 * c.urg + (toAux ? 1 : 0);
      else b -= 0.5 + 8 * c.urg;
    } else if (c.dest >= 0) {
      // exit-bound drivers drift right well before the exit and never left
      b += dir < 0 ? 0.4 : -0.4;
    }
    if (c.blocked > 0) b += 1 + 3 * c.blocked;
    if (c.coop && dir > 0) b += 0.35 * (1 - this.p.aggressiveness);
    return b;
  }

  tryLaneChange(c) {
    const N = this.p.lanes;
    const aggr = clamp(this.p.aggressiveness + c.aggrOff, 0, 1);
    const urgency = Math.max(c.urg, c.blocked);
    const mandatory = c.lane === -1 || urgency > 0.25;
    if (!mandatory && (c.ghost || this.t < c.cooldownUntil)) return;

    let pol = 0.6 * (1 - aggr);
    if (mandatory) pol *= 1 - urgency;
    const thr = 0.05 + 0.25 * (1 - aggr);
    const bSafe = 1.5 + 5.5 * aggr + 3 * urgency;

    const arr = this.arrayOf(c);
    const i = c.idx;
    let lead = this.leaderOf(c, arr, i);
    if (lead && lead.shadow && lead.owner === c) lead = this.leaderOf(c, arr, i + 1);
    const fol = arr[i - 1] || null;
    const accCur = this.idm(c, lead);
    const realFol = fol && !fol.shadow && !fol.obstacle ? fol : null;
    const oldFolOld = realFol ? this.idm(realFol, c) : 0;
    const oldFolNew = realFol ? this.idm(realFol, lead) : 0;

    const cands = [];
    if (c.lane === -1) {
      const s = this.geo.segs[c.seg];
      if (s.type === 'on' && c.x >= s.xPar0) cands.push({ lane: 0, seg: -1, dir: 1 });
    } else {
      const noTruckLane = c.truck && N >= 3 ? N - 1 : N;
      if (c.lane + 1 < N && c.lane + 1 < noTruckLane) cands.push({ lane: c.lane + 1, seg: -1, dir: 1 });
      if (c.lane > 0) cands.push({ lane: c.lane - 1, seg: -1, dir: -1 });
      if (c.lane === 0 && c.dest >= 0) {
        const s = this.geo.segs[c.dest];
        if (c.x >= s.xPar0 && c.x < s.xPar1 - 5) cands.push({ lane: -1, seg: s.idx, dir: -1, aux: true });
      }
    }
    if (!cands.length) return;

    // Minimum accepted time gap: calm drivers want ~1 s, pushy or desperate ones much less.
    const hMin = 1.0 - 0.75 * Math.max(aggr, urgency);
    let best = null;
    let bestScore = 0;
    // Direction a driver *must* go: right towards an exit, left when merging.
    const mustDir = c.lane === -1 ? 1 : c.dest >= 0 && c.urg > 0.3 ? -1 : 0;
    c.blocker = null;
    for (const cand of cands) {
      const tArr = cand.lane >= 0 ? this.lanes[cand.lane] : this.aux[cand.seg];
      const [nl, nf] = this.neighbours(tArr, c.x);
      const gapF = nl ? nl.x - nl.len - c.x : Infinity;
      const gapR = nf ? c.x - c.len - nf.x : Infinity;
      const blockF = gapF < 2 + c.v * hMin * 0.5;
      const blockR = nf && gapR < 2 + nf.v * hMin;
      if (blockF || blockR) {
        // Remember who is in the way, so the driver can brake to slot in behind.
        if (cand.dir === mustDir && !nf?.obstacle) c.blocker = blockR && !nf.shadow ? nf : blockF ? nl : null;
        continue;
      }
      // Both drivers accept a temporarily shorter time gap after the manoeuvre.
      const tfC = c.tf;
      if (mandatory) c.tf = Math.min(tfC, clamp(gapF / Math.max(c.v * c.T, 0.1), 0.4, 1));
      const accNew = this.idm(c, nl);
      cand.tf = c.tf;
      c.tf = tfC;
      if (accNew < -bSafe) continue;
      let newFolNew = 0;
      let newFolOld = 0;
      if (nf && !nf.obstacle && !nf.shadow) {
        const tfF = nf.tf;
        newFolOld = this.idm(nf, nl);
        // Followers only make room (accept a short gap) for drivers who *must*
        // change lanes; a discretionary cut-in simply forces them to brake.
        if (mandatory) nf.tf = Math.min(tfF, clamp(gapR / Math.max(nf.v * nf.T, 0.1), 0.5, 1));
        newFolNew = this.idm(nf, c);
        cand.nfTf = nf.tf;
        nf.tf = tfF;
        if (newFolNew < -bSafe) continue;
        cand.nf = nf;
      }
      const inc = accNew - accCur + pol * (newFolNew - newFolOld + oldFolNew - oldFolOld);
      const noise = (this.rng() - 0.5) * 0.5 * aggr;
      const score = inc + this.desire(c, cand.dir, cand.aux) - thr + noise;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    if (!best) return;
    c.blocker = null;
    c.tf = best.tf;
    if (best.nf) best.nf.tf = best.nfTf;

    arr.splice(i, 1);
    for (let k = i; k < arr.length; k++) arr[k].idx = k;
    const tArr = best.lane >= 0 ? this.lanes[best.lane] : this.aux[best.seg];
    const pos = this.neighbours(tArr, c.x)[2];
    tArr.splice(pos, 0, c);
    for (let k = pos; k < tArr.length; k++) tArr[k].idx = k;
    c.ghost = { shadow: true, owner: c, lane: c.lane, seg: c.seg, x: c.x, v: c.v, len: c.len, until: this.t + LC_TIME };
    c.lane = best.lane;
    c.seg = best.seg;
    c.cooldownUntil = this.t + LC_TIME + 1 + 6 * (1 - aggr);
    this.counts.laneChanges++;
    this.lcLog.push(this.t);
  }

  // ------------------------------------------------------------- spawning
  trySpawnMain() {
    const N = this.p.lanes;
    if (this.mainQueue <= 0) return;
    const order = [];
    for (let lane = 0; lane < N; lane++) {
      const first = this.lanes[lane][0];
      order.push({ lane, gap: first ? first.x - first.len : Infinity, first });
    }
    order.sort((a, b) => b.gap - a.gap);
    if (!this.pendingMain && this.mainQueue > 0) {
      const sp = this.spec();
      sp.dest = -1;
      sp.planned = -1;
      sp.revealAt = 0;
      this.assignDest(sp, 0);
      this.pendingMain = sp;
    }
    // Drivers who know they will exit arrive already in the right-hand lanes.
    if (this.pendingMain && this.pendingMain.dest >= 0) order.sort((a, b) => a.lane - b.lane);
    for (const o of order) {
      if (this.mainQueue <= 0) break;
      if (!this.pendingMain) {
        const nsp = this.spec();
        nsp.dest = -1;
        nsp.planned = -1;
        nsp.revealAt = 0;
        this.assignDest(nsp, 0);
        this.pendingMain = nsp;
      }
      const sp = this.pendingMain;
      if (sp.truck && N >= 3 && o.lane === N - 1) continue;
      if (sp.dest >= 0 && o.lane > Math.floor((N - 1) / 2)) continue;
      const v = this.insertSpeed(sp, o.first, o.gap, this.p.speedLimit * KMH * sp.v0f);
      if (v < 0) continue;
      this.makeVehicle(sp, 0, o.lane, -1, v);
      this.pendingMain = null;
      this.mainQueue--;
      this.counts.entered++;
    }
  }

  trySpawnRamp(s) {
    if (this.rampQueues[s.idx] <= 0) return;
    const arr = this.aux[s.idx];
    const first = arr[0];
    if (!this.pendingRamp[s.idx]) this.pendingRamp[s.idx] = this.spec();
    const sp = this.pendingRamp[s.idx];
    const gap = first ? first.x - first.len - s.x0 : Infinity;
    const v = this.insertSpeed(sp, first, gap, 70 * KMH);
    if (v < 0) return;
    this.makeVehicle(sp, s.x0, -1, s.idx, v);
    this.pendingRamp[s.idx] = null;
    this.rampQueues[s.idx]--;
    this.counts.entered++;
  }

  // Speed at which a new vehicle can safely enter behind `first`, or -1.
  // Vehicles enter at the speed of the traffic ahead, at equilibrium spacing,
  // so the boundary itself never becomes a bottleneck.
  insertSpeed(sp, first, gap, vDes) {
    if (!first) return vDes;
    const v = Math.min(vDes, first.v + Math.max(0, (gap - 80) / 8));
    return gap >= sp.s0 + v * sp.T ? v : -1;
  }

  // ----------------------------------------------------------------- step
  step(dt) {
    const p = this.p;
    const segs = this.geo.segs;
    const L = this.geo.L;
    this.buildArrays();

    for (const arr of this.lanes) for (const c of arr) if (!c.obstacle && !c.shadow) this.prepare(c, arr);
    for (const arr of this.aux) for (const c of arr) if (!c.shadow) this.prepare(c, arr);

    for (const c of this.vehicles) {
      if (c.obstacle || this.t < c.nextLC) continue;
      c.nextLC = this.t + 0.35 + this.rng() * 0.3;
      this.tryLaneChange(c);
    }

    const sigma = 0.1 + 0.55 * p.variability;
    const accel = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        const c = arr[i];
        if (c.obstacle || c.shadow) continue;
        // Drivers re-evaluate only every `react` seconds (reaction time) and keep
        // their last pedal input in between - unless a collision is imminent.
        const l = this.leaderOf(c, arr, i);
        const gap = l ? l.x - l.len - c.x : Infinity;
        if (this.t < c.nextDecide && gap > c.s0 + 1 && !(c.v < 0.5 && c.a < 0)) continue;
        c.nextDecide = this.t + c.react;
        let a = this.idm(c, l);
        // Mid-manoeuvre the driver still has to respect the car ahead in the old lane.
        if (c.ghost) {
          const g = c.ghost;
          const oldArr = g.lane >= 0 ? this.lanes[g.lane] : this.aux[g.seg];
          if (oldArr) {
            const ol = this.neighbours(oldArr, c.x)[0];
            if (ol && ol !== g) a = Math.min(a, this.idm(c, ol));
          }
        }
        // Gap seeking: a driver who must change lanes but has a car right beside
        // them in the target lane slows down to fall in behind it.
        const bl = c.blocker;
        if (bl && !bl.dead && Math.abs(bl.x - c.x) < 25 && c.urg > 0.6 && c.lane <= 1) {
          const ab = this.idm(c, bl);
          a = Math.min(a, Math.max(ab, -1 - 2.5 * (c.urg - 0.6) / 0.4));
        }
        c.noise += -c.noise * c.react * 0.5 + sigma * Math.sqrt(c.react) * this.gauss();
        if (c.v > 1) a += c.noise;
        c.a = Math.max(a, -B_MAX);
      }
    };
    this.lanes.forEach(accel);
    this.aux.forEach(accel);

    const lcRate = dt / LC_TIME;
    for (const c of this.vehicles) {
      if (c.obstacle) continue;
      const nv = c.v + c.a * dt;
      if (nv < 0) {
        c.x += c.a < 0 ? (-c.v * c.v) / (2 * c.a) : 0;
        c.v = 0;
      } else {
        c.x += c.v * dt + 0.5 * c.a * dt * dt;
        c.v = nv;
      }
      if (c.tf < 1) c.tf = Math.min(1, c.tf + dt / 12);
      const d = c.lane - c.ly;
      c.ly += d > lcRate ? lcRate : d < -lcRate ? -lcRate : d;
    }

    // Removals and lane-related bookkeeping.
    let removed = false;
    for (const c of this.vehicles) {
      if (c.obstacle) {
        if (this.t > c.until) {
          c.dead = true;
          removed = true;
        }
        continue;
      }
      if (c.lane >= 0) {
        if (c.x > L) {
          this.counts.out++;
          this.depart(c);
          removed = true;
        } else if (c.dest >= 0 && c.x > segs[c.dest].xPar1) {
          // Missed the exit: take the next one, if any.
          this.counts.missed++;
          const next = segs.find((s) => s.type === 'off' && s.xPar0 > c.x + 30);
          c.dest = next ? next.idx : -1;
          c.missed = true;
        }
      } else {
        const s = segs[c.seg];
        if (s.type === 'off' && c.x > s.x1) {
          this.counts.exited++;
          this.depart(c);
          removed = true;
        } else if (s.type === 'on' && c.x > s.xPar1 - 0.2) {
          c.x = s.xPar1 - 0.2;
          c.v = 0;
        }
      }
    }
    if (removed) this.vehicles = this.vehicles.filter((c) => !c.dead);

    // Arrivals.
    this.buildArrays();
    while (this.nextMain <= this.t) {
      this.mainQueue = Math.min(this.mainQueue + 1, 99999);
      this.nextMain += this.expRand(p.mainDemand);
    }
    this.trySpawnMain();
    for (const s of segs) {
      if (s.type !== 'on') continue;
      while (this.nextRamp[s.idx] <= this.t) {
        this.rampQueues[s.idx] = Math.min(this.rampQueues[s.idx] + 1, 99999);
        this.nextRamp[s.idx] += this.expRand(p.rampDemand);
      }
      this.trySpawnRamp(s);
    }

    this.t += dt;
    if (this.t - this.lastSample >= 1) {
      this.lastSample += 1;
      this.sample();
    }
  }

  depart(c) {
    c.dead = true;
    this.depLog.push(this.t);
    this.trips.push({ t: this.t, dist: c.x - c.spawnX, time: this.t - c.spawnT });
  }

  // -------------------------------------------------------------- analysis
  // Sections are bounded by the middle of every ramp's parallel lane.
  recomputeSections() {
    const p = this.p;
    const segs = this.geo.segs;
    const L = this.geo.L;
    const bounds = [0, ...segs.map((s) => s.mid), L];
    const capLane = capacityPerLane(p);
    // Expected flow in every section from demand + exit choice rule.
    const entries = [{ x: 0, q: p.mainDemand }];
    for (const s of segs) if (s.type === 'on') entries.push({ x: s.mid, from: s.x0, q: p.rampDemand });
    const secs = [];
    for (let k = 0; k < bounds.length - 1; k++) {
      const a = bounds[k];
      const b = bounds[k + 1];
      let demand = 0;
      for (const e of entries) {
        if (e.x > a + 1) continue;
        const from = e.from ?? e.x;
        const downstream = segs.filter((s) => s.type === 'off' && s.xPar0 > from + 30);
        const passed = downstream.filter((s) => s.mid <= a + 1).length;
        const share = downstream.length ? (p.exitShare * passed) / downstream.length : 0;
        demand += e.q * (1 - share);
      }
      const startSeg = segs.find((s) => Math.abs(s.mid - a) < 1);
      const endSeg = segs.find((s) => Math.abs(s.mid - b) < 1);
      secs.push({ a, b, demand, cap: capLane * p.lanes, capLane, startSeg, endSeg });
    }
    this.sections = secs;
    this.capLane = capLane;
    this.sectionStats = secs.map(() => ({ k: 0, v: 0, q: 0, n: 0 }));
    this.secAcc = secs.map(() => ({ k: 0, q: 0, n: 0 }));
  }

  sample() {
    const p = this.p;
    const L = this.geo.L;
    const N = p.lanes;
    const t = this.t;
    const nb = this.stNBins;
    const binLen = L / nb;
    const sumV = new Float32Array(nb);
    const cnt = new Float32Array(nb);
    const secs = this.sections;
    const sc = secs.map(() => ({ n: 0, v: 0 }));
    let n = 0;
    let vs = 0;
    let onRoad = 0;
    for (const c of this.vehicles) {
      if (c.obstacle) continue;
      onRoad++;
      if (c.lane < 0) continue;
      n++;
      vs += c.v;
      // Spread each vehicle over neighbouring bins so the diagram shows
      // traffic states rather than individual cars.
      const bi = Math.min(nb - 1, Math.max(0, Math.floor(c.x / binLen)));
      for (let d = -1; d <= 1; d++) {
        const j = bi + d;
        if (j < 0 || j >= nb) continue;
        const w = d === 0 ? 1 : 0.5;
        sumV[j] += c.v * w;
        cnt[j] += w;
      }
      for (let k = 0; k < secs.length; k++) {
        if (c.x >= secs[k].a && c.x < secs[k].b) {
          sc[k].n++;
          sc[k].v += c.v;
          break;
        }
      }
    }
    const col = new Float32Array(nb);
    for (let i = 0; i < nb; i++) col[i] = cnt[i] ? sumV[i] / cnt[i] : NaN;
    this.spaceTime.push(col);
    if (this.spaceTime.length > 300) this.spaceTime.shift();

    // Section density / speed / flow (Edie), smoothed.
    const alpha = 1 - Math.exp(-1 / 20);
    for (let k = 0; k < secs.length; k++) {
      const lenKm = (secs[k].b - secs[k].a) / 1000;
      const kLane = sc[k].n / lenKm / N; // veh/km/lane
      const vMean = sc[k].n ? (sc[k].v / sc[k].n) * 3.6 : p.speedLimit;
      const qLane = kLane * vMean; // veh/h/lane
      const st = this.sectionStats[k];
      if (st.n === 0) {
        st.k = kLane;
        st.v = vMean;
        st.q = qLane;
      } else {
        st.k += alpha * (kLane - st.k);
        st.v += alpha * (vMean - st.v);
        st.q += alpha * (qLane - st.q);
      }
      st.n++;
      const acc = this.secAcc[k];
      acc.k += kLane;
      acc.q += qLane;
      acc.n++;
      if (acc.n >= 10) {
        this.fdPoints.push({ k: acc.k / acc.n, q: acc.q / acc.n, t });
        acc.k = acc.q = acc.n = 0;
      }
    }
    while (this.fdPoints.length > 600) this.fdPoints.shift();

    const win = 60;
    while (this.depLog.length && this.depLog[0] < t - win) this.depLog.shift();
    while (this.lcLog.length && this.lcLog[0] < t - win) this.lcLog.shift();
    while (this.trips.length && this.trips[0].t < t - 120) this.trips.shift();
    const span = Math.min(win, Math.max(1, t));
    let dist = 0;
    let time = 0;
    let delay = 0;
    const vRef = p.speedLimit * KMH;
    for (const tr of this.trips) {
      dist += tr.dist;
      time += tr.time;
      delay += Math.max(0, tr.time - tr.dist / vRef);
    }
    const nOn = this.geo.segs.filter((s) => s.type === 'on').length;
    const h = {
      t,
      served: (this.depLog.length / span) * 3600,
      demand: p.mainDemand + nOn * p.rampDemand,
      speed: n ? (vs / n) * 3.6 : p.speedLimit,
      onRoad,
      queue: this.mainQueue + this.rampQueues.reduce((a, b) => a + b, 0),
      lcPerMin: (this.lcLog.length / span) * 60,
      tripSpeed: time > 0 ? (dist / time) * 3.6 : NaN,
      delay: this.trips.length ? delay / this.trips.length : 0,
      density: n / (L / 1000) / N,
    };
    this.history.push(h);
    if (this.history.length > 900) this.history.shift();
  }

  latest() {
    return this.history[this.history.length - 1] || null;
  }

  // Averages over the last `secs` seconds - used to record experiment results.
  summary(secs = 120) {
    const hs = this.history.filter((h) => h.t > this.t - secs);
    const avg = (f) => (hs.length ? hs.reduce((s, h) => s + (Number.isFinite(h[f]) ? h[f] : 0), 0) / hs.length : 0);
    return {
      served: avg('served'),
      demand: avg('demand'),
      speed: avg('speed'),
      tripSpeed: avg('tripSpeed'),
      delay: avg('delay'),
      queue: this.latest()?.queue ?? 0,
      lcPerMin: avg('lcPerMin'),
      density: avg('density'),
      missed: this.counts.missed,
      seconds: Math.min(secs, this.t),
    };
  }
}

// Highway Capacity Manual-style level of service by density (veh/km/lane).
export function levelOfService(k) {
  if (k <= 7) return 'A';
  if (k <= 11) return 'B';
  if (k <= 16) return 'C';
  if (k <= 22) return 'D';
  if (k <= 28) return 'E';
  return 'F';
}
