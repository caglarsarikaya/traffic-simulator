// Small canvas charts with hover tooltips. No dependencies.
import { speedRGB } from './render.js';

const INK = {
  text: '#e6edf3',
  muted: '#8b949e',
  grid: 'rgba(139,148,158,0.16)',
  axis: 'rgba(139,148,158,0.45)',
  surface: '#161b22',
};

function setup(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const fmt = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${Math.round(v)}`);

function clock(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function yAxis(ctx, pad, w, h, yMax, unit) {
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = (yMax * i) / 4;
    const y = h - pad.b - ((h - pad.t - pad.b) * i) / 4;
    ctx.strokeStyle = i === 0 ? INK.axis : INK.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, Math.round(y) + 0.5);
    ctx.lineTo(w - pad.r, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.fillStyle = INK.muted;
    ctx.fillText(fmt(v), pad.l - 4, y);
  }
  if (unit) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(unit, 2, 0);
  }
}

class Hoverable {
  constructor(canvas, tip) {
    this.canvas = canvas;
    this.tip = tip;
    this.hover = null;
    const move = (e) => {
      const r = canvas.getBoundingClientRect();
      this.hover = { x: e.clientX - r.left, y: e.clientY - r.top };
      this.draw();
    };
    const leave = () => {
      this.hover = null;
      this.tip.hidden = true;
      this.draw();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerdown', move);
    canvas.addEventListener('pointerleave', leave);
  }

  showTip(html, x, y) {
    const tip = this.tip;
    tip.innerHTML = html;
    tip.hidden = false;
    const pw = this.canvas.clientWidth;
    const tw = tip.offsetWidth;
    let left = x + 12;
    if (left + tw > pw) left = x - tw - 12;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${Math.max(0, y - 10)}px`;
  }
}

// ------------------------------------------------------------ line chart
export class LineChart extends Hoverable {
  constructor(canvas, tip, opts) {
    super(canvas, tip);
    this.opts = opts;
    this.data = [];
  }

  setData(data) {
    this.data = data;
    this.draw();
  }

  draw() {
    const { ctx, w, h } = setup(this.canvas);
    const { series, unit, minMax = 1, window: win = 600 } = this.opts;
    const pad = { l: 34, r: 8, t: 16, b: 18 };
    const data = this.data;
    const tEnd = data.length ? data[data.length - 1].t : 0;
    const tStart = Math.max(0, tEnd - win);
    const vis = data.filter((d) => d.t >= tStart);
    let max = minMax;
    for (const d of vis) for (const s of series) if (Number.isFinite(d[s.key])) max = Math.max(max, d[s.key]);
    const yMax = niceMax(max * 1.05);
    yAxis(ctx, pad, w, h, yMax, unit);
    const span = Math.max(60, tEnd - tStart);
    const X = (t) => pad.l + ((t - tStart) / span) * (w - pad.l - pad.r);
    const Y = (v) => h - pad.b - (v / yMax) * (h - pad.t - pad.b);

    // time labels
    ctx.fillStyle = INK.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const tick = span > 400 ? 120 : 60;
    for (let t = Math.ceil(tStart / tick) * tick; t <= tEnd; t += tick) ctx.fillText(clock(t), X(t), h - pad.b + 4);

    for (const s of series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.setLineDash(s.dash || []);
      ctx.beginPath();
      let started = false;
      for (const d of vis) {
        const v = d[s.key];
        if (!Number.isFinite(v)) {
          started = false;
          continue;
        }
        if (!started) ctx.moveTo(X(d.t), Y(v));
        else ctx.lineTo(X(d.t), Y(v));
        started = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.hover && vis.length) {
      const hx = Math.max(pad.l, Math.min(w - pad.r, this.hover.x));
      const tH = tStart + ((hx - pad.l) / (w - pad.l - pad.r)) * span;
      let best = vis[0];
      for (const d of vis) if (Math.abs(d.t - tH) < Math.abs(best.t - tH)) best = d;
      const px = X(best.t);
      ctx.strokeStyle = INK.axis;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + 0.5, pad.t);
      ctx.lineTo(px + 0.5, h - pad.b);
      ctx.stroke();
      let html = `<b>${clock(best.t)}</b>`;
      for (const s of series) {
        const v = best[s.key];
        if (!Number.isFinite(v)) continue;
        ctx.fillStyle = s.color;
        ctx.strokeStyle = INK.surface;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, Y(v), 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        html += `<div><i style="background:${s.color}"></i>${s.label}: <b>${Math.round(v).toLocaleString()}</b> ${s.unit || ''}</div>`;
      }
      this.showTip(html, px, this.hover.y);
    }
  }
}

// ---------------------------------------------------- space-time diagram
export class SpaceTimeChart extends Hoverable {
  constructor(canvas, tip) {
    super(canvas, tip);
    this.off = document.createElement('canvas');
    this.sim = null;
  }

  setSim(sim) {
    this.sim = sim;
    this.draw();
  }

  draw() {
    const sim = this.sim;
    if (!sim) return;
    const { ctx, w, h } = setup(this.canvas);
    const pad = { l: 34, r: 40, t: 8, b: 18 };
    const cols = sim.spaceTime;
    const maxCols = 300;
    const nb = sim.stNBins;
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(pad.l, pad.t, pw, ph);

    const off = this.off;
    if (off.width !== maxCols || off.height !== nb) {
      off.width = maxCols;
      off.height = nb;
    }
    const octx = off.getContext('2d');
    const img = octx.createImageData(maxCols, nb);
    const vLim = sim.p.speedLimit / 3.6;
    const start = maxCols - cols.length;
    const free = speedRGB(1).map((x) => Math.round(x * 0.6));
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      for (let b = 0; b < nb; b++) {
        const v = col[b];
        const o = ((nb - 1 - b) * maxCols + start + i) * 4;
        if (Number.isNaN(v)) {
          // empty road = free flow, drawn as a dimmed "fast" colour
          img.data[o] = free[0];
          img.data[o + 1] = free[1];
          img.data[o + 2] = free[2];
        } else {
          const [r, g, bl] = speedRGB(v / vLim);
          img.data[o] = r;
          img.data[o + 1] = g;
          img.data[o + 2] = bl;
        }
        img.data[o + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, pad.l, pad.t, pw, ph);

    const L = sim.geo.L;
    const Y = (x) => pad.t + ph - (x / L) * ph;
    // ramps
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const s of sim.geo.segs) {
      const y = Y(s.mid);
      ctx.strokeStyle = s.type === 'on' ? 'rgba(127,209,168,0.55)' : 'rgba(242,163,107,0.55)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(pad.l, Math.round(y) + 0.5);
      ctx.lineTo(pad.l + pw, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = s.type === 'on' ? '#7fd1a8' : '#f2a36b';
      ctx.fillText(s.type === 'on' ? `IN ${s.num}` : `OUT ${s.num}`, pad.l + pw + 4, y);
    }
    // axes labels
    ctx.fillStyle = INK.muted;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    const step = L > 3000 ? 1000 : 500;
    for (let x = 0; x <= L; x += step) ctx.fillText(`${(x / 1000).toFixed(x % 1000 ? 1 : 0)}`, pad.l - 4, Y(x));
    ctx.save();
    ctx.translate(9, pad.t + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('km ↑ (driving direction)', 0, 0);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const colW = pw / maxCols;
    const tEnd = sim.lastSample;
    for (let ago = 0; ago <= 300; ago += 60) {
      const x = pad.l + pw - ago * colW;
      ctx.fillText(ago === 0 ? 'now' : `−${ago / 60} min`, Math.max(pad.l + 14, x), h - pad.b + 4);
    }

    if (this.hover) {
      const { x, y } = this.hover;
      if (x >= pad.l && x <= pad.l + pw && y >= pad.t && y <= pad.t + ph) {
        const ci = Math.floor((x - pad.l) / colW) - start;
        const bi = Math.floor(((pad.t + ph - y) / ph) * nb);
        const pos = ((bi + 0.5) / nb) * L;
        if (ci >= 0 && ci < cols.length) {
          const v = cols[ci][bi];
          const ago = cols.length - 1 - ci;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1;
          ctx.strokeRect(x - 4, y - 4, 8, 8);
          this.showTip(
            `<b>${(pos / 1000).toFixed(2)} km</b>, ${ago}s ago (t=${clock(tEnd - ago)})<div>${
              Number.isNaN(v) ? 'no vehicles' : `mean speed <b>${Math.round(v * 3.6)}</b> km/h`
            }</div>`,
            x,
            y
          );
        } else this.tip.hidden = true;
      } else this.tip.hidden = true;
    }
  }
}

// ------------------------------------------------- fundamental diagram
export class FundamentalChart extends Hoverable {
  constructor(canvas, tip) {
    super(canvas, tip);
    this.sim = null;
  }

  setSim(sim) {
    this.sim = sim;
    this.draw();
  }

  draw() {
    const sim = this.sim;
    if (!sim) return;
    const { ctx, w, h } = setup(this.canvas);
    const pad = { l: 34, r: 10, t: 16, b: 28 };
    const pts = sim.fdPoints;
    const p = sim.p;
    let kMax = 40;
    let qMax = sim.capLane * 1.15;
    for (const pt of pts) {
      kMax = Math.max(kMax, pt.k);
      qMax = Math.max(qMax, pt.q);
    }
    kMax = niceMax(kMax * 1.05);
    const yMax = niceMax(qMax);
    yAxis(ctx, pad, w, h, yMax, 'veh/h/lane');
    const X = (k) => pad.l + (k / kMax) * (w - pad.l - pad.r);
    const Y = (q) => h - pad.b - (q / yMax) * (h - pad.t - pad.b);

    ctx.fillStyle = INK.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= 4; i++) ctx.fillText(fmt((kMax * i) / 4), X((kMax * i) / 4), h - pad.b + 4);
    ctx.fillText('density (veh/km/lane)', pad.l + (w - pad.l - pad.r) / 2, h - 11);

    // theoretical equilibrium curve for a passenger car (IDM+)
    const v0 = p.speedLimit / 3.6;
    ctx.strokeStyle = INK.muted;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = 0.5; k <= kMax; k += 0.5) {
      const d = 1000 / k;
      const v = Math.max(0, Math.min(v0, (d - 4.5 - 2) / 1.4));
      const q = k * v * 3.6;
      if (k === 0.5) ctx.moveTo(X(k), Y(q));
      else ctx.lineTo(X(k), Y(q));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    const tNow = sim.t;
    let near = null;
    let nd = 14 * 14;
    for (const pt of pts) {
      const age = tNow - pt.t;
      const a = Math.max(0.15, 1 - age / 600);
      const x = X(pt.k);
      const y = Y(pt.q);
      ctx.fillStyle = `rgba(51,140,237,${a})`;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      if (this.hover) {
        const dd = (x - this.hover.x) ** 2 + (y - this.hover.y) ** 2;
        if (dd < nd) {
          nd = dd;
          near = pt;
        }
      }
    }
    if (near) {
      const x = X(near.k);
      const y = Y(near.q);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.stroke();
      const v = near.k > 0 ? near.q / near.k : 0;
      this.showTip(
        `<b>${Math.round(near.k)}</b> veh/km/lane<div>flow <b>${Math.round(near.q)}</b> veh/h/lane</div><div>speed ${Math.round(v)} km/h · ${Math.round(tNow - near.t)}s ago</div>`,
        x,
        y
      );
    } else if (this.hover) this.tip.hidden = true;
  }
}
