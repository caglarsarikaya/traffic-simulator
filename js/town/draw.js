// Ghost Town: isometric renderer. Everything is drawn with canvas paths, no images.
import { N, HY, ROADS, BUILD } from './data.js';
import { tk, tx, ty } from './roads.js';
import { whereIs, ISSUE_ICONS } from './issues.js';

export const TW = 64;
export const TH = 32;

const hash = (x, y) => {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h ^= h >>> 13;
  return ((h >>> 0) % 1000) / 1000;
};
const mix = (a, b, t) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
};
const shade = (hex, f) => {
  const p = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c((p >> 16) & 255)},${c((p >> 8) & 255)},${c(p & 255)})`;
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

  diamond(x, y, inset = 0) {
    const i = inset;
    return [this.P(x + i, y + i), this.P(x + 1 - i, y + i), this.P(x + 1 - i, y + 1 - i), this.P(x + i, y + 1 - i)];
  }

  // An iso box on tile (x,y). Returns the face helpers for decorations.
  box(x, y, k, h, wall, roof, opts = {}) {
    const A = [x + k, y + k];
    const B = [x + 1 - k, y + k];
    const C = [x + 1 - k, y + 1 - k];
    const D = [x + k, y + 1 - k];
    const p = (q, hh) => this.P(q[0], q[1], hh);
    this.poly([p(D, 0), p(C, 0), p(C, h), p(D, h)], shade(wall, 0.78));
    this.poly([p(C, 0), p(B, 0), p(B, h), p(C, h)], shade(wall, 0.98));
    this.poly([p(A, h), p(B, h), p(C, h), p(D, h)], roof || shade(wall, 1.15), opts.edge);
    // face(u0,u1,v0,v1) on the left (+y) or right (+x) visible face
    const face = (side, u0, u1, v0, v1) => {
      const [P0, P1] = side === 'L' ? [D, C] : [C, B];
      const at = (u, v) => this.P(P0[0] + (P1[0] - P0[0]) * u, P0[1] + (P1[1] - P0[1]) * u, v * h);
      return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    };
    return { face, top: (hh = h) => [p(A, hh), p(B, hh), p(C, hh), p(D, hh)], h };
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
    // sky / backdrop
    const g = c.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, mix('#e9c48f', '#9fd3f0', green));
    g.addColorStop(1, mix('#c9955c', '#6aa35a', green));
    c.fillStyle = g;
    c.fillRect(0, 0, this.W, this.H);

    // Ground and roads, back to front.
    for (let d = 0; d < 2 * N - 1; d++) {
      for (let x = Math.max(0, d - N + 1); x <= Math.min(N - 1, d); x++) {
        const y = d - x;
        const [sx, sy] = this.P(x + 0.5, y + 0.5);
        const m = 70 * this.cam.z;
        if (sx < -m || sx > this.W + m || sy < -m || sy > this.H + m * 2) continue;
        this.ground(x, y, green);
      }
    }

    // Objects sorted by depth.
    const objs = [];
    for (const b of w.buildings.values()) objs.push({ d: b.x + b.y + 1, f: () => this.building(b) });
    for (let k = 0; k < N * N; k++) {
      const s = w.scenery[k];
      if (s) objs.push({ d: tx(k) + ty(k) + 0.9, f: () => this.scenery(tx(k), ty(k), s) });
      if (w.roadLevels[k] >= 2 && (tx(k) + ty(k)) % 3 === 0) objs.push({ d: tx(k) + ty(k) + 0.2, f: () => this.lamp(tx(k), ty(k), w.roadLevels[k]) });
    }
    for (const car of w.cars) if (car.wx != null) objs.push({ d: car.wx + car.wy, f: () => this.car(car) });
    for (const p of this.particles) if (p.kind !== 'text') objs.push({ d: p.x + p.y + 0.5, f: () => this.particle(p) });
    if (this.hover && this.hover.type && BUILD[this.hover.type]) {
      const hv = this.hover;
      objs.push({ d: hv.x + hv.y + 1, f: () => this.ghost(hv) });
    }
    objs.sort((a, b) => a.d - b.d);
    for (const o of objs) o.f();

    // Hover / selection outlines
    if (this.hover) {
      c.lineWidth = 2;
      this.poly(this.diamond(this.hover.x, this.hover.y), this.hover.ok ? 'rgba(80,220,120,0.25)' : 'rgba(240,70,70,0.25)', this.hover.ok ? '#50dc78' : '#f04646');
    }
    if (this.selected) {
      c.lineWidth = 2.5;
      this.poly(this.diamond(this.selected.x, this.selected.y), null, '#7df9ff');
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

    this.issueMarkers();
    // Floating money texts on top of everything.
    for (const p of this.particles) if (p.kind === 'text') this.particle(p);
    this.updateParticles(dt);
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
    if (!road) {
      const sand = n < 0.33 ? '#e2c08a' : n < 0.66 ? '#d8b47a' : '#cfa66b';
      const grass = n < 0.5 ? '#8cc56a' : '#7fb35a';
      // Life spreads out from the main road as the town grows.
      const near = Math.max(0, 1 - Math.abs(y - HY) / (4 + green * 14));
      const t = Math.min(1, green * (0.55 + 0.6 * near));
      this.poly(this.diamond(x, y), mix(sand, grass, t));
      if (t < 0.5 && n > 0.82) {
        // pebbles / cracks in the dust
        const [px, py] = this.P(x + 0.3 + n * 0.4, y + 0.6);
        this.ctx.fillStyle = 'rgba(120,85,50,0.35)';
        this.ctx.fillRect(px, py, 3 * this.cam.z, 1.5 * this.cam.z);
      }
      return;
    }
    const R = ROADS[road];
    this.poly(this.diamond(x, y), road === 1 ? mix('#a77b4f', '#9a6f45', n) : R.color);
    const c = this.ctx;
    const cx = x + 0.5;
    const cy = y + 0.5;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => w.roadAt(x + dx, y + dy) || (y === HY && (x + dx < 0 || x + dx >= N)));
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
      // cactus
      c.fillStyle = '#4f8a3c';
      const h = (14 + n * 10) * z;
      const wd = 4 * z;
      c.fillRect(sx - wd / 2, sy - h, wd, h);
      c.fillRect(sx - wd * 2, sy - h * 0.7, wd, h * 0.35);
      c.fillRect(sx - wd * 2, sy - h * 0.45, wd * 2, wd * 0.8);
      c.fillRect(sx + wd, sy - h * 0.85, wd, h * 0.4);
      c.fillRect(sx + wd / 2, sy - h * 0.5, wd, wd * 0.8);
    } else if (s === 2) {
      c.fillStyle = '#9a8a78';
      c.beginPath();
      c.ellipse(sx, sy - 3 * z, 7 * z, 4.5 * z, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#b5a592';
      c.beginPath();
      c.ellipse(sx - 2 * z, sy - 5 * z, 4 * z, 2.5 * z, 0, 0, Math.PI * 2);
      c.fill();
    } else {
      // dead tree
      c.strokeStyle = '#6b4f36';
      c.lineWidth = 2 * z;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(sx, sy - 18 * z);
      c.moveTo(sx, sy - 12 * z);
      c.lineTo(sx - 6 * z, sy - 20 * z);
      c.moveTo(sx, sy - 15 * z);
      c.lineTo(sx + 7 * z, sy - 22 * z);
      c.stroke();
    }
  }

  // ------------------------------------------------------------ buildings
  building(b, alpha = 1) {
    const c = this.ctx;
    c.globalAlpha = alpha;
    const d = BUILD[b.type];
    if (d.cat === 'shop' || b.type === 'ruin') this.shop(b, d);
    else if (b.type === 'generator') this.generator(b);
    else if (b.type === 'solar') this.solar(b);
    else if (b.type === 'wind') this.wind(b);
    else if (b.type === 'plant') this.plant(b);
    else if (b.type === 'tree') this.tree(b.x, b.y);
    else if (b.type === 'fountain') this.fountain(b);
    else if (b.type === 'park') this.park(b);
    else if (b.type === 'statue') this.statue(b);
    else if (b.type === 'tower') this.tower(b);
    c.globalAlpha = 1;
  }

  ghost(hv) {
    this.building({ type: hv.type, x: hv.x, y: hv.y, level: 1, parked: [], ghost: true }, 0.55);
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
    this.box(b.x, b.y, 0.08, 22, '#95a5a6', '#7f8c8d');
    const [sx, sy] = this.P(b.x + 0.35, b.y + 0.35, 22);
    c.fillStyle = '#bdc3c7';
    c.beginPath();
    c.moveTo(sx - 12 * z, sy);
    c.quadraticCurveTo(sx - 6 * z, sy - 20 * z, sx - 9 * z, sy - 34 * z);
    c.lineTo(sx + 9 * z, sy - 34 * z);
    c.quadraticCurveTo(sx + 6 * z, sy - 20 * z, sx + 12 * z, sy);
    c.fill();
    if (Math.random() < 0.15) this.puff(b.x + 0.2, b.y + 0.2, 60, '#eee');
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

  statue(b) {
    const c = this.ctx;
    const z = this.cam.z;
    this.box(b.x, b.y, 0.28, 14, '#bfb6a8', '#d6cfc3');
    const [sx, sy] = this.P(b.x + 0.5, b.y + 0.5, 14);
    c.fillStyle = '#5fa58f';
    c.beginPath();
    c.moveTo(sx - 6 * z, sy);
    c.lineTo(sx + 6 * z, sy);
    c.lineTo(sx + 3 * z, sy - 30 * z);
    c.lineTo(sx - 3 * z, sy - 30 * z);
    c.fill();
    c.beginPath();
    c.arc(sx, sy - 33 * z, 4 * z, 0, Math.PI * 2);
    c.fill();
    c.fillRect(sx + 3 * z, sy - 46 * z, 2.5 * z, 18 * z);
    c.fillStyle = '#f6c945';
    c.beginPath();
    c.arc(sx + 4 * z, sy - 48 * z, 3 * z, 0, Math.PI * 2);
    c.fill();
    if (this.w.power.supply > 0) this.glow(sx + 4 * z, sy - 48 * z, 24 * z, 'rgba(255,210,90,0.9)');
  }

  tower(b) {
    const z = this.cam.z;
    const h = 170;
    const bx = this.box(b.x, b.y, 0.1, h, '#5d7b93', '#34495e');
    const lit = this.darkness() > 0 && b.powered;
    for (const side of ['L', 'R']) {
      for (let r = 0; r < 14; r++) {
        for (let col = 0; col < 3; col++) {
          const on = lit ? hash(b.id * 31 + r, col + (side === 'L' ? 0 : 9)) > 0.35 : false;
          this.poly(bx.face(side, 0.1 + col * 0.28, 0.3 + col * 0.28, 0.04 + r * 0.068, 0.09 + r * 0.068), on ? '#ffe9a0' : 'rgba(170,210,240,0.75)');
        }
      }
    }
    const t = bx.top();
    const [sx, sy] = [(t[0][0] + t[2][0]) / 2, (t[0][1] + t[2][1]) / 2];
    this.ctx.strokeStyle = '#ccc';
    this.ctx.lineWidth = 2 * z;
    this.ctx.beginPath();
    this.ctx.moveTo(sx, sy);
    this.ctx.lineTo(sx, sy - 24 * z);
    this.ctx.stroke();
    if (lit) {
      this.glow(sx, sy - 24 * z, 14 * z, 'rgba(255,60,60,0.9)');
      const q = bx.face('L', 0.5, 0.5, 0.5, 0.5)[0];
      this.glow(q[0], q[1], 90 * z, 'rgba(255,230,160,0.45)');
    }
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
    // shadow
    this.poly([corner(L, W, 0), corner(L, -W, 0), corner(-L, -W, 0), corner(-L, W, 0)], 'rgba(0,0,0,0.25)');
    // body sides
    const H = 5;
    const sides = [
      [corner(L, W, 1), corner(L, -W, 1), corner(L, -W, H), corner(L, W, H)],
      [corner(-L, W, 1), corner(-L, -W, 1), corner(-L, -W, H), corner(-L, W, H)],
      [corner(L, W, 1), corner(-L, W, 1), corner(-L, W, H), corner(L, W, H)],
      [corner(L, -W, 1), corner(-L, -W, 1), corner(-L, -W, H), corner(L, -W, H)],
    ];
    for (const s of sides) this.poly(s, shade(c.color, 0.7));
    this.poly([corner(L, W, H), corner(L, -W, H), corner(-L, -W, H), corner(-L, W, H)], c.color);
    // cabin
    this.poly([corner(L * 0.35, W * 0.8, H + 3), corner(L * 0.35, -W * 0.8, H + 3), corner(-L * 0.6, -W * 0.8, H + 3), corner(-L * 0.6, W * 0.8, H + 3)], shade(c.color, 1.2));
    this.poly([corner(L * 0.35, W * 0.8, H), corner(L * 0.35, -W * 0.8, H), corner(L * 0.35, -W * 0.8, H + 3), corner(L * 0.35, W * 0.8, H + 3)], 'rgba(150,210,255,0.9)');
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

  tumbleweed() {
    const fromLeft = Math.random() < 0.5;
    const y = Math.random() * N;
    this.particles.push({ kind: 'tumble', x: fromLeft ? -1 : N + 1, y, h: 4, vx: fromLeft ? 0.9 : -0.9, vy: (Math.random() - 0.5) * 0.3, vh: 0, life: 40, max: 40, size: 6 });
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
    } else if (p.kind === 'tumble') {
      c.strokeStyle = '#a8865a';
      c.lineWidth = 1.2 * z;
      const r = p.size * z;
      const bounce = Math.abs(Math.sin(this.t * 5 + p.y)) * 6 * z;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(sx, sy - r - bounce, r, r * 0.8, this.t * 4 * Math.sign(p.vx) + i, 0, Math.PI * 2);
        c.stroke();
      }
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
      if (p.kind === 'tumble' && (p.x < -2 || p.x > N + 2)) p.life = 0;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 400) this.particles.splice(0, this.particles.length - 400);
    if (this.w.level <= 1 && Math.random() < dt * 0.08) this.tumbleweed();
  }
}
