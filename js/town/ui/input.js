// Mouse, touch and keyboard: pan, pinch/wheel zoom, tap to select, drag to paint roads.
import { BUILD, HY, N } from '../data.js';
import { nameOf, toast } from './dom.js';

const DRAG_THRESHOLD = 6; // px before a press becomes a pan

export function createInput(game, canvas) {
  const R = game.renderer;
  const pointers = new Map();
  let drag = null;
  let painted = new Set(); // tiles already handled during this drag

  const tileAt = (sx, sy) => {
    const [wx, wy] = R.toWorld(sx, sy);
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    return game.world.inMap(x, y) ? { x, y } : null;
  };

  // Would the current tool work on tile t? (for the green/red preview)
  function previewOk(t) {
    const w = game.world;
    const tool = game.tool;
    if (tool === 'road') return !w.canRoad(t.x, t.y);
    if (tool === 'upgrade') return w.roadAt(t.x, t.y) > 0 && w.roadAt(t.x, t.y) < 3;
    if (tool === 'bulldoze') return !!(w.buildingAt(t.x, t.y) || (w.roadAt(t.x, t.y) && t.y !== HY));
    return !w.canPlace(tool, t.x, t.y);
  }

  function applyTool(t, first) {
    const w = game.world;
    const tool = game.tool;
    if (!t || !tool) return;
    const key = t.x + t.y * N;
    if (painted.has(key)) return;
    painted.add(key);
    let err = '';
    if (tool === 'road') {
      err = w.buildRoad(t.x, t.y);
      if (err === 'Zaten yol') err = '';
    } else if (tool === 'upgrade') {
      err = w.roadAt(t.x, t.y) ? w.upgradeRoad(t.x, t.y) : 'Yükseltmek için bir yola dokun';
    } else if (tool === 'bulldoze') {
      err = w.bulldoze(t.x, t.y);
    } else if (BUILD[tool]) {
      err = w.build(tool, t.x, t.y);
      if (!err) {
        toast(`${BUILD[tool].icon} ${nameOf(tool)} kuruldu!`);
        R.emoji(t.x + 0.5, t.y + 0.5, '✨');
      }
    }
    if (err && first) toast(`⚠️ ${err}`);
    game.refresh();
  }

  function tap(sx, sy) {
    const t = tileAt(sx, sy);
    if (game.tool) return applyTool(t, true);
    const w = game.world;
    if (!t) return game.select(null);
    const b = w.buildingAt(t.x, t.y);
    if (b) return game.select({ kind: 'b', id: b.id });
    if (w.roadAt(t.x, t.y)) return game.select({ kind: 'road', x: t.x, y: t.y });
    game.select(null);
  }

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      drag = { pinch: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), z: R.cam.z, moved: true };
      return;
    }
    painted = new Set();
    const painting = game.tool === 'road' || game.tool === 'upgrade';
    drag = { x: e.clientX, y: e.clientY, cx: R.cam.x, cy: R.cam.y, moved: false, painting };
    if (painting) applyTool(tileAt(e.clientX, e.clientY), true);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'mouse' && game.tool) {
      const t = tileAt(e.clientX, e.clientY);
      R.hover = t ? { ...t, type: BUILD[game.tool] ? game.tool : null, ok: previewOk(t) } : null;
    }
    if (!drag) return;
    if (drag.pinch) {
      if (pointers.size !== 2) return;
      const [a, b] = [...pointers.values()];
      const f = (drag.z * Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))) / drag.pinch / R.cam.z;
      R.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, f);
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD) drag.moved = true;
    if (drag.painting) return applyTool(tileAt(e.clientX, e.clientY), false);
    if (drag.moved) {
      R.cam.x = drag.cx + dx;
      R.cam.y = drag.cy + dy;
      R.clampCam();
    }
  });

  const end = (e) => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    if (!drag.moved && !drag.pinch && !drag.painting) tap(e.clientX, e.clientY);
    if (pointers.size === 0) drag = null;
    else if (drag.pinch && pointers.size === 1) {
      // One finger lifted after a pinch: keep panning from the remaining finger.
      const [p] = [...pointers.values()];
      drag = { x: p.x, y: p.y, cx: R.cam.x, cy: R.cam.y, moved: true, painting: false };
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') R.hover = null;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      R.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    },
    { passive: false }
  );

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || document.querySelector('dialog[open]')) return;
    if (e.key === ' ') {
      e.preventDefault();
      game.setSpeed(game.speed ? 0 : 1);
    } else if (['1', '2', '3', '4'].includes(e.key)) game.setSpeed(Number(e.key));
    else if (e.key === 'Escape') {
      game.buildbar.close();
      game.select(null);
    }
  });
}
