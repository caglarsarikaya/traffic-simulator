// Draws the highway. The road is wrapped into rows (like lines of text) so the
// whole stretch is visible on any screen width.

const SPEED_STOPS = [
  [0.0, [150, 24, 38]],
  [0.3, [222, 64, 44]],
  [0.55, [240, 150, 40]],
  [0.8, [196, 210, 70]],
  [1.0, [70, 190, 110]],
];

export function speedRGB(frac) {
  const f = Math.max(0, Math.min(1, frac));
  for (let i = 1; i < SPEED_STOPS.length; i++) {
    const [p1, c1] = SPEED_STOPS[i];
    if (f <= p1) {
      const [p0, c0] = SPEED_STOPS[i - 1];
      const t = (f - p0) / (p1 - p0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * t));
    }
  }
  return SPEED_STOPS[SPEED_STOPS.length - 1][1];
}

export function speedColor(frac) {
  const [r, g, b] = speedRGB(frac);
  return `rgb(${r},${g},${b})`;
}

export function speedGradientCSS() {
  return `linear-gradient(90deg, ${SPEED_STOPS.map(([p, c]) => `rgb(${c.join(',')}) ${p * 100}%`).join(', ')})`;
}

// Categorical colours for exits (dark-mode steps of the validated palette).
export const EXIT_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#9887ef'];
const THROUGH_COLOR = '#aab3c0';

const C = {
  grass: '#16261c',
  grass2: '#1a2d21',
  asphalt: '#3b3f47',
  asphaltRamp: '#43474f',
  edge: '#e8e8e8',
  dash: 'rgba(235,235,235,0.75)',
  label: '#c9d1d9',
  labelDim: '#7d8896',
};

export class RoadView {
  constructor(canvas, sim) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sim = sim;
    this.zoom = 1;
    this.colorMode = 'speed';
    this.bg = document.createElement('canvas');
    this.key = '';
  }

  // Recompute geometry for the current container width.
  layout() {
    const sim = this.sim;
    const W = this.canvas.parentElement.clientWidth;
    const L = sim.geo.L;
    const N = sim.p.lanes;
    const margin = 12;
    const usable = Math.max(100, W - 2 * margin);
    const maxRows = W < 700 ? 6 : 4;
    const base = Math.max(usable / L, Math.min(1.25, (usable * maxRows) / L));
    const ppm = base * this.zoom;
    const rowLen = usable / ppm;
    const rows = Math.ceil(L / rowLen - 1e-9);
    const laneH = Math.round(Math.max(8, Math.min(15, 6 + ppm * 5)));
    const labelPad = 15;
    const rampDrop = laneH * 1.8;
    const rampSpace = sim.geo.segs.length ? laneH + rampDrop + 12 : 8;
    const rowH = labelPad + N * laneH + rampSpace;
    const H = rows * rowH + 4;
    const key = [W, L, N, ppm, sim.geo.segs.map((s) => s.x0).join(',')].join('|');
    if (key === this.key) return;
    this.key = key;
    Object.assign(this, { W, H, L, N, margin, usable, ppm, rowLen, rows, laneH, labelPad, rampDrop, rowH });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    for (const cv of [this.canvas, this.bg]) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    this.canvas.style.height = `${H}px`;
    this.drawBackground();
  }

  invalidate() {
    this.key = '';
  }

  rowOf(x) {
    return Math.max(0, Math.min(this.rows - 1, Math.floor(x / this.rowLen)));
  }

  sx(x, row) {
    return this.margin + (x - row * this.rowLen) * this.ppm;
  }

  roadY(row) {
    return row * this.rowH + this.labelPad;
  }

  laneY(row, laneF) {
    return this.roadY(row) + (this.N - 1 - laneF + 0.5) * this.laneH;
  }

  // Extra vertical offset of the sloped part of a ramp.
  rampOffset(seg, x) {
    if (seg.type === 'on' && x < seg.xPar0) return (this.rampDrop * (seg.xPar0 - x)) / (seg.xPar0 - seg.x0);
    if (seg.type === 'off' && x > seg.xPar1) return (this.rampDrop * (x - seg.xPar1)) / (seg.x1 - seg.xPar1);
    return 0;
  }

  drawBackground() {
    const ctx = this.bg.getContext('2d');
    const { dpr, W, H, rows, rowLen, L, N, laneH, ppm } = this;
    const segs = this.sim.geo.segs;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.grass;
    ctx.fillRect(0, 0, W, H);
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textBaseline = 'alphabetic';

    for (let r = 0; r < rows; r++) {
      const xa = r * rowLen;
      const xb = Math.min(L, (r + 1) * rowLen);
      const x1 = this.sx(xa, r);
      const x2 = this.sx(xb, r);
      const y0 = this.roadY(r);
      const yMainBottom = y0 + N * laneH;
      ctx.fillStyle = C.grass2;
      ctx.fillRect(0, r * this.rowH, W, this.rowH - 4);

      // Ramps first so the main carriageway is drawn on top.
      for (const s of segs) {
        if (s.x1 < xa || s.x0 > xb) continue;
        const yAux = yMainBottom + laneH / 2;
        // sloped ramp road
        const slope = s.type === 'on' ? [s.x0, s.xPar0] : [s.xPar1, s.x1];
        const a = Math.max(slope[0], xa);
        const b = Math.min(slope[1], xb);
        if (b > a) {
          ctx.strokeStyle = C.asphaltRamp;
          ctx.lineWidth = laneH;
          ctx.lineCap = 'butt';
          ctx.beginPath();
          ctx.moveTo(this.sx(a, r), yAux + this.rampOffset(s, a));
          ctx.lineTo(this.sx(b, r), yAux + this.rampOffset(s, b));
          ctx.stroke();
        }
        // parallel lane
        const pa = Math.max(s.xPar0, xa);
        const pb = Math.min(s.xPar1, xb);
        if (pb > pa) {
          ctx.fillStyle = C.asphalt;
          ctx.fillRect(this.sx(pa, r), yMainBottom, (pb - pa) * ppm, laneH);
          ctx.strokeStyle = C.edge;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(this.sx(pa, r), yMainBottom + laneH - 0.5);
          ctx.lineTo(this.sx(pb, r), yMainBottom + laneH - 0.5);
          ctx.stroke();
        }
        // label
        const lx = s.type === 'on' ? s.x0 : s.x1;
        if (lx >= xa && lx <= xb) {
          const label = s.type === 'on' ? `IN ${s.num}` : `OUT ${s.num}`;
          ctx.fillStyle = s.type === 'on' ? '#7fd1a8' : '#f2a36b';
          ctx.textAlign = s.type === 'on' ? 'left' : 'right';
          ctx.fillText(label, this.sx(lx, r) + (s.type === 'on' ? -2 : 2), yAux + this.rampDrop + laneH * 0.5 + 6);
        }
      }

      // main carriageway
      ctx.fillStyle = C.asphalt;
      ctx.fillRect(x1, y0, x2 - x1, N * laneH);
      ctx.strokeStyle = C.edge;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x1, y0 + 0.5);
      ctx.lineTo(x2, y0 + 0.5);
      ctx.stroke();
      // bottom edge: solid, except dashed where a ramp lane runs alongside
      const openings = segs
        .filter((s) => s.xPar1 > xa && s.xPar0 < xb)
        .map((s) => [Math.max(s.xPar0, xa), Math.min(s.xPar1, xb)])
        .sort((p, q) => p[0] - q[0]);
      let cur = xa;
      const yb = yMainBottom - 0.5;
      ctx.beginPath();
      for (const [oa, ob] of openings) {
        if (oa > cur) {
          ctx.moveTo(this.sx(cur, r), yb);
          ctx.lineTo(this.sx(oa, r), yb);
        }
        cur = Math.max(cur, ob);
      }
      if (cur < xb) {
        ctx.moveTo(this.sx(cur, r), yb);
        ctx.lineTo(this.sx(xb, r), yb);
      }
      ctx.stroke();
      const dash = [Math.max(4, 6 * ppm), Math.max(5, 10 * ppm)];
      ctx.setLineDash(dash);
      ctx.strokeStyle = C.dash;
      ctx.beginPath();
      for (const [oa, ob] of openings) {
        ctx.moveTo(this.sx(oa, r), yb);
        ctx.lineTo(this.sx(ob, r), yb);
      }
      for (let k = 1; k < N; k++) {
        const y = Math.round(y0 + k * laneH) + 0.5;
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // distance markers
      ctx.fillStyle = C.labelDim;
      ctx.strokeStyle = C.labelDim;
      ctx.textAlign = 'center';
      const step = ppm > 0.9 ? 250 : 500;
      for (let m = Math.ceil(xa / step) * step; m <= xb; m += step) {
        const px = this.sx(m, r);
        ctx.beginPath();
        ctx.moveTo(px, y0 - 4);
        ctx.lineTo(px, y0);
        ctx.stroke();
        const txt = m % 1000 === 0 ? `${m / 1000} km` : `${(m / 1000).toFixed(m % 500 === 0 ? 1 : 2)}`;
        const tx = Math.max(this.margin + 14, Math.min(W - this.margin - 14, px));
        ctx.fillText(txt, tx, y0 - 5);
      }
      if (r < rows - 1) {
        ctx.fillStyle = C.labelDim;
        ctx.textAlign = 'right';
        ctx.fillText('↩', W - 2, y0 + (N * laneH) / 2 + 4);
      }
    }
  }

  vehicleColor(c, vLimit) {
    if (this.colorMode === 'dest') {
      if (c.dest >= 0) {
        const s = this.sim.geo.segs[c.dest];
        return EXIT_COLORS[(s.num - 1) % EXIT_COLORS.length];
      }
      return THROUGH_COLOR;
    }
    return speedColor(c.v / vLimit);
  }

  draw() {
    this.layout();
    const ctx = this.ctx;
    const { dpr, W, H, laneH, ppm } = this;
    const sim = this.sim;
    const segs = sim.geo.segs;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vLimit = sim.p.speedLimit / 3.6;
    const blinkOn = Math.floor(sim.t * 2.5) % 2 === 0;
    const w = Math.max(4, laneH * 0.62);

    for (const c of sim.vehicles) {
      const row = this.rowOf(c.x - 0.01);
      let x = this.sx(c.x, row);
      let y;
      let ang = 0;
      if (c.lane === -1) {
        const s = segs[c.seg];
        const off = this.rampOffset(s, c.x);
        y = this.laneY(row, -1) + off;
        if (off > 0) {
          const span = s.type === 'on' ? s.xPar0 - s.x0 : s.x1 - s.xPar1;
          ang = Math.atan2(this.rampDrop * (s.type === 'on' ? -1 : 1), span * ppm);
        }
      } else {
        y = this.laneY(row, c.ly);
      }
      const len = Math.max(3, c.len * ppm);
      if (c.obstacle) {
        ctx.fillStyle = blinkOn ? '#ff3b3b' : '#ffb020';
        ctx.fillRect(x - len, y - laneH * 0.42, len, laneH * 0.84);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.round(laneH * 0.8)}px system-ui`;
        ctx.textAlign = 'center';
        ctx.fillText('!', x - len / 2, y + laneH * 0.3);
        continue;
      }
      const cw = c.truck ? w * 1.15 : w;
      ctx.save();
      ctx.translate(x, y);
      if (ang) ctx.rotate(ang);
      ctx.fillStyle = this.vehicleColor(c, vLimit);
      ctx.fillRect(-len, -cw / 2, len, cw);
      if (c.truck) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(-len, -cw / 2, len * 0.72, cw);
      }
      if (c.a < -1.2 && len > 4) {
        ctx.fillStyle = '#ff2d2d';
        ctx.fillRect(-len, -cw / 2, 1.5, cw);
      }
      if (blinkOn && len > 3) {
        // indicator: right for exit-bound, left for merging from an on-ramp
        let side = 0;
        if (c.lane === -1 && segs[c.seg].type === 'on' && c.x > segs[c.seg].xPar0) side = -1;
        else if (c.lane >= 0 && c.dest >= 0 && c.urg > 0.15) side = 1;
        if (side) {
          ctx.fillStyle = '#ffb000';
          ctx.fillRect(-1.5, side > 0 ? cw / 2 - 2 : -cw / 2, 2.5, 2);
        }
      }
      ctx.restore();
    }

    // Entry queues
    ctx.font = '700 10px system-ui, sans-serif';
    if (sim.mainQueue > 0) this.badge(ctx, this.margin + 2, this.roadY(0) + this.N * laneH * 0.5, `+${sim.mainQueue} waiting`, 'left');
    for (const s of segs) {
      const q = sim.rampQueues[s.idx];
      if (s.type !== 'on' || q <= 0) continue;
      const row = this.rowOf(s.x0);
      this.badge(ctx, this.sx(s.x0, row), this.laneY(row, -1) + this.rampDrop + 2, `+${q}`, 'right');
    }
  }

  badge(ctx, x, y, text, align) {
    const tw = ctx.measureText(text).width + 8;
    const bx = align === 'left' ? x : x - tw;
    ctx.fillStyle = 'rgba(220,40,50,0.92)';
    ctx.beginPath();
    ctx.roundRect(bx, y - 7, tw, 14, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 4, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // Screen point -> {x, lane} on the main carriageway, or null.
  hit(px, py) {
    const row = Math.floor(py / this.rowH);
    if (row < 0 || row >= this.rows) return null;
    const y0 = this.roadY(row);
    const laneFromTop = Math.floor((py - y0) / this.laneH);
    if (laneFromTop < 0 || laneFromTop >= this.N) return null;
    const x = row * this.rowLen + (px - this.margin) / this.ppm;
    if (x < 0 || x > this.L) return null;
    return { x, lane: this.N - 1 - laneFromTop };
  }
}
