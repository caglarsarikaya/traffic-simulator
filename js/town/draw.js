// Manhattan Lord: isometric renderer. Everything is drawn with canvas paths, no images.
import { N, ROADS, BUILD, LAND } from './data.js';
import { TERRAIN, T_JERSEY, HOODS, BRIDGES, SITES, SHORE, MAIN, HOOD_AT, START_HOOD, isWater } from './nyc.js';
import { tk, tx, ty } from './roads.js';
import { PowerGrid } from './power.js';
import { whereIs, ISSUE_ICONS } from './issues.js';

export const TW = 64;
export const TH = 32;

/** How far each water tile is from land (for shallows), up to 8. */
const DEPTH = new Uint8Array(N * N).fill(8);
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    if (!isWater(x, y)) continue;
    let d = 8;
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) if (!isWater(x + dx, y + dy) && x + dx >= 0 && y + dy >= 0 && x + dx < N && y + dy < N) d = Math.min(d, Math.max(Math.abs(dx), Math.abs(dy)));
    DEPTH[y * N + x] = d;
  }
}
/** The Central Park lake (tiles). */
const LAKE = (x, y) => (x >= 26 && x <= 28 && y >= 9 && y <= 11) || (x === 27 && y === 15);

/** Tiles per side (works for ghosts and selections that are plain objects too). */
const sizeOf = (b) => (b && BUILD[b.type]?.size) || 1;

const hash = (x, y) => {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h ^= h >>> 13;
  return ((h >>> 0) % 1000) / 1000;
};
/** '#rrggbb' or 'rgb(r,g,b)' → [r, g, b] (so shades of shades work). */
const rgb = (col) => {
  if (col[0] === '#') {
    const p = parseInt(col.slice(1), 16);
    return [(p >> 16) & 255, (p >> 8) & 255, p & 255];
  }
  return col.match(/\d+/g).slice(0, 3).map(Number);
};
const mix = (a, b, t) => {
  const pa = rgb(a);
  const pb = rgb(b);
  const [r, g, bl] = pa.map((v, i) => Math.round(v * (1 - t) + pb[i] * t));
  return `rgb(${r},${g},${bl})`;
};
const shade = (col, f) => {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  const [r, g, b] = rgb(col);
  return `rgb(${c(r)},${c(g)},${c(b)})`;
};

export class Renderer {
  constructor(canvas, world) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = world;
    this.cam = { x: 0, y: 0, z: 1 };
    this.particles = [];
    this.lights = [];
    this.t = 0;
    this.hover = null; // {x, y, ok, type}
    this.selected = null;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.W = this.cv.clientWidth;
    this.H = this.cv.clientHeight;
    this.cv.width = Math.round(this.W * dpr);
    this.cv.height = Math.round(this.H * dpr);
  }

  centerOn(wx, wy) {
    const z = this.cam.z;
    this.cam.x = this.W / 2 - ((wx - wy) * TW) / 2 * z;
    this.cam.y = this.H / 2 - ((wx + wy) * TH) / 2 * z;
  }

  /** Show the starting neighbourhood (the Financial District), centred, as large as fits. */
  fitStartPlot() {
    const span = 16;
    this.cam.z = Math.max(0.5, Math.min(1.2, (this.W * 0.95) / (span * TW), (this.H * 0.75) / (span * TH)));
    this.centerOn(...HOODS[START_HOOD].center);
  }

  // World (tile units) → screen px. h lifts the point up (px at zoom 1).
  P(wx, wy, h = 0) {
    const z = this.cam.z;
    return [((wx - wy) * TW) / 2 * z + this.cam.x, ((wx + wy) * TH) / 2 * z - h * z + this.cam.y];
  }

  toWorld(sx, sy) {
    const z = this.cam.z;
    const a = (sx - this.cam.x) / ((TW / 2) * z);
    const b = (sy - this.cam.y) / ((TH / 2) * z);
    return [(a + b) / 2, (b - a) / 2];
  }

  zoomAt(sx, sy, f) {
    if (!Number.isFinite(f) || f <= 0) return;
    const [wx, wy] = this.toWorld(sx, sy);
    this.cam.z = Math.max(0.35, Math.min(3, this.cam.z * f));
    const [nx, ny] = this.P(wx, wy);
    this.cam.x += sx - nx;
    this.cam.y += sy - ny;
    this.clampCam();
  }

  clampCam() {
    // Recover from a broken camera instead of drawing an empty backdrop forever.
    if (![this.cam.x, this.cam.y, this.cam.z].every(Number.isFinite)) {
      this.cam.z = Number.isFinite(this.cam.z) && this.cam.z > 0 ? this.cam.z : 1;
      this.centerOn(N / 2, N / 2);
    }
    const [cx, cy] = this.toWorld(this.W / 2, this.H / 2);
    const m = 2;
    const kx = Math.max(-m, Math.min(N + m, cx));
    const ky = Math.max(-m, Math.min(N + m, cy));
    if (kx !== cx || ky !== cy) this.centerOn(kx, ky);
  }

  // ----------------------------------------------------------- primitives
  poly(pts, fill, stroke) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.stroke();
    }
  }

  /** Outline of a size×size block of tiles. */
  area(x, y, size = 1) {
    return [this.P(x, y), this.P(x + size, y), this.P(x + size, y + size), this.P(x, y + size)];
  }

  diamond(x, y, inset = 0) {
    const i = inset;
    return [this.P(x + i, y + i), this.P(x + 1 - i, y + i), this.P(x + 1 - i, y + 1 - i), this.P(x + i, y + 1 - i)];
  }

  // An iso box on tile (x,y), `size` tiles per side, standing `base` units up
  // (e.g. on a roof). Returns the face helpers for decorations.
  box(x, y, k, h, wall, roof, opts = {}) {
    const s = opts.size || 1;
    const z0 = opts.base || 0;
    const A = [x + k, y + k];
    const B = [x + s - k, y + k];
    const C = [x + s - k, y + s - k];
    const D = [x + k, y + s - k];
    const p = (q, hh) => this.P(q[0], q[1], z0 + hh);
    this.poly([p(D, 0), p(C, 0), p(C, h), p(D, h)], shade(wall, 0.78));
    this.poly([p(C, 0), p(B, 0), p(B, h), p(C, h)], shade(wall, 0.98));
    this.poly([p(A, h), p(B, h), p(C, h), p(D, h)], roof || shade(wall, 1.15), opts.edge);
    // face(u0,u1,v0,v1) on the left (+y) or right (+x) visible face
    const face = (side, u0, u1, v0, v1) => {
      const [P0, P1] = side === 'L' ? [D, C] : [C, B];
      const at = (u, v) => this.P(P0[0] + (P1[0] - P0[0]) * u, P0[1] + (P1[1] - P0[1]) * u, z0 + v * h);
      return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    };
    return { face, top: (hh = h) => [p(A, hh), p(B, hh), p(C, hh), p(D, hh)], h: z0 + h, x, y, s, k };
  }

  glow(sx, sy, r, color) {
    this.lights.push({ sx, sy, r, color });
  }

  // ---------------------------------------------------------------- frame
  draw(dt) {
    const w = this.w;
    const c = this.ctx;
    this.t += dt;
    this.lights = [];
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const green = Math.min(1, w.level / 4);
    // Manhattan is an island: the Hudson and the East River all around.
    const g = c.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, mix('#8cc8e2', '#7fb0c8', green));
    g.addColorStop(1, mix('#3f86b0', '#35617c', green));
    c.fillStyle = g;
    c.fillRect(0, 0, this.W, this.H);
    this.waves();

    // Ground and roads, back to front.
    for (let d = 0; d < 2 * N - 1; d++) {
      for (let x = Math.max(0, d - N + 1); x <= Math.min(N - 1, d); x++) {
        const y = d - x;
        const [sx, sy] = this.P(x + 0.5, y + 0.5);
        const m = 70 * this.cam.z;
        if (sx < -m || sx > this.W + m || sy < -m || sy > this.H + m * 2) continue;
        this.ground(x, y, green);
        this.landTint(x, y);
        if (!w.owns(x, y) && !w.roadLevels[tk(x, y)] && !isWater(x, y)) this.poly(this.diamond(x, y), 'rgba(40,30,30,0.3)');
      }
    }

    this.landBorders();
    this.bridgeDecks();

    // Objects sorted by depth.
    const objs = [];
    for (const b of w.buildings.values()) objs.push({ d: b.x + b.y + 2 * sizeOf(b) - 1, f: () => this.building(b) });
    for (const e of w.lines.edges()) objs.push({ d: e.a + e.b + 0.5, f: () => this.line(e) });
    for (const br of BRIDGES) if (w.bridges[BRIDGES.indexOf(br)]) for (const t of [0.25, 0.75]) {
      const [x0, x1] = [tx(br.tiles[0]), tx(br.tiles[br.tiles.length - 1]) + 1];
      const tX = x0 + (x1 - x0) * t;
      objs.push({ d: tX + br.y + 1, f: () => this.bridgeTower(br, tX) });
    }
    SITES.forEach((site, i) => {
      if (w.hoods[site.hoodIndex] && w.siteAt(site.x, site.y) === i) objs.push({ d: site.x + site.y + 2 * site.size - 1, f: () => this.lockedSite(site) });
    });
    for (let k = 0; k < N * N; k++) {
      if (HOOD_AT[k] >= 0 && HOODS[HOOD_AT[k]].park && !LAKE(tx(k), ty(k)) && hash(tx(k) * 3, ty(k) * 7) > 0.45) objs.push({ d: tx(k) + ty(k) + 0.9, f: () => this.tree(tx(k) + (hash(tx(k), ty(k) * 5) - 0.5) * 0.4, ty(k) + (hash(tx(k) * 9, ty(k)) - 0.5) * 0.4) });
      const s = w.scenery[k];
      if (s) objs.push({ d: tx(k) + ty(k) + 0.9, f: () => this.scenery(tx(k), ty(k), s) });
      if (w.roadLevels[k] >= 2 && (tx(k) + ty(k)) % 3 === 0) objs.push({ d: tx(k) + ty(k) + 0.2, f: () => this.lamp(tx(k), ty(k), w.roadLevels[k]) });
    }
    for (const car of w.cars) if (car.wx != null) objs.push({ d: car.wx + car.wy, f: () => this.car(car) });
    for (const p of this.particles) if (p.kind !== 'text') objs.push({ d: p.x + p.y + 0.5, f: () => this.particle(p) });
    if (this.hover && this.hover.type && BUILD[this.hover.type]) {
      const hv = this.hover;
      objs.push({ d: hv.x + hv.y + 2 * sizeOf(hv) - 1, f: () => this.ghost(hv) });
    }
    objs.sort((a, b) => a.d - b.d);
    for (const o of objs) o.f();

    this.noRoadMarkers();

    // Hover / selection outlines
    if (this.hover?.edge) {
      const [[x0, y0], [x1, y1]] = PowerGrid.ends(this.hover.edge);
      c.lineWidth = 4;
      c.strokeStyle = this.hover.ok ? '#50dc78' : '#f04646';
      c.beginPath();
      c.moveTo(...this.P(x0, y0));
      c.lineTo(...this.P(x1, y1));
      c.stroke();
    } else if (this.hover) {
      c.lineWidth = 2;
      this.poly(this.area(this.hover.x, this.hover.y, this.hover.size || 1), this.hover.ok ? 'rgba(80,220,120,0.25)' : 'rgba(240,70,70,0.25)', this.hover.ok ? '#50dc78' : '#f04646');
    }
    if (this.selected?.hood != null) {
      for (const k of HOODS[this.selected.hood].tiles) this.poly(this.diamond(tx(k), ty(k)), 'rgba(125,249,255,0.22)');
    } else if (this.selected?.bridge != null) {
      c.lineWidth = 2;
      for (const k of BRIDGES[this.selected.bridge].tiles) this.poly(this.diamond(tx(k), ty(k)), 'rgba(125,249,255,0.25)', '#7df9ff');
    } else if (this.selected?.site != null) {
      const st = SITES[this.selected.site];
      c.lineWidth = 2.5;
      this.poly(this.area(st.x, st.y, st.size), 'rgba(255,215,90,0.2)', '#ffd75a');
    } else if (this.selected) {
      c.lineWidth = 2.5;
      this.poly(this.area(this.selected.x, this.selected.y, sizeOf(this.selected)), null, '#7df9ff');
    }
    c.lineWidth = 1;

    // Night
    const dark = this.darkness();
    if (dark > 0) {
      c.fillStyle = `rgba(12,18,48,${dark})`;
      c.fillRect(0, 0, this.W, this.H);
      c.globalCompositeOperation = 'lighter';
      for (const l of this.lights) {
        const rg = c.createRadialGradient(l.sx, l.sy, 0, l.sx, l.sy, l.r);
        rg.addColorStop(0, l.color);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = rg;
        c.globalAlpha = Math.min(1, dark * 1.8);
        c.fillRect(l.sx - l.r, l.sy - l.r, l.r * 2, l.r * 2);
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }

    this.forSaleSigns();
    this.siteSigns();
    this.issueMarkers();
    // Floating money texts on top of everything.
    for (const p of this.particles) if (p.kind === 'text') this.particle(p);
    this.updateParticles(dt);
  }

  /** Little ripples drifting on the rivers. */
  waves() {
    const c = this.ctx;
    const z = this.cam.z;
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.lineWidth = Math.max(1, 1.2 * z);
    for (let i = 0; i < 70; i++) {
      const wx = -14 + hash(i, 1) * (N + 28);
      const wy = -14 + hash(i, 2) * (N + 28);
      if (wx > -1 && wx < N + 1 && wy > -1 && wy < N + 1) continue;
      const [sx, sy] = this.P(wx + Math.sin(this.t * 0.3 + i) * 0.4, wy);
      if (sx < -20 || sx > this.W + 20 || sy < -20 || sy > this.H + 20) continue;
      c.beginPath();
      c.moveTo(sx - 7 * z, sy);
      c.quadraticCurveTo(sx - 3.5 * z, sy - 3 * z, sx, sy);
      c.quadraticCurveTo(sx + 3.5 * z, sy - 3 * z, sx + 7 * z, sy);
      c.stroke();
    }
    c.lineWidth = 1;
  }

  /** Bridge decks over the water: solid once bought, a dashed ghost while for sale. */
  bridgeDecks() {
    const w = this.w;
    const c = this.ctx;
    BRIDGES.forEach((br, i) => {
      const x0 = tx(br.tiles[0]);
      const x1 = tx(br.tiles[br.tiles.length - 1]) + 1;
      const y = br.y;
      if (w.bridges[i]) {
        // the deck stands on the water; the road itself is drawn by ground()
        this.poly([this.P(x0, y + 1, 0), this.P(x1, y + 1, 0), this.P(x1, y + 1, -10), this.P(x0, y + 1, -10)], '#4b4f56');
        return;
      }
      c.save();
      c.setLineDash([6 * this.cam.z, 5 * this.cam.z]);
      c.lineWidth = 2;
      const can = !w.canBuyBridge(i) || w.canBuyBridge(i) === 'Yeterli para yok';
      this.poly([this.P(x0, y), this.P(x1, y), this.P(x1, y + 1), this.P(x0, y + 1)], can ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)', can ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.3)');
      c.restore();
    });
  }

  /** Stone (or steel) towers and hanging cables of a bought bridge. */
  bridgeTower(br, at) {
    const c = this.ctx;
    const z = this.cam.z;
    const steel = br.id === 'queensboro' || br.id === 'gwb' || br.id === 'manhattanBridge';
    const col = br.id === 'manhattanBridge' ? '#7fa7c9' : steel ? '#8e979f' : '#b39b7d';
    const H = br.id === 'gwb' ? 70 : 54;
    for (const y of [br.y + 0.1, br.y + 0.9]) {
      const [bx, by] = this.P(at, y);
      c.fillStyle = shade(col, y > br.y + 0.5 ? 0.8 : 1);
      c.fillRect(bx - 3.5 * z, by - H * z, 7 * z, H * z);
      if (!steel) {
        // gothic arches
        c.fillStyle = 'rgba(40,40,50,0.45)';
        c.fillRect(bx - 1.6 * z, by - H * 0.75 * z, 3.2 * z, H * 0.25 * z);
      }
    }
    // cables from the tower tops down to the deck on both sides
    const x0 = tx(br.tiles[0]);
    const x1 = tx(br.tiles[br.tiles.length - 1]) + 1;
    c.strokeStyle = 'rgba(220,225,230,0.85)';
    c.lineWidth = Math.max(1, z);
    for (const y of [br.y + 0.1, br.y + 0.9]) {
      c.beginPath();
      const top = this.P(at, y, H);
      c.moveTo(...this.P(Math.max(x0, at - 3), y, 4));
      c.quadraticCurveTo(...this.P(at - 0.8, y, 14), ...top);
      c.quadraticCurveTo(...this.P(at + 0.8, y, 14), ...this.P(Math.min(x1, at + 3), y, 4));
      c.stroke();
    }
    c.lineWidth = 1;
    if (this.darkness() > 0) this.glow(...this.P(at, br.y + 0.5, H), 14 * z, 'rgba(255,240,200,0.8)');
  }

  /** A locked famous place: a fenced lot with the outline of what will stand there. */
  lockedSite(site) {
    const c = this.ctx;
    const z = this.cam.z;
    const s = site.size;
    this.poly(this.area(site.x + 0.06, site.y + 0.06, s - 0.12), 'rgba(120,100,60,0.35)');
    // a wooden hoarding around the lot
    const k = 0.08;
    const pts = [[site.x + k, site.y + k], [site.x + s - k, site.y + k], [site.x + s - k, site.y + s - k], [site.x + k, site.y + s - k]];
    c.strokeStyle = '#c9a15a';
    c.lineWidth = Math.max(1, 1.4 * z);
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % 4];
      for (const h of [3, 8]) {
        c.beginPath();
        c.moveTo(...this.P(ax, ay, h));
        c.lineTo(...this.P(bx, by, h));
        c.stroke();
      }
      for (let t = 0; t <= 1; t += 0.25) {
        c.beginPath();
        c.moveTo(...this.P(ax + (bx - ax) * t, ay + (by - ay) * t, 0));
        c.lineTo(...this.P(ax + (bx - ax) * t, ay + (by - ay) * t, 10));
        c.stroke();
      }
    }
    c.lineWidth = 1;
  }

  /** Dashed line where the player's land ends. */
  landBorders() {
    const w = this.w;
    const c = this.ctx;
    c.save();
    c.strokeStyle = 'rgba(255,255,255,0.7)';
    c.lineWidth = 2;
    c.setLineDash([8 * this.cam.z, 6 * this.cam.z]);
    c.beginPath();
    const edge = (x0, y0, x1, y1) => {
      c.moveTo(...this.P(x0, y0));
      c.lineTo(...this.P(x1, y1));
    };
    // owned land next to land (or a hidden main road) that is not ours yet
    const out = (x, y) => !w.owns(x, y) && !isWater(x, y) && !w.roadAt(x, y) && x >= 0 && y >= 0 && x < N && y < N;
    for (let k = 0; k < N * N; k++) {
      const x = tx(k);
      const y = ty(k);
      if (!w.owns(x, y) && !(MAIN[k] && w.roadLevels[k])) continue;
      if (out(x, y - 1)) edge(x, y, x + 1, y);
      if (out(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (out(x, y + 1)) edge(x, y + 1, x + 1, y + 1);
      if (out(x - 1, y)) edge(x, y, x, y + 1);
    }
    c.stroke();
    c.restore();
  }

  /** A rounded label on a post, floating over the map. */
  label(sx, sy, text, bg, border, fg, z, post = true) {
    const c = this.ctx;
    const tw = c.measureText(text).width + 18 * z;
    const th = 26 * z;
    if (post) {
      c.fillStyle = 'rgba(60,40,20,0.8)';
      c.fillRect(sx - 1.5 * z, sy, 3 * z, 30 * z);
    }
    c.fillStyle = bg;
    c.strokeStyle = border;
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect ? c.roundRect(sx - tw / 2, sy - th / 2, tw, th, 8 * z) : c.rect(sx - tw / 2, sy - th / 2, tw, th);
    c.fill();
    c.stroke();
    c.fillStyle = fg;
    c.fillText(text, sx, sy + 1);
  }

  /** Names over the neighbourhoods not yet bought (with a price on the ones for sale), and bridges for sale. */
  forSaleSigns() {
    const w = this.w;
    const c = this.ctx;
    const small = this.W < 700;
    const z = Math.max(small ? 0.55 : 0.7, this.cam.z);
    c.font = `800 ${Math.round(13 * z)}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const onScreen = (sx, sy) => sx > -200 && sx < this.W + 200 && sy > -50 && sy < this.H + 50;
    HOODS.forEach((h, i) => {
      if (w.hoods[i]) return;
      const err = w.canBuyHood(i);
      const forSale = !err || err === 'Yeterli para yok';
      const [sx, sy] = this.P(h.center[0], h.center[1], 30);
      if (!onScreen(sx, sy)) return;
      if (forSale) {
        const price = h.cost.toLocaleString('tr-TR');
        const text = small ? `${h.icon} ${h.name} · 🪙${price}` : `${h.icon} ${h.name} · 🪙 ${price}`;
        this.label(sx, sy, text, err ? 'rgba(255,255,255,0.82)' : '#fff8e1', err ? '#b08a5a' : '#2e9e4f', err ? '#7a5a3a' : '#1f6f3a', z);
      } else if (this.cam.z > 0.45) {
        c.font = `700 ${Math.round(11 * z)}px system-ui, sans-serif`;
        this.label(sx, sy + 20 * z, `🔒 ${h.name}`, 'rgba(30,30,40,0.55)', 'rgba(255,255,255,0.25)', 'rgba(255,255,255,0.85)', z * 0.85, false);
        c.font = `800 ${Math.round(13 * z)}px system-ui, sans-serif`;
      }
    });
    BRIDGES.forEach((br, i) => {
      if (w.bridges[i]) return;
      const err = w.canBuyBridge(i);
      if (err && err !== 'Yeterli para yok') return;
      const [sx, sy] = this.P(br.mid[0], br.mid[1], 34);
      if (!onScreen(sx, sy)) return;
      const price = br.cost.toLocaleString('tr-TR');
      this.label(sx, sy, small ? `🌉 🪙${price}` : `🌉 ${br.name} · 🪙 ${price}`, err ? 'rgba(255,255,255,0.82)' : '#e3f2fd', '#2b7bb9', '#1d4e78', z);
    });
    c.lineWidth = 1;
  }

  /** Signs over the famous places in the player's land that are still locked. */
  siteSigns() {
    const w = this.w;
    const c = this.ctx;
    const small = this.W < 700;
    const z = Math.max(small ? 0.5 : 0.65, this.cam.z * 0.9);
    c.font = `800 ${Math.round(12 * z)}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    SITES.forEach((site, i) => {
      if (!w.hoods[site.hoodIndex] || w.siteAt(site.x, site.y) !== i) return;
      const d = BUILD[site.type];
      const name = d.name || d.levels[0].name;
      const [sx, sy] = this.P(site.x + site.size / 2, site.y + site.size / 2, 26 + 6 * site.size);
      if (sx < -200 || sx > this.W + 200 || sy < -50 || sy > this.H + 50) return;
      const price = w.costOf(site.type).toLocaleString('tr-TR');
      const ok = w.money >= w.costOf(site.type);
      const bob = Math.sin(this.t * 2 + i) * 2 * z;
      this.label(sx, sy + bob, small || this.cam.z < 0.7 ? `🔒${d.icon} 🪙${price}` : `🔒 ${d.icon} ${name} · 🪙 ${price}`, ok ? '#fff3cd' : 'rgba(255,255,255,0.8)', ok ? '#d4a017' : '#b0a080', '#5a4300', z, false);
    });
    c.lineWidth = 1;
  }

  /**
   * Land value colour on a tile: always a faint hint where it differs from the
   * default, strong while the map overlay is on or a build tool is in hand.
   */
  landTint(x, y) {
    const w = this.w;
    const k = tk(x, y);
    if (!w.landValue || !w.owns(x, y) || w.roadLevels[k] || isWater(x, y) || w.isPark(x, y)) return;
    const v = w.landValue[k];
    const color = v >= LAND.green ? '70,200,90' : v >= LAND.yellow ? '240,200,40' : '230,60,50';
    const a = this.landMode ? 0.38 : Math.min(0.3, Math.max(0, Math.abs(v - LAND.base) - 0.12) * 1.2);
    if (a > 0.02) this.poly(this.diamond(x, y), `rgba(${color},${a})`);
  }

  /** Water: turquoise in the shallows, deep blue further out, with moving glints. */
  sea(x, y, n) {
    const depth = Math.min(1, (DEPTH[tk(x, y)] - 1) / 5);
    const deep = mix('#3f86b0', '#35617c', Math.min(1, this.w.level / 4));
    const col = mix(n < 0.5 ? '#5bb3cf' : '#55adca', deep, depth);
    this.poly(this.diamond(x, y), col, col);
    if (n > 0.85) {
      const c = this.ctx;
      const z = this.cam.z;
      const [sx, sy] = this.P(x + 0.5 + Math.sin(this.t * 0.6 + n * 9) * 0.2, y + 0.5);
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.lineWidth = Math.max(1, z);
      c.beginPath();
      c.moveTo(sx - 6 * z, sy);
      c.quadraticCurveTo(sx - 3 * z, sy - 2.5 * z, sx, sy);
      c.quadraticCurveTo(sx + 3 * z, sy - 2.5 * z, sx + 6 * z, sy);
      c.stroke();
      c.lineWidth = 1;
    }
  }

  darkness() {
    const h = this.w.hour;
    if (h >= 7.5 && h < 18.5) return 0;
    if (h >= 18.5 && h < 21) return ((h - 18.5) / 2.5) * 0.58;
    if (h >= 5 && h < 7.5) return (1 - (h - 5) / 2.5) * 0.58;
    return 0.58;
  }

  ground(x, y, green) {
    const w = this.w;
    const k = tk(x, y);
    const n = hash(x, y);
    const road = w.roadLevels[k];
    if (!road && isWater(x, y)) return this.sea(x, y, n);
    const terr = TERRAIN[k];
    const hood = HOOD_AT[k];
    if (!road && hood >= 0 && HOODS[hood].park) {
      // Central Park: lawns, paths and the lake
      if (LAKE(x, y)) return this.sea(x, y, n);
      const owned = w.hoods[hood];
      this.poly(this.diamond(x, y), owned ? (n < 0.5 ? '#6fb35a' : '#66aa52') : n < 0.5 ? '#7cb35a' : '#72a952');
      if (owned && (x === 27 || y === 13)) this.poly(this.diamond(x, y, 0.36), '#e3d3ae');
      return;
    }
    if (!road && SHORE[k] === 1 && terr !== T_JERSEY && !MAIN[k]) {
      // the waterfront: sand in 1625, stone quays once the port grows
      this.poly(this.diamond(x, y), w.level >= 1 ? (n < 0.5 ? '#a9a49a' : '#a29d93') : n < 0.5 ? '#e8d6a6' : '#e2cf9c');
      return;
    }
    if (!road && terr === T_JERSEY) {
      this.poly(this.diamond(x, y), n < 0.5 ? '#86a874' : '#7f9f6e');
      return;
    }
    if (!road) {
      // Meadows of 1625; owned land gets paved as the city grows:
      // cobblestones in the industrial age, concrete sidewalks after.
      const grass = n < 0.33 ? '#7cb35a' : n < 0.66 ? '#72a952' : '#86bd62';
      const lvl = w.level;
      let near = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.roadAt(x + dx, y + dy)) near = 1;
      const urban = w.owns(x, y) ? Math.min(1, Math.max(0, (lvl - 0.5) / 2) * (0.5 + near)) : 0;
      const pave = lvl >= 3 ? (n < 0.5 ? '#c9ccd0' : '#c1c4c9') : n < 0.5 ? '#b9a78c' : '#b09e83';
      this.poly(this.diamond(x, y), mix(grass, pave, urban));
      const c = this.ctx;
      const z = this.cam.z;
      if (urban > 0.6) {
        // paving joints
        c.strokeStyle = 'rgba(0,0,0,0.08)';
        c.beginPath();
        c.moveTo(...this.P(x + 0.5, y));
        c.lineTo(...this.P(x + 0.5, y + 1));
        c.moveTo(...this.P(x, y + 0.5));
        c.lineTo(...this.P(x + 1, y + 0.5));
        c.stroke();
      } else if (n > 0.7) {
        // grass tufts / wild flowers
        const [px, py] = this.P(x + 0.3 + n * 0.4, y + 0.6);
        c.fillStyle = n > 0.93 ? '#f4e46a' : 'rgba(40,90,30,0.35)';
        c.fillRect(px, py, 2 * z, 2 * z);
        c.fillRect(px + 4 * z, py - 1 * z, 2 * z, 2 * z);
      }
      return;
    }
    const R = ROADS[road];
    this.poly(this.diamond(x, y), road === 1 ? mix('#a77b4f', '#9a6f45', n) : R.color);
    const c = this.ctx;
    const cx = x + 0.5;
    const cy = y + 0.5;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => w.roadAt(x + dx, y + dy) || (MAIN[k] && (x + dx < 0 || x + dx >= N || y + dy < 0 || y + dy >= N || (MAIN[tk(x + dx, y + dy)] && !w.roadLevels[tk(x + dx, y + dy)]))));
    const z = this.cam.z;
    if (road === 1) {
      // wheel ruts
      c.strokeStyle = 'rgba(90,60,35,0.45)';
      c.lineWidth = 1.2 * z;
      for (const [dx, dy] of dirs) {
        for (const o of [-0.17, 0.17]) {
          const [a1, b1] = this.P(cx - dy * o, cy + dx * o);
          const [a2, b2] = this.P(cx + dx * 0.5 - dy * o, cy + dy * 0.5 + dx * o);
          c.beginPath();
          c.moveTo(a1, b1);
          c.lineTo(a2, b2);
          c.stroke();
        }
      }
    } else {
      // centre line
      c.strokeStyle = road === 2 ? '#e9c13b' : '#f5f5f5';
      c.lineWidth = 1.4 * z;
      c.setLineDash(road === 2 ? [5 * z, 5 * z] : [8 * z, 4 * z]);
      for (const [dx, dy] of dirs) {
        const [a1, b1] = this.P(cx, cy);
        const [a2, b2] = this.P(cx + dx * 0.5, cy + dy * 0.5);
        c.beginPath();
        c.moveTo(a1, b1);
        c.lineTo(a2, b2);
        c.stroke();
      }
      c.setLineDash([]);
      if (road === 3) {
        c.lineWidth = 1;
        this.poly(this.diamond(x, y, 0.04), null, 'rgba(255,255,255,0.25)');
      }
    }
    if (dirs.length >= 3 && road >= 2) {
      // zebra crossing hint at junctions
      c.fillStyle = 'rgba(255,255,255,0.18)';
      const d = this.diamond(x, y, 0.3);
      this.poly(d, 'rgba(255,255,255,0.12)');
    }
  }

  lamp(x, y, level) {
    const z = this.cam.z;
    const [sx, sy] = this.P(x + 0.08, y + 0.08);
    const h = 26 * z;
    const c = this.ctx;
    c.strokeStyle = level === 3 ? '#cfd6de' : '#7d838c';
    c.lineWidth = 1.5 * z;
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(sx, sy - h);
    c.lineTo(sx + 5 * z, sy - h - 2 * z);
    c.stroke();
    c.fillStyle = '#fff6c8';
    c.fillRect(sx + 3 * z, sy - h - 2 * z, 4 * z, 2 * z);
    if (this.w.power.supply > 0) this.glow(sx + 5 * z, sy - h, 34 * z, level === 3 ? 'rgba(255,250,220,0.9)' : 'rgba(255,220,150,0.8)');
  }

  scenery(x, y, s) {
    const z = this.cam.z;
    const c = this.ctx;
    const n = hash(x, y);
    const [sx, sy] = this.P(x + 0.35 + n * 0.3, y + 0.55);
    if (s === 1) {
      // oak
      c.fillStyle = '#6d4c33';
      c.fillRect(sx - 1.5 * z, sy - 10 * z, 3 * z, 10 * z);
      const r = (7 + n * 4) * z;
      c.fillStyle = '#3f7d35';
      c.beginPath();
      c.arc(sx, sy - 10 * z - r * 0.6, r, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#58a04a';
      c.beginPath();
      c.arc(sx - r * 0.3, sy - 10 * z - r * 0.9, r * 0.55, 0, Math.PI * 2);
      c.fill();
    } else if (s === 2) {
      c.fillStyle = '#9a9488';
      c.beginPath();
      c.ellipse(sx, sy - 3 * z, 7 * z, 4.5 * z, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#b8b2a6';
      c.beginPath();
      c.ellipse(sx - 2 * z, sy - 5 * z, 4 * z, 2.5 * z, 0, 0, Math.PI * 2);
      c.fill();
    } else {
      // pine
      c.fillStyle = '#5d4037';
      c.fillRect(sx - 1.2 * z, sy - 6 * z, 2.4 * z, 6 * z);
      const h = (20 + n * 8) * z;
      for (let i = 0; i < 3; i++) {
        const top = sy - 6 * z - h * (0.45 + i * 0.27);
        const wd = (8 - i * 2) * z;
        c.fillStyle = i % 2 ? '#2f6b3a' : '#2a5f33';
        c.beginPath();
        c.moveTo(sx, top - h * 0.25);
        c.lineTo(sx + wd, top + h * 0.2);
        c.lineTo(sx - wd, top + h * 0.2);
        c.fill();
      }
    }
  }

  // ------------------------------------------------------------ buildings
  building(b, alpha = 1) {
    const c = this.ctx;
    c.globalAlpha = alpha;
    const d = BUILD[b.type];
    if ((d.cat === 'shop' || d.cat === 'home') && b.roof) {
      const bx = d.cat === 'shop' ? this.shop(b, d) : this.home(b, d);
      this.roofUnit(b, bx);
    } else if (d.cat === 'shop' || b.type === 'ruin') this.shop(b, d);
    else if (b.type === 'generator') this.generator(b);
    else if (b.type === 'solar') this.solar(b);
    else if (b.type === 'wind') this.wind(b);
    else if (b.type === 'plant') this.plant(b);
    else if (b.type === 'tree') this.tree(b.x, b.y);
    else if (b.type === 'fountain') this.fountain(b);
    else if (b.type === 'park') this.park(b);
    else if (b.type === 'statue') this.statue(b);
    else if (d.cat === 'landmark' && this[b.type]) this[b.type](b);
    else if (b.type === 'tower') this.tower(b);
    else if (d.cat === 'home') this.home(b, d);
    c.globalAlpha = 1;
  }

  ghost(hv) {
    this.building({ type: hv.type, x: hv.x, y: hv.y, level: 1, parked: [], ghost: true }, 0.55);
  }

  /** A diesel generator (with smoke) or solar panels on top of a building. */
  roofUnit(b, bx) {
    const z = this.cam.z;
    const s = bx.s;
    if (b.roof === 'roofSolar') {
      const c = this.ctx;
      const n = 2 * s;
      const step = (s - 2 * bx.k) / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const x = b.x + bx.k + i * step + step * 0.08;
          const y = b.y + bx.k + j * step + step * 0.08;
          const q = step * 0.84;
          const pts = [this.P(x, y, bx.h + 5), this.P(x + q, y, bx.h + 5), this.P(x + q, y + q, bx.h + 1), this.P(x, y + q, bx.h + 1)];
          this.poly(pts, '#1f4e8c', 'rgba(160,200,255,0.8)');
        }
      }
      c.lineWidth = 1;
    } else {
      const cx = b.x + s / 2 - 0.5;
      const cy = b.y + s / 2 - 0.5;
      const unit = this.box(cx, cy, 0.3, 7, '#7f8c8d', '#95a5a6', { base: bx.h });
      this.poly(unit.face('L', 0.15, 0.55, 0.25, 0.75), '#c0392b');
      const t = unit.top();
      this.ctx.fillStyle = '#4d5656';
      this.ctx.fillRect(t[1][0] - 6 * z, t[1][1] - 8 * z, 2.5 * z, 9 * z);
      if (!b.ghost && Math.random() < 0.05) this.puff(cx + 0.65, cy + 0.35, bx.h + 18, '#666');
    }
  }

  /** A power line along a tile edge: poles at both ends, a sagging wire between. */
  line(e) {
    const c = this.ctx;
    const z = this.cam.z;
    const live = this.w.lines.isLive(e);
    const ends = PowerGrid.ends(e);
    const H = 18;
    for (const [x, y] of ends) {
      const [bx, by] = this.P(x, y);
      c.fillStyle = '#6d4c33';
      c.fillRect(bx - 1.2 * z, by - H * z, 2.4 * z, H * z);
      c.fillRect(bx - 4 * z, by - H * z, 8 * z, 1.6 * z);
    }
    const [ax, ay] = this.P(ends[0][0], ends[0][1], H);
    const [bx, by] = this.P(ends[1][0], ends[1][1], H);
    c.strokeStyle = live ? '#222' : 'rgba(60,50,40,0.45)';
    c.lineWidth = Math.max(1, 1.3 * z);
    c.setLineDash(live ? [] : [4 * z, 3 * z]);
    c.beginPath();
    c.moveTo(ax, ay);
    c.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + 5 * z, bx, by);
    c.stroke();
    c.setLineDash([]);
    if (live && this.darkness() > 0 && (e.a + e.b) % 3 === 0) this.glow(ax, ay, 8 * z, 'rgba(255,230,120,0.6)');
    c.lineWidth = 1;
  }

  /** 🚫 over shops and homes with no road to the main road: nobody can get there. */
  noRoadMarkers() {
    const c = this.ctx;
    const z = this.cam.z;
    c.font = `${Math.round(16 * Math.max(0.8, z))}px system-ui, "Segoe UI Emoji", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const b of this.w.buildings.values()) {
      if (!b.needsRoad || b.reachable) continue;
      const [sx, sy] = this.P(b.x + b.size / 2, b.y + b.size / 2, 40 + 8 * b.size);
      c.fillText('🚫', sx, sy + Math.sin(this.t * 3) * 2 * z);
    }
  }

  shop(b, d) {
    const c = this.ctx;
    const z = this.cam.z;
    const ruin = b.type === 'ruin';
    const lvl = ruin ? 0 : b.level;
    const heights = { hotel: [40, 56, 84], cinema: [30, 36, 46], arcade: [26, 32, 40] };
    const h = ruin ? 20 : (heights[b.type] || [22, 28, 36])[lvl - 1];
    const wall = ruin ? '#8b7d6b' : d.colors[lvl - 1];
    const roof = ruin ? '#6e6252' : lvl === 1 ? '#7a6048' : lvl === 2 ? shade(wall, 0.75) : '#3d4650';
    const open = !ruin && !b.ghost && this.w.isOpen(b);
    const lit = open && this.darkness() > 0 && b.powered;
    const k = 0.13;
    const bx = this.box(b.x, b.y, k, h, wall, roof);
    // which visible face looks at the road
    const doorSide = b.entry != null && tx(b.entry) > b.x ? 'R' : 'L';
    const otherSide = doorSide === 'L' ? 'R' : 'L';

    if (ruin || lvl === 1) {
      // dusty, rusty, boarded up
      for (const side of ['L', 'R']) {
        for (const u of [0.12, 0.58]) {
          this.poly(bx.face(side, u, u + 0.28, 0.35, 0.72), ruin ? '#1d1a17' : lit ? '#ffd27a' : '#2b2622');
          if (ruin || (side === otherSide && u > 0.5)) {
            const q = bx.face(side, u - 0.02, u + 0.3, 0.45, 0.55);
            this.poly(q, '#9c7a52');
          }
        }
        // rust streaks
        c.fillStyle = 'rgba(140,70,30,0.35)';
        const r = bx.face(side, 0.45, 0.5, 0.05, 0.9);
        this.poly(r, 'rgba(140,70,30,0.3)');
      }
      if (ruin) {
        // hole in the roof
        const t = bx.top();
        const cx = (t[0][0] + t[2][0]) / 2;
        const cy = (t[0][1] + t[2][1]) / 2;
        c.fillStyle = '#2a241e';
        c.beginPath();
        c.ellipse(cx + 4 * z, cy, 9 * z, 4 * z, 0.3, 0, Math.PI * 2);
        c.fill();
      } else {
        this.door(bx, doorSide, '#5a3d25');
        this.signBoard(bx, doorSide, '#d9c49a', '#3b2a1a', this.w.lv(b).name, 0.82, 0.98);
      }
    } else if (lvl === 2) {
      for (const side of ['L', 'R']) {
        for (const u of side === doorSide ? [0.08, 0.62] : [0.1, 0.4, 0.7]) {
          this.poly(bx.face(side, u, u + (side === doorSide ? 0.28 : 0.2), 0.3, 0.68), lit ? '#ffe08a' : '#9cc9e8', 'rgba(255,255,255,0.6)');
        }
      }
      this.door(bx, doorSide, '#6b4226');
      this.awning(bx, doorSide, d.colors[1], '#fff', 0.7);
      this.signBoard(bx, doorSide, d.sign, '#222', this.w.lv(b).name, 0.82, 0.98);
    } else {
      // flagship store: glass front, striped awning, rooftop logo
      for (const side of ['L', 'R']) {
        const q = bx.face(side, 0.05, 0.95, 0.08, 0.72);
        const gr = c.createLinearGradient(q[0][0], q[3][1], q[1][0], q[0][1]);
        gr.addColorStop(0, lit ? '#fff0b0' : '#bfe6ff');
        gr.addColorStop(1, lit ? '#ffcf6b' : '#6fb6e6');
        this.poly(q, gr, 'rgba(255,255,255,0.8)');
        for (const u of [0.35, 0.65]) this.poly(bx.face(side, u - 0.008, u + 0.008, 0.08, 0.72), 'rgba(40,50,60,0.6)');
      }
      this.door(bx, doorSide, '#22303a');
      this.awning(bx, doorSide, d.colors[2], '#fff', 0.76, true);
      this.signBoard(bx, doorSide, d.colors[2], '#fff', this.w.lv(b).name, 0.8, 0.98);
      // rooftop logo disc
      const t = bx.top();
      const cx = (t[0][0] + t[2][0]) / 2;
      const cy = (t[0][1] + t[2][1]) / 2;
      c.fillStyle = d.colors[2];
      c.beginPath();
      c.ellipse(cx, cy - 10 * z, 9 * z, 9 * z, 0, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 1.5 * z;
      c.stroke();
      c.font = `${Math.round(10 * z)}px system-ui, "Segoe UI Emoji", sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(d.icon, cx, cy - 10 * z);
      if (lit) this.glow(cx, cy - 10 * z, 30 * z, 'rgba(120,255,200,0.7)');
    }
    if (lit) {
      const q = bx.face(doorSide, 0.5, 0.5, 0.3, 0.3)[0];
      this.glow(q[0], q[1], (lvl === 3 ? 55 : 40) * z, 'rgba(255,200,110,0.85)');
    }
    // customers inside
    if (!b.ghost && b.parked && b.parked.length) {
      const t = bx.top();
      const cx = (t[0][0] + t[2][0]) / 2;
      const cy = t[0][1] - 8 * z;
      c.font = `700 ${Math.round(10 * z)}px system-ui`;
      c.textAlign = 'center';
      c.fillStyle = 'rgba(0,0,0,0.55)';
      const txt = `👤${b.parked.length}`;
      const tw = c.measureText(txt).width + 8 * z;
      c.beginPath();
      c.roundRect(cx - tw / 2, cy - 7 * z, tw, 14 * z, 7 * z);
      c.fill();
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(txt, cx, cy);
    }
    // closed at night without power: a little moon
    if (!ruin && !b.ghost && !open && b.entry != null && !this.w.daylight) {
      const t = bx.top();
      c.font = `${Math.round(12 * z)}px system-ui`;
      c.textAlign = 'center';
      c.fillText('💤', (t[0][0] + t[2][0]) / 2, t[0][1] - 8 * z);
    }
    return bx;
  }

  door(bx, side, color) {
    this.poly(bx.face(side, 0.42, 0.58, 0, 0.5), color);
  }

  awning(bx, side, color, stripe, v, striped = false) {
    const c = this.ctx;
    const q = bx.face(side, 0.02, 0.98, v - 0.12, v);
    // tilt it outwards a little
    const dz = 4 * this.cam.z;
    const out = [q[0], q[1], [q[2][0], q[2][1] - dz * 0], [q[3][0], q[3][1]]];
    out[0] = [q[0][0] + (side === 'L' ? -dz : dz), q[0][1] + dz];
    out[1] = [q[1][0] + (side === 'L' ? -dz : dz), q[1][1] + dz];
    this.poly(out, color);
    if (striped) {
      for (let i = 0; i < 6; i += 2) {
        const s = bx.face(side, 0.02 + i * 0.16, 0.02 + (i + 1) * 0.16, v - 0.1, v);
        this.poly(s, stripe);
      }
    }
    c.lineWidth = 1;
  }

  signBoard(bx, side, bg, fg, text, v0, v1) {
    const c = this.ctx;
    const z = this.cam.z;
    const q = bx.face(side, 0.08, 0.92, v0, v1);
    this.poly(q, bg, 'rgba(0,0,0,0.25)');
    if (z < 0.85) return;
    const cx = (q[0][0] + q[2][0]) / 2;
    const cy = (q[0][1] + q[2][1]) / 2;
    c.save();
    c.translate(cx, cy);
    c.transform(1, side === 'L' ? 0.5 : -0.5, 0, 1, 0, 0);
    c.fillStyle = fg;
    c.font = `700 ${Math.max(6, Math.round(5.5 * z))}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text.length > 16 ? text.slice(0, 15) + '…' : text, 0, 0.5);
    c.restore();
  }

  generator(b) {
    const z = this.cam.z;
    const bx = this.box(b.x, b.y, 0.25, 14, '#7f8c8d', '#95a5a6');
    this.poly(bx.face('L', 0.1, 0.5, 0.3, 0.7), '#c0392b');
    const t = bx.top();
    const [px, py] = [t[1][0] - 8 * z, t[1][1] + 2 * z];
    this.ctx.fillStyle = '#4d5656';
    this.ctx.fillRect(px, py - 14 * z, 3 * z, 14 * z);
    if (Math.random() < 0.08) this.puff(b.x + 0.62, b.y + 0.3, 30, '#555');
  }

  solar(b) {
    const c = this.ctx;
    for (const [ox, oy] of [[0.08, 0.08], [0.52, 0.08], [0.08, 0.52], [0.52, 0.52]]) {
      const x = b.x + ox;
      const y = b.y + oy;
      const pts = [this.P(x, y, 10), this.P(x + 0.4, y, 10), this.P(x + 0.4, y + 0.4, 3), this.P(x, y + 0.4, 3)];
      this.poly(pts, '#1f4e8c', '#9cc3f0');
      c.strokeStyle = 'rgba(160,200,255,0.5)';
      c.beginPath();
      const m1 = this.P(x + 0.2, y, 10);
      const m2 = this.P(x + 0.2, y + 0.4, 3);
      c.moveTo(m1[0], m1[1]);
      c.lineTo(m2[0], m2[1]);
      c.stroke();
    }
  }

  wind(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const [sx, sy] = this.P(b.x + 0.5, b.y + 0.5);
    const h = 80 * z;
    c.fillStyle = '#ecf0f1';
    c.beginPath();
    c.moveTo(sx - 3 * z, sy);
    c.lineTo(sx + 3 * z, sy);
    c.lineTo(sx + 1.2 * z, sy - h);
    c.lineTo(sx - 1.2 * z, sy - h);
    c.fill();
    const a0 = this.t * 2.2 + b.id;
    c.strokeStyle = '#fdfefe';
    c.lineWidth = 3 * z;
    c.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = a0 + (i * Math.PI * 2) / 3;
      c.beginPath();
      c.moveTo(sx, sy - h);
      c.lineTo(sx + Math.cos(a) * 30 * z, sy - h + Math.sin(a) * 30 * z);
      c.stroke();
    }
    c.lineCap = 'butt';
    c.fillStyle = '#bdc3c7';
    c.beginPath();
    c.arc(sx, sy - h, 3 * z, 0, Math.PI * 2);
    c.fill();
    if (this.darkness() > 0) this.glow(sx, sy - h - 2 * z, 10 * z, 'rgba(255,40,40,0.9)');
  }

  plant(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const s = sizeOf(b);
    const lvl = b.level || 1;
    this.box(b.x, b.y, 0.08, 18 + 6 * lvl, '#95a5a6', '#7f8c8d', { size: s });
    for (let i = 0; i < lvl; i++) this.chimney(b.x + 0.45 + i * 0.5, b.y + 0.45, 18 + 6 * lvl);
  }

  chimney(x, y, base) {
    const c = this.ctx;
    const z = this.cam.z;
    const [sx, sy] = this.P(x, y, base);
    c.fillStyle = '#bdc3c7';
    c.beginPath();
    c.moveTo(sx - 12 * z, sy);
    c.quadraticCurveTo(sx - 6 * z, sy - 20 * z, sx - 9 * z, sy - 34 * z);
    c.lineTo(sx + 9 * z, sy - 34 * z);
    c.quadraticCurveTo(sx + 6 * z, sy - 20 * z, sx + 12 * z, sy);
    c.fill();
    if (Math.random() < 0.08) this.puff(x - 0.15, y - 0.15, base + 40, '#eee');
  }

  tree(x, y) {
    const c = this.ctx;
    const z = this.cam.z;
    const n = hash(x, y);
    const [sx, sy] = this.P(x + 0.5, y + 0.5);
    c.fillStyle = 'rgba(0,0,0,0.15)';
    c.beginPath();
    c.ellipse(sx, sy, 10 * z, 5 * z, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#7a5230';
    c.fillRect(sx - 2 * z, sy - 14 * z, 4 * z, 14 * z);
    c.fillStyle = mix('#3f8f3a', '#5daa48', n);
    c.beginPath();
    c.arc(sx, sy - 22 * z, 11 * z, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.15)';
    c.beginPath();
    c.arc(sx - 3 * z, sy - 25 * z, 5 * z, 0, Math.PI * 2);
    c.fill();
  }

  fountain(b) {
    const c = this.ctx;
    const z = this.cam.z;
    this.poly(this.diamond(b.x, b.y, 0.05), '#c9c3b8');
    const [sx, sy] = this.P(b.x + 0.5, b.y + 0.5);
    c.fillStyle = '#a7a29a';
    c.beginPath();
    c.ellipse(sx, sy - 3 * z, 20 * z, 10 * z, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#5dade2';
    c.beginPath();
    c.ellipse(sx, sy - 5 * z, 16 * z, 8 * z, 0, 0, Math.PI * 2);
    c.fill();
    const jet = 14 + Math.sin(this.t * 6) * 2;
    c.strokeStyle = 'rgba(220,240,255,0.9)';
    c.lineWidth = 2 * z;
    c.beginPath();
    c.moveTo(sx, sy - 5 * z);
    c.lineTo(sx, sy - (5 + jet) * z);
    c.stroke();
    if (this.w.power.supply > 0) this.glow(sx, sy - 8 * z, 26 * z, 'rgba(120,200,255,0.7)');
  }

  park(b) {
    const c = this.ctx;
    const z = this.cam.z;
    this.poly(this.diamond(b.x, b.y, 0.02), '#6fbf4f');
    for (let i = 0; i < 9; i++) {
      const n = hash(b.x * 7 + i, b.y * 3 + i);
      const [sx, sy] = this.P(b.x + 0.15 + n * 0.7, b.y + 0.15 + hash(i, b.x) * 0.7);
      c.fillStyle = ['#ff6b81', '#feca57', '#ff9ff3', '#fff'][i % 4];
      c.beginPath();
      c.arc(sx, sy - 1.5 * z, 2 * z, 0, Math.PI * 2);
      c.fill();
    }
    this.tree(b.x - 0.25, b.y - 0.25);
    const [bx, by] = this.P(b.x + 0.62, b.y + 0.62);
    c.fillStyle = '#8e5b34';
    c.fillRect(bx - 8 * z, by - 6 * z, 16 * z, 3 * z);
  }

  /** Lady Liberty: star fort, granite pedestal, the green copper figure and her torch. */
  statue(b) {
    const c = this.ctx;
    const z = this.cam.z;
    // the star-shaped fort
    const pts = [];
    for (let i = 0; i < 22; i++) {
      const a = (i * Math.PI) / 11;
      const r = i % 2 ? 0.32 : 0.5;
      pts.push(this.P(b.x + 0.5 + Math.cos(a) * r, b.y + 0.5 + Math.sin(a) * r, 4));
    }
    this.poly(pts, '#b8ab95', '#8d8270');
    this.box(b.x, b.y, 0.3, 26, '#bfb6a8', '#d6cfc3', { base: 4 });
    const [sx, sy] = this.P(b.x + 0.5, b.y + 0.5, 30);
    c.fillStyle = '#5fa58f';
    c.beginPath();
    c.moveTo(sx - 8 * z, sy);
    c.lineTo(sx + 8 * z, sy);
    c.lineTo(sx + 4 * z, sy - 40 * z);
    c.lineTo(sx - 4 * z, sy - 40 * z);
    c.fill();
    c.beginPath();
    c.arc(sx, sy - 44 * z, 5 * z, 0, Math.PI * 2);
    c.fill();
    // crown spikes
    for (let i = -2; i <= 2; i++) c.fillRect(sx + i * 2.5 * z - 0.6 * z, sy - 53 * z, 1.2 * z, 5 * z);
    // raised arm and torch
    c.fillRect(sx + 4 * z, sy - 62 * z, 3 * z, 24 * z);
    // the tablet
    c.fillRect(sx - 9 * z, sy - 30 * z, 4 * z, 8 * z);
    c.fillStyle = '#f6c945';
    c.beginPath();
    c.arc(sx + 5.5 * z, sy - 65 * z, 3.5 * z, 0, Math.PI * 2);
    c.fill();
    if (this.lit(b) || this.darkness() > 0) this.glow(sx + 5.5 * z, sy - 65 * z, 30 * z, 'rgba(255,210,90,0.9)');
  }

  // ------------------------------------------------------------ landmarks
  /** Paved square under a landmark. */
  plaza(b, s, color = '#d7d2c8') {
    this.poly(this.area(b.x + 0.04, b.y + 0.04, s - 0.08), color, 'rgba(0,0,0,0.12)');
  }
  lit(b) {
    return this.darkness() > 0 && (b.ghost || b.powerRatio > 0.3);
  }

  /** Bronze bull on a granite block. */
  bull(b) {
    const c = this.ctx;
    const z = this.cam.z;
    this.plaza(b, 1);
    this.box(b.x, b.y, 0.25, 5, '#7b7f86', '#9aa0a8');
    const [sx, sy] = this.P(b.x + 0.5, b.y + 0.5, 5);
    c.fillStyle = '#7a5a2e';
    c.beginPath();
    c.ellipse(sx, sy - 9 * z, 11 * z, 6 * z, -0.15, 0, Math.PI * 2);
    c.fill();
    // legs
    c.fillRect(sx - 8 * z, sy - 5 * z, 2.5 * z, 6 * z);
    c.fillRect(sx + 5 * z, sy - 5 * z, 2.5 * z, 6 * z);
    // head lowered, ready to charge
    c.fillStyle = '#6b4c24';
    c.beginPath();
    c.ellipse(sx - 12 * z, sy - 8 * z, 4.5 * z, 4 * z, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#e8dcc0';
    c.lineWidth = 1.5 * z;
    c.beginPath();
    c.moveTo(sx - 14 * z, sy - 11 * z);
    c.quadraticCurveTo(sx - 20 * z, sy - 14 * z, sx - 18 * z, sy - 19 * z);
    c.moveTo(sx - 10 * z, sy - 11 * z);
    c.quadraticCurveTo(sx - 8 * z, sy - 17 * z, sx - 11 * z, sy - 20 * z);
    c.stroke();
    // shiny highlight
    c.fillStyle = 'rgba(255,230,170,0.35)';
    c.beginPath();
    c.ellipse(sx + 2 * z, sy - 12 * z, 5 * z, 2 * z, -0.15, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 1;
  }

  /** White marble triumphal arch. */
  arch(b) {
    const z = this.cam.z;
    this.plaza(b, 1);
    const bx = this.box(b.x, b.y, 0.12, 40, '#efeae0', '#f7f3ea');
    // the opening, on both visible faces
    for (const side of ['L', 'R']) {
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI - (i * Math.PI) / 10;
        pts.push(bx.face(side, 0.5 + Math.cos(a) * 0.24, 0, 0.55 + Math.sin(a) * 0.18, 0)[0]);
      }
      pts.push(bx.face(side, 0.74, 0, 0, 0)[0], bx.face(side, 0.26, 0, 0, 0)[0]);
      this.poly(pts, side === 'L' ? '#4b4f57' : '#5b6068');
      this.poly(bx.face(side, 0.04, 0.96, 0.86, 0.9), 'rgba(0,0,0,0.12)');
    }
    if (this.darkness() > 0) {
      const q = bx.face('L', 0.5, 0, 0.5, 0)[0];
      this.glow(q[0], q[1], 40 * z, 'rgba(255,240,210,0.6)');
    }
  }

  /** The park: a lake, paths, a little bridge and lots of trees. */
  centralpark(b) {
    const c = this.ctx;
    const s = 3;
    this.poly(this.area(b.x + 0.04, b.y + 0.04, s - 0.08), '#6fb35a', '#4f8f3e');
    // paths
    c.strokeStyle = '#e3d3ae';
    c.lineWidth = Math.max(1.5, 3 * this.cam.z);
    c.beginPath();
    c.moveTo(...this.P(b.x + 0.1, b.y + 1.5));
    c.bezierCurveTo(...this.P(b.x + 1, b.y + 0.6), ...this.P(b.x + 2, b.y + 2.4), ...this.P(b.x + 2.9, b.y + 1.5));
    c.moveTo(...this.P(b.x + 1.5, b.y + 0.1));
    c.bezierCurveTo(...this.P(b.x + 0.7, b.y + 1.2), ...this.P(b.x + 2.2, b.y + 1.8), ...this.P(b.x + 1.5, b.y + 2.9));
    c.stroke();
    // the lake
    const [lx, ly] = this.P(b.x + 2.05, b.y + 0.95);
    const z = this.cam.z;
    c.fillStyle = '#5aa5d6';
    c.beginPath();
    c.ellipse(lx, ly, 30 * z, 13 * z, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.beginPath();
    c.ellipse(lx - 8 * z, ly - 3 * z, 9 * z, 2.5 * z, 0, 0, Math.PI * 2);
    c.fill();
    // rowing boat
    const bob = Math.sin(this.t * 1.5) * 4 * z;
    c.fillStyle = '#8d5a3a';
    c.beginPath();
    c.ellipse(lx + 6 * z + bob, ly + 2 * z, 5 * z, 2 * z, 0, 0, Math.PI * 2);
    c.fill();
    // trees (fixed spots, drawn back to front)
    const spots = [[0.35, 0.4], [0.9, 0.3], [0.3, 1.0], [0.55, 2.3], [1.1, 2.6], [2.6, 2.1], [2.2, 2.7], [1.0, 1.6], [2.7, 0.35], [0.4, 2.7], [1.7, 1.25]];
    spots.sort((p, q) => p[0] + p[1] - q[0] - q[1]);
    for (const [ox, oy] of spots) {
      const [sx, sy] = this.P(b.x + ox, b.y + oy);
      const r = (6 + hash(b.id + ox * 10, oy * 10) * 4) * z;
      c.fillStyle = '#5d4037';
      c.fillRect(sx - 1.2 * z, sy - 8 * z, 2.4 * z, 8 * z);
      c.fillStyle = hash(ox * 7, oy * 3) > 0.5 ? '#3f8a3a' : '#2f7a34';
      c.beginPath();
      c.arc(sx, sy - 8 * z - r * 0.7, r, 0, Math.PI * 2);
      c.fill();
    }
    c.lineWidth = 1;
  }

  /** The grand station: stone hall, three tall arched windows and a clock. */
  grandcentral(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const bx = this.box(b.x, b.y, 0.06, 34, '#e0d3b8', '#b7a98d', { size: 2 });
    const lit = this.lit(b);
    for (const side of ['L', 'R']) {
      for (let i = 0; i < 3; i++) {
        const u0 = 0.14 + i * 0.27;
        const pts = [bx.face(side, u0, 0, 0.12, 0)[0], bx.face(side, u0 + 0.17, 0, 0.12, 0)[0]];
        for (let k = 0; k <= 6; k++) {
          const a = (k * Math.PI) / 6;
          pts.push(bx.face(side, u0 + 0.085 + Math.cos(a) * 0.085, 0, 0.62 + Math.sin(a) * 0.12, 0)[0]);
        }
        this.poly(pts, lit ? '#ffe7a3' : side === 'L' ? '#5f7486' : '#6f8496');
      }
      this.poly(bx.face(side, 0, 1, 0.9, 0.96), '#a8987a');
    }
    // the clock and the statue group on top of the facade
    const [cx, cy] = bx.face('L', 0.5, 0, 1, 0)[0];
    c.fillStyle = '#c9a74a';
    c.beginPath();
    c.arc(cx, cy - 6 * z, 7 * z, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff8e1';
    c.beginPath();
    c.arc(cx, cy - 6 * z, 5 * z, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#333';
    c.lineWidth = Math.max(1, z);
    const hr = (this.w.hour / 12) * Math.PI * 2;
    c.beginPath();
    c.moveTo(cx, cy - 6 * z);
    c.lineTo(cx + Math.sin(hr) * 3 * z, cy - 6 * z - Math.cos(hr) * 3 * z);
    c.stroke();
    c.lineWidth = 1;
    if (lit) this.glow(cx, cy - 20 * z, 70 * z, 'rgba(255,225,150,0.5)');
  }

  /** The wedge-shaped tower on its triangular block. */
  flatiron(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const h = 80;
    const A = [b.x + 0.08, b.y + 0.08]; // back
    const B = [b.x + 0.92, b.y + 0.08];
    const C = [b.x + 0.92, b.y + 0.92]; // the sharp front corner
    const p = (q, hh) => this.P(q[0], q[1], hh);
    const lit = this.lit(b);
    const wall = '#d9c7a3';
    // visible faces: A→C (the long diagonal, facing the viewer's left) and C→B (right)
    this.poly([p(A, 0), p(C, 0), p(C, h), p(A, h)], shade(wall, 0.82));
    this.poly([p(C, 0), p(B, 0), p(B, h), p(C, h)], shade(wall, 1));
    this.poly([p(A, h), p(B, h), p(C, h)], '#a89574');
    // window rows
    for (let r = 0; r < 18; r++) {
      const v = 6 + r * 4.1;
      for (const [P0, P1, n] of [[A, C, 7], [C, B, 4]]) {
        for (let i = 0; i < n; i++) {
          const u0 = (i + 0.25) / n;
          const u1 = (i + 0.7) / n;
          const at = (u, hh) => this.P(P0[0] + (P1[0] - P0[0]) * u, P0[1] + (P1[1] - P0[1]) * u, hh);
          const on = lit && hash(b.id * 13 + r, i + n) > 0.45;
          this.poly([at(u0, v), at(u1, v), at(u1, v + 2.2), at(u0, v + 2.2)], on ? '#ffe9a0' : 'rgba(70,80,95,0.55)');
        }
      }
    }
    // cornice
    this.poly([p(A, h - 3), p(C, h - 3), p(C, h), p(A, h)], 'rgba(0,0,0,0.12)');
    if (lit) {
      const [sx, sy] = p(C, h * 0.5);
      this.glow(sx, sy, 50 * z, 'rgba(255,230,160,0.4)');
    }
    c.lineWidth = 1;
  }

  /** The skating rink and the giant Christmas tree in front of a slim tower. */
  rockefeller(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const lit = this.lit(b);
    this.plaza(b, 2, '#cfc8bb');
    // slim Art Deco tower behind
    const t = this.box(b.x + 0.1, b.y + 0.1, 0, 110, '#cdbfa6', '#9e927d', { size: 0.6 });
    for (const side of ['L', 'R']) {
      for (let r = 0; r < 16; r++) this.poly(t.face(side, 0.15, 0.85, 0.05 + r * 0.058, 0.08 + r * 0.058), lit && hash(r, side === 'L' ? 1 : 2) > 0.4 ? '#ffe9a0' : 'rgba(70,80,95,0.45)');
    }
    // the sunken rink
    const rink = [this.P(b.x + 0.85, b.y + 0.95), this.P(b.x + 1.85, b.y + 0.95), this.P(b.x + 1.85, b.y + 1.85), this.P(b.x + 0.85, b.y + 1.85)];
    this.poly(rink, '#dff3ff', '#8fb8cc');
    // skaters
    for (let i = 0; i < 4; i++) {
      const a = this.t * 0.6 + i * 1.6;
      const [sx, sy] = this.P(b.x + 1.35 + Math.cos(a) * 0.32, b.y + 1.4 + Math.sin(a) * 0.32);
      c.fillStyle = ['#e53935', '#1e88e5', '#43a047', '#8e24aa'][i];
      c.fillRect(sx - 1.2 * z, sy - 6 * z, 2.4 * z, 6 * z);
    }
    // flags around the rink
    for (let i = 0; i < 5; i++) {
      const [fx, fy] = this.P(b.x + 0.85 + i * 0.25, b.y + 0.9);
      c.fillStyle = '#9e9e9e';
      c.fillRect(fx, fy - 16 * z, 1 * z, 16 * z);
      c.fillStyle = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00'][i];
      c.fillRect(fx + z, fy - 16 * z, 5 * z, 3.5 * z);
    }
    // the tree
    const [tx0, ty0] = this.P(b.x + 1.35, b.y + 0.55);
    c.fillStyle = '#5d4037';
    c.fillRect(tx0 - 2 * z, ty0 - 8 * z, 4 * z, 8 * z);
    const H = 62 * z;
    for (let i = 0; i < 4; i++) {
      const top = ty0 - 8 * z - H * (0.3 + i * 0.22);
      const wd = (20 - i * 4.5) * z;
      c.fillStyle = i % 2 ? '#1f6b3a' : '#17582f';
      c.beginPath();
      c.moveTo(tx0, top - H * 0.24);
      c.lineTo(tx0 + wd, top + H * 0.16);
      c.lineTo(tx0 - wd, top + H * 0.16);
      c.fill();
    }
    // lights twinkle
    for (let i = 0; i < 26; i++) {
      const f = hash(i, 3);
      const yy = ty0 - 8 * z - H * (0.1 + f * 0.85);
      const span = (1 - f) * 18 * z;
      const xx = tx0 + (hash(i, 4) - 0.5) * 2 * span;
      const on = Math.sin(this.t * 3 + i) > -0.3;
      c.fillStyle = on ? ['#ffeb3b', '#ff5252', '#40c4ff', '#ffffff'][i % 4] : 'rgba(255,255,255,0.3)';
      c.fillRect(xx - z, yy - z, 2 * z, 2 * z);
    }
    // star
    const sy0 = ty0 - 8 * z - H * 1.0;
    c.fillStyle = '#ffd54f';
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = (k % 2 ? 2.5 : 6) * z;
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      c.lineTo(tx0 + Math.cos(a) * r, sy0 + Math.sin(a) * r);
    }
    c.fill();
    if (this.darkness() > 0) {
      this.glow(tx0, sy0, 20 * z, 'rgba(255,220,90,0.9)');
      if (lit) this.glow(tx0, ty0 - H * 0.5, 60 * z, 'rgba(255,200,120,0.5)');
    }
  }

  /** Neon billboards on two corner towers, red steps, the New Year ball. */
  timessq(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const lit = this.lit(b);
    this.plaza(b, 2, '#6b6f78');
    // red steps in the middle
    this.box(b.x + 0.75, b.y + 0.75, 0, 4, '#c62828', '#e53935', { size: 0.5 });
    const neon = ['#ff1744', '#00e5ff', '#ffea00', '#d500f9', '#76ff03', '#ff9100'];
    const towers = [[b.x + 0.05, b.y + 0.05, 0.75, 95], [b.x + 1.2, b.y + 0.05, 0.75, 70], [b.x + 0.05, b.y + 1.2, 0.75, 60]];
    for (const [x, y, sz, h] of towers) {
      const t = this.box(x, y, 0, h, '#3a3f4a', '#2b2f37', { size: sz });
      for (const side of ['L', 'R']) {
        for (let r = 0; r < 4; r++) {
          const k = Math.floor(this.t * 0.7 + r + x * 3 + (side === 'L' ? 0 : 2)) % neon.length;
          const col = lit || this.darkness() === 0 ? neon[k] : 'rgba(80,80,90,0.8)';
          this.poly(t.face(side, 0.08, 0.92, 0.12 + r * 0.17, 0.25 + r * 0.17), col);
        }
      }
      if (lit) {
        const q = t.face('L', 0.5, 0, 0.4, 0)[0];
        this.glow(q[0], q[1], 60 * z, 'rgba(255,80,200,0.45)');
      }
    }
    // the ball on the tallest tower
    const [bx0, by0] = this.P(b.x + 0.42, b.y + 0.42, 95);
    c.strokeStyle = '#bbb';
    c.lineWidth = 1.5 * z;
    c.beginPath();
    c.moveTo(bx0, by0);
    c.lineTo(bx0, by0 - 18 * z);
    c.stroke();
    c.fillStyle = '#e3f2fd';
    c.beginPath();
    c.arc(bx0, by0 - 20 * z, 4.5 * z, 0, Math.PI * 2);
    c.fill();
    if (this.darkness() > 0) this.glow(bx0, by0 - 20 * z, 16 * z, 'rgba(200,230,255,0.9)');
    c.lineWidth = 1;
  }

  /** Housing: height grows with floors; windows light up at night where people live. */
  /** The king of Art Deco: setbacks, a slim crown and the mast; coloured lights at night. */
  empire(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const lit = this.lit(b);
    this.plaza(b, 2, '#c8c3ba');
    const stone = '#d9d1c1';
    const steps = [[0.12, 70], [0.42, 60], [0.62, 36], [0.78, 22]];
    let base = 0;
    let top = null;
    for (const [k, h] of steps) {
      top = this.box(b.x + k, b.y + k, 0, h, stone, shade(stone, 1.08), { size: 2 - 2 * k, base });
      for (const side of ['L', 'R']) {
        const n = Math.max(2, Math.round((2 - 2 * k) * 4));
        for (let i = 0; i < n; i++) {
          const u = (i + 0.3) / n;
          this.poly(top.face(side, u, u + 0.4 / n, 0.04, 0.96), lit && hash(b.id + i, base) > 0.35 ? '#ffe7a3' : 'rgba(70,85,105,0.55)');
        }
      }
      base += h;
    }
    const [mx, my] = this.P(b.x + 1, b.y + 1, base);
    c.fillStyle = '#cfd8dc';
    c.fillRect(mx - 1.5 * z, my - 34 * z, 3 * z, 34 * z);
    if (lit) {
      const hue = Math.floor(this.t / 4) % 3;
      const col = ['rgba(255,80,80,0.85)', 'rgba(255,255,255,0.85)', 'rgba(80,140,255,0.85)'][hue];
      this.glow(mx, my - 10 * z, 60 * z, col);
      this.glow(mx, my - 34 * z, 10 * z, 'rgba(255,60,60,1)');
    }
  }

  /** The music hall: a long low block with the red neon sign wrapped round the corner. */
  radiocity(b) {
    const c = this.ctx;
    const z = this.cam.z;
    const lit = this.lit(b);
    const bx = this.box(b.x, b.y, 0.06, 40, '#c9b79c', '#a7977e', { size: 2 });
    for (const side of ['L', 'R']) {
      for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) this.poly(bx.face(side, 0.08 + i * 0.15, 0.17 + i * 0.15, 0.45 + r * 0.12, 0.52 + r * 0.12), lit ? '#ffe39a' : 'rgba(70,80,95,0.55)');
      // marquee band
      this.poly(bx.face(side, 0.02, 0.98, 0.2, 0.32), lit ? '#ff3b3b' : '#9b2c2c');
    }
    const [sx, sy] = bx.face('R', 0, 0, 1, 1)[0];
    // the tall vertical sign at the corner
    c.fillStyle = lit ? '#ff4040' : '#a33';
    c.fillRect(sx - 3 * z, sy - 30 * z, 6 * z, 42 * z);
    c.fillStyle = '#fff3c4';
    c.font = `800 ${Math.max(5, Math.round(5 * z))}px system-ui`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    'RADIO'.split('').forEach((ch, i) => c.fillText(ch, sx, sy - 25 * z + i * 7 * z));
    if (lit) this.glow(sx, sy - 10 * z, 50 * z, 'rgba(255,60,60,0.7)');
  }

  /** A classical museum: steps, a row of columns and a pediment. */
  temple(b, wall, banner) {
    const c = this.ctx;
    const z = this.cam.z;
    const lit = this.lit(b);
    this.plaza(b, 2, '#ddd6c8');
    const bx = this.box(b.x + 0.2, b.y + 0.2, 0, 30, wall, shade(wall, 1.05), { size: 1.8 });
    for (const side of ['L', 'R']) {
      for (let i = 0; i < 7; i++) {
        const u = 0.06 + i * 0.135;
        this.poly(bx.face(side, u, u + 0.05, 0.05, 0.8), shade(wall, 1.12));
        this.poly(bx.face(side, u + 0.05, u + 0.135, 0.12, 0.7), lit ? 'rgba(255,225,150,0.75)' : 'rgba(80,70,60,0.35)');
      }
      this.poly(bx.face(side, 0, 1, 0.8, 0.9), shade(wall, 0.9));
    }
    // pediment on the street side
    const f = bx.face('L', 0, 1, 1, 1);
    const peak = this.P(b.x + 1.1, b.y + 2, 42);
    this.poly([f[0], f[1], peak], shade(wall, 0.95), 'rgba(0,0,0,0.15)');
    // banners
    const q = bx.face('R', 0.3, 0.3, 0.75, 0.75)[0];
    c.fillStyle = banner;
    c.fillRect(q[0] - 2 * z, q[1], 4 * z, 12 * z);
    if (lit) this.glow(q[0], q[1], 50 * z, 'rgba(255,225,150,0.45)');
  }
  museum(b) {
    this.temple(b, '#c4a484', '#2e7d32');
  }
  met(b) {
    this.temple(b, '#e6dfd1', '#c62828');
  }

  /** The steel globe of the old World's Fair, in a ring of fountains. */
  globe(b) {
    const c = this.ctx;
    const z = this.cam.z;
    this.poly(this.area(b.x + 0.05, b.y + 0.05, 0.9), '#5aa5d6', '#d7d2c8');
    const [sx, sy] = this.P(b.x + 0.5, b.y + 0.5, 0);
    c.fillStyle = '#7f8c8d';
    c.fillRect(sx - 2 * z, sy - 10 * z, 4 * z, 10 * z);
    const r = 17 * z;
    const cy = sy - 10 * z - r;
    c.strokeStyle = '#b0bec5';
    c.lineWidth = Math.max(1, 1.3 * z);
    c.beginPath();
    c.arc(sx, cy, r, 0, Math.PI * 2);
    c.stroke();
    for (let i = 1; i < 4; i++) {
      c.beginPath();
      c.ellipse(sx, cy, r * Math.abs(Math.cos((i * Math.PI) / 4 + this.t * 0.2)), r, 0, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.ellipse(sx, cy, r, r * (i / 4), 0, 0, Math.PI * 2);
      c.stroke();
    }
    // continents
    c.fillStyle = 'rgba(160,175,185,0.85)';
    c.beginPath();
    c.ellipse(sx - 5 * z, cy - 4 * z, 6 * z, 8 * z, 0.4, 0, Math.PI * 2);
    c.ellipse(sx + 7 * z, cy + 3 * z, 4 * z, 6 * z, -0.3, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 1;
    if (this.lit(b)) this.glow(sx, cy, 40 * z, 'rgba(180,220,255,0.5)');
  }

  home(b, d) {
    const z = this.cam.z;
    const s = sizeOf(b);
    const h = Math.round(8 + 7 * d.floors ** 0.8);
    const k = d.floors === 1 ? 0.18 : 0.12;
    const bx = this.box(b.x, b.y, k, h, d.colors[0], d.colors[1], { size: s });
    const lit = this.darkness() > 0 && (b.ghost || b.powerRatio > 0.3);
    const full = b.ghost ? 0 : b.residents / d.cap;
    // One row of windows per floor, up to 25 rows (taller buildings group floors).
    const rows = Math.min(d.floors, 25);
    const cols = d.floors === 1 ? 2 : 3 * s;
    for (const side of ['L', 'R']) {
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const u0 = 0.12 + (col * 0.8) / cols;
          const v0 = d.floors === 1 ? 0.3 : 0.06 + (r * 0.9) / rows;
          const vh = d.floors === 1 ? 0.35 : (0.9 / rows) * 0.55;
          const on = lit && hash(b.id * 31 + r, col + (side === 'L' ? 0 : 9)) < full;
          this.poly(bx.face(side, u0, u0 + 0.5 / cols, v0, v0 + vh), on ? '#ffe9a0' : d.style === 'glass' ? 'rgba(190,225,245,0.6)' : 'rgba(60,80,100,0.55)');
        }
      }
    }
    if (d.floors === 1 && !b.roof) {
      // a pitched roof for the small house
      const t = bx.top();
      const peak = this.P(b.x + s / 2, b.y + s / 2, h + 12);
      this.poly([t[0], t[1], peak], shade(d.colors[1], 0.85));
      this.poly([t[1], t[2], peak], shade(d.colors[1], 1.1));
      this.poly([t[2], t[3], peak], shade(d.colors[1], 0.95));
    }
    if (lit && full > 0.3 && d.floors >= 10) {
      const q = bx.face('L', 0.5, 0.5, 0.5, 0.5)[0];
      this.glow(q[0], q[1], (30 + d.floors) * z, 'rgba(255,230,160,0.35)');
    }
    this.nycDetails(b, d, bx);
    return bx;
  }

  /** What makes it New York: stoops, fire escapes, rooftop water tanks, Art Deco crowns. */
  nycDetails(b, d, bx) {
    const c = this.ctx;
    const z = this.cam.z;
    const s = bx.s;
    const st = d.style;
    if (st === 'brownstone' || st === 'brick') {
      // cornice
      this.poly(bx.face('L', 0, 1, 0.95, 1.02), shade(d.colors[1], 0.9));
      this.poly(bx.face('R', 0, 1, 0.95, 1.02), shade(d.colors[1], 1.05));
    }
    if (st === 'brownstone') {
      // the stoop: a few steps up to the front door
      const door = bx.face('L', 0.4, 0.6, 0, 0.12);
      this.poly(door, '#3e2723');
      const [p0, p1] = [door[0], door[1]];
      this.poly([p0, p1, [p1[0] - 4 * z, p1[1] + 5 * z], [p0[0] - 4 * z, p0[1] + 5 * z]], '#a1887f');
    }
    if (st === 'brick') {
      // zig-zag fire escape on the right face
      c.strokeStyle = '#212121';
      c.lineWidth = Math.max(1, 1.1 * z);
      const rows = 6;
      c.beginPath();
      for (let r = 0; r < rows; r++) {
        const v = 0.1 + (r * 0.8) / rows;
        const [a, b2] = bx.face('R', 0.55, 0.9, v, v);
        c.moveTo(...a);
        c.lineTo(...b2);
        const [e] = bx.face('R', r % 2 ? 0.58 : 0.87, 0, v + 0.8 / rows, 0);
        c.moveTo(...(r % 2 ? a : b2));
        c.lineTo(...e);
      }
      c.stroke();
      c.lineWidth = 1;
    }
    if (st === 'brownstone' || st === 'brick') this.waterTank(b.x + 0.32 * s, b.y + 0.32 * s, bx.h);
    if (st === 'deco') {
      // stepped crown and a spire
      const t1 = this.box(b.x + s * 0.18, b.y + s * 0.18, 0, 14, d.colors[0], shade(d.colors[0], 1.1), { size: s * 0.64, base: bx.h });
      const t2 = this.box(b.x + s * 0.32, b.y + s * 0.32, 0, 12, shade(d.colors[0], 1.05), '#c9b37e', { size: s * 0.36, base: t1.h });
      const [sx, sy] = this.P(b.x + s / 2, b.y + s / 2, t2.h);
      c.fillStyle = '#d7ccc8';
      c.beginPath();
      c.moveTo(sx - 4 * z, sy);
      c.lineTo(sx, sy - 30 * z);
      c.lineTo(sx + 4 * z, sy);
      c.fill();
      if (this.darkness() > 0) this.glow(sx, sy - 10 * z, 22 * z, 'rgba(255,240,190,0.7)');
    }
    if (st === 'glass') {
      // a sheen across the glass and an antenna
      this.poly(bx.face('R', 0.05, 0.25, 0, 1), 'rgba(255,255,255,0.12)');
      this.poly(bx.face('L', 0.6, 0.75, 0, 1), 'rgba(255,255,255,0.08)');
      const [sx, sy] = this.P(b.x + s / 2, b.y + s / 2, bx.h);
      c.strokeStyle = '#cfd8dc';
      c.lineWidth = 2 * z;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(sx, sy - 28 * z);
      c.stroke();
      c.lineWidth = 1;
      if (this.darkness() > 0) this.glow(sx, sy - 28 * z, 10 * z, 'rgba(255,60,60,0.9)');
    }
  }

  /** The wooden water tank on a New York roof. */
  waterTank(x, y, base) {
    const c = this.ctx;
    const z = this.cam.z;
    const [sx, sy] = this.P(x, y, base);
    const r = 5 * z;
    c.strokeStyle = '#3e2723';
    c.lineWidth = Math.max(1, z);
    c.beginPath();
    c.moveTo(sx - r * 0.7, sy);
    c.lineTo(sx - r * 0.7, sy - 5 * z);
    c.moveTo(sx + r * 0.7, sy);
    c.lineTo(sx + r * 0.7, sy - 5 * z);
    c.stroke();
    c.fillStyle = '#8d6e63';
    c.fillRect(sx - r, sy - 15 * z, 2 * r, 10 * z);
    c.beginPath();
    c.ellipse(sx, sy - 5 * z, r, r * 0.45, 0, 0, Math.PI);
    c.fill();
    c.fillStyle = '#5d4037';
    c.beginPath();
    c.moveTo(sx - r * 1.1, sy - 15 * z);
    c.lineTo(sx, sy - 21 * z);
    c.lineTo(sx + r * 1.1, sy - 15 * z);
    c.fill();
    c.lineWidth = 1;
  }

  tower(b) {
    const z = this.cam.z;
    const h = 170;
    const bx = this.box(b.x, b.y, 0.1, h, '#cfc6b4', '#8d8270');
    const lit = this.darkness() > 0 && b.powered;
    for (const side of ['L', 'R']) {
      for (let r = 0; r < 14; r++) {
        for (let col = 0; col < 3; col++) {
          const on = lit ? hash(b.id * 31 + r, col + (side === 'L' ? 0 : 9)) > 0.35 : false;
          this.poly(bx.face(side, 0.1 + col * 0.28, 0.3 + col * 0.28, 0.04 + r * 0.068, 0.09 + r * 0.068), on ? '#ffe9a0' : 'rgba(60,70,90,0.6)');
        }
      }
    }
    if (lit) {
      const q = bx.face('L', 0.5, 0.5, 0.5, 0.5)[0];
      this.glow(q[0], q[1], 90 * z, 'rgba(255,230,160,0.45)');
    }
    this.nycDetails(b, { style: 'deco', colors: ['#cfc6b4', '#6d6152'] }, bx);
  }

  // ------------------------------------------------------------------ cars
  car(c) {
    const ctx = this.ctx;
    const z = this.cam.z;
    const dx = c.dirX;
    const dy = c.dirY;
    const L = 0.15;
    const W = 0.08;
    const px = -dy;
    const py = dx;
    const corner = (a, b2, h) => this.P(c.wx + dx * a + px * b2, c.wy + dy * a + py * b2, h);
    // What travels the roads depends on the era: horse carts, then early motor cars, then yellow cabs.
    if (!c.look) {
      const lvl = this.w.level;
      const r = hash(c.id, 7);
      c.look = lvl <= 1 ? 'cart' : lvl === 2 ? 'vintage' : r < 0.35 ? 'taxi' : 'modern';
      if (c.look === 'vintage') c.paint = ['#1d1d1d', '#3b2f2f', '#2f3b33', '#5a1f1f', '#26324a'][Math.floor(r * 5)];
      if (c.look === 'taxi') c.paint = '#f6c90e';
    }
    if (c.look === 'cart') return this.cart(c, corner);
    const color = c.paint || c.color;
    // shadow
    this.poly([corner(L, W, 0), corner(L, -W, 0), corner(-L, -W, 0), corner(-L, W, 0)], 'rgba(0,0,0,0.25)');
    // body sides
    const H = c.look === 'vintage' ? 4 : 5;
    const sides = [
      [corner(L, W, 1), corner(L, -W, 1), corner(L, -W, H), corner(L, W, H)],
      [corner(-L, W, 1), corner(-L, -W, 1), corner(-L, -W, H), corner(-L, W, H)],
      [corner(L, W, 1), corner(-L, W, 1), corner(-L, W, H), corner(L, W, H)],
      [corner(L, -W, 1), corner(-L, -W, 1), corner(-L, -W, H), corner(L, -W, H)],
    ];
    for (const s of sides) this.poly(s, shade(color, 0.7));
    this.poly([corner(L, W, H), corner(L, -W, H), corner(-L, -W, H), corner(-L, W, H)], color);
    // cabin (a tall box on the old cars)
    const cab = c.look === 'vintage' ? 6 : 3;
    this.poly([corner(L * 0.1, W * 0.8, H + cab), corner(L * 0.1, -W * 0.8, H + cab), corner(-L * 0.7, -W * 0.8, H + cab), corner(-L * 0.7, W * 0.8, H + cab)], c.look === 'vintage' ? '#111' : shade(color, 1.2));
    this.poly([corner(L * 0.1, W * 0.8, H), corner(L * 0.1, -W * 0.8, H), corner(L * 0.1, -W * 0.8, H + cab), corner(L * 0.1, W * 0.8, H + cab)], 'rgba(150,210,255,0.9)');
    if (c.look === 'taxi') {
      // roof sign and checker stripe
      this.poly([corner(-L * 0.2, W * 0.3, H + cab), corner(-L * 0.2, -W * 0.3, H + cab), corner(-L * 0.2, -W * 0.3, H + cab + 2), corner(-L * 0.2, W * 0.3, H + cab + 2)], '#fff8d0');
      this.poly([corner(L * 0.8, W, 2.5), corner(-L * 0.8, W, 2.5), corner(-L * 0.8, W, 3.5), corner(L * 0.8, W, 3.5)], '#222');
    }
    if (this.darkness() > 0.1) {
      const [hx, hy] = corner(L + 0.12, 0, 2);
      this.glow(hx, hy, 18 * z, 'rgba(255,245,200,0.8)');
    }
    if (c.v < 0.15 && c.frus > 0.5) {
      const [hx, hy] = corner(0, 0, 14);
      ctx.font = `${Math.round(9 * z)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText('😤', hx, hy);
    }
    // dust on dirt roads
    if (c.v > 0.4 && this.w.roadLevels[tk(Math.floor(c.wx), Math.floor(c.wy))] === 1 && Math.random() < 0.25) {
      this.particles.push({ kind: 'dust', x: c.wx - dx * 0.18, y: c.wy - dy * 0.18, h: 2, vx: (Math.random() - 0.5) * 0.1, vy: (Math.random() - 0.5) * 0.1, vh: 6, life: 1.1, max: 1.1, size: 3 + Math.random() * 3 });
    }
  }

  /** A horse pulling a little wooden cart (the 1600s-1700s). */
  cart(c, corner) {
    const z = this.cam.z;
    const L = 0.1;
    const W = 0.07;
    this.poly([corner(L + 0.12, W, 0), corner(L + 0.12, -W, 0), corner(-L, -W, 0), corner(-L, W, 0)], 'rgba(0,0,0,0.22)');
    // cart
    const wood = '#8d6e4f';
    this.poly([corner(-L, W, 2), corner(L, W, 2), corner(L, W, 6), corner(-L, W, 6)], shade(wood, 0.75));
    this.poly([corner(-L, -W, 2), corner(L, -W, 2), corner(L, -W, 6), corner(-L, -W, 6)], shade(wood, 0.75));
    this.poly([corner(-L, W, 6), corner(L, W, 6), corner(L, -W, 6), corner(-L, -W, 6)], c.visited ? '#c8b28a' : wood);
    // canvas cover in the traveller's colour
    this.poly([corner(-L * 0.9, W, 6), corner(L * 0.4, W, 6), corner(L * 0.4, 0, 11), corner(-L * 0.9, 0, 11)], shade(c.color, 1.1));
    this.poly([corner(-L * 0.9, -W, 6), corner(L * 0.4, -W, 6), corner(L * 0.4, 0, 11), corner(-L * 0.9, 0, 11)], shade(c.color, 0.8));
    // wheels
    for (const side of [W + 0.01, -W - 0.01]) {
      const [wx, wy] = corner(-L * 0.3, side, 2);
      this.ctx.fillStyle = '#3e2b1d';
      this.ctx.beginPath();
      this.ctx.ellipse(wx, wy, 2.6 * z, 3 * z, 0, 0, Math.PI * 2);
      this.ctx.fill();
    }
    // horse
    const hb = L + 0.04;
    const he = L + 0.16;
    const brown = '#7b4a2a';
    this.poly([corner(hb, 0.025, 5), corner(he, 0.025, 5), corner(he, 0.025, 9), corner(hb, 0.025, 9)], shade(brown, 0.8));
    this.poly([corner(hb, -0.025, 9), corner(he, -0.025, 9), corner(he, 0.025, 9), corner(hb, 0.025, 9)], brown);
    this.poly([corner(he - 0.02, 0.02, 9), corner(he + 0.03, 0.02, 9), corner(he + 0.03, 0.02, 13), corner(he - 0.02, 0.02, 13)], shade(brown, 0.9));
    const step = Math.sin(this.t * 14 + c.id) * 0.012;
    this.ctx.strokeStyle = '#4a2c18';
    this.ctx.lineWidth = 1.2 * z;
    this.ctx.beginPath();
    for (const a of [hb + 0.01 + step, he - 0.01 - step]) {
      this.ctx.moveTo(...corner(a, 0.02, 5));
      this.ctx.lineTo(...corner(a, 0.02, 0));
    }
    this.ctx.stroke();
    this.ctx.lineWidth = 1;
    if (this.darkness() > 0.1) {
      const [lx, ly] = corner(L, W, 9);
      this.glow(lx, ly, 10 * z, 'rgba(255,200,110,0.8)');
    }
    if (c.v < 0.15 && c.frus > 0.5) {
      const [hx, hy] = corner(0, 0, 16);
      this.ctx.font = `${Math.round(9 * z)}px system-ui`;
      this.ctx.textAlign = 'center';
      this.ctx.fillText('😤', hx, hy);
    }
  }

  // ------------------------------------------------------------- particles
  /** Pulsing pins over the places drivers complain about. */
  issueMarkers() {
    const c = this.ctx;
    const z = this.cam.z;
    const pulse = (Math.sin(this.t * 4) + 1) / 2;
    for (const issue of this.w.issues) {
      const at = whereIs(this.w, issue);
      if (!at) continue;
      c.lineWidth = 2 + pulse * 2;
      this.poly(this.diamond(at.x, at.y), `rgba(240,60,50,${0.12 + pulse * 0.18})`, '#f03c32');
      const [sx, sy] = this.P(at.x + 0.5, at.y + 0.5, 46 + pulse * 6);
      const r = 13 * Math.max(0.8, z);
      c.beginPath();
      c.moveTo(sx, sy + r + 8 * z);
      c.arc(sx, sy, r, Math.PI * 0.75, Math.PI * 0.25);
      c.closePath();
      c.fillStyle = '#e53935';
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.fill();
      c.stroke();
      c.font = `${Math.round(r * 1.1)}px system-ui, "Segoe UI Emoji", sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#fff';
      c.fillText(ISSUE_ICONS[issue.type] || '!', sx, sy + 1);
    }
    c.lineWidth = 1;
  }

  puff(x, y, h, color) {
    this.particles.push({ kind: 'smoke', x, y, h, vx: 0.02, vy: -0.02, vh: 14, life: 2.5, max: 2.5, size: 4, color });
  }

  coin(b, amount) {
    this.particles.push({ kind: 'text', x: b.x + 0.5, y: b.y + 0.5, h: 40, vx: 0, vy: 0, vh: 22, life: 1.4, max: 1.4, text: `+${amount}` });
  }

  emoji(x, y, e) {
    this.particles.push({ kind: 'text', x, y, h: 16, vx: 0, vy: 0, vh: 14, life: 1.6, max: 1.6, text: e, plain: true });
  }

  /** A seagull gliding over the island. */
  seagull() {
    const fromLeft = Math.random() < 0.5;
    const y = Math.random() * N;
    this.particles.push({ kind: 'gull', x: fromLeft ? -6 : N + 6, y, h: 70 + Math.random() * 40, vx: fromLeft ? 1.4 : -1.4, vy: (Math.random() - 0.5) * 0.4, vh: 0, life: 40, max: 40, size: 6 });
  }

  particle(p) {
    const c = this.ctx;
    const z = this.cam.z;
    const [sx, sy] = this.P(p.x, p.y, p.h);
    const a = Math.max(0, p.life / p.max);
    if (p.kind === 'dust') {
      c.fillStyle = `rgba(190,150,100,${0.45 * a})`;
      c.beginPath();
      c.arc(sx, sy, p.size * z * (1.6 - a * 0.6), 0, Math.PI * 2);
      c.fill();
    } else if (p.kind === 'smoke') {
      c.fillStyle = p.color === '#eee' ? `rgba(240,240,240,${0.5 * a})` : `rgba(70,70,70,${0.45 * a})`;
      c.beginPath();
      c.arc(sx, sy, p.size * z * (2.2 - a), 0, Math.PI * 2);
      c.fill();
    } else if (p.kind === 'gull') {
      const r = p.size * z;
      const flap = Math.sin(this.t * 6 + p.y * 3) * r * 0.5;
      c.strokeStyle = '#fafafa';
      c.lineWidth = 1.6 * z;
      c.beginPath();
      c.moveTo(sx - r, sy - flap);
      c.quadraticCurveTo(sx - r * 0.4, sy - r * 0.5, sx, sy);
      c.quadraticCurveTo(sx + r * 0.4, sy - r * 0.5, sx + r, sy - flap);
      c.stroke();
      c.lineWidth = 1;
    } else if (p.kind === 'text') {
      c.globalAlpha = a;
      c.font = `800 ${Math.round((p.plain ? 14 : 12) * Math.max(0.8, z))}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (!p.plain) {
        c.strokeStyle = 'rgba(0,0,0,0.5)';
        c.lineWidth = 3;
        c.strokeText(p.text, sx, sy);
        c.fillStyle = '#7CFC00';
      } else c.fillStyle = '#fff';
      c.fillText(p.text, sx, sy);
      c.globalAlpha = 1;
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.h += p.vh * dt;
      if (p.kind === 'gull' && (p.x < -8 || p.x > N + 8)) p.life = 0;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 400) this.particles.splice(0, this.particles.length - 400);
    if (Math.random() < dt * 0.06) this.seagull();
  }
}
