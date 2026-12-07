// Mouse, touch and keyboard: pan, pinch/wheel zoom, tap to select, drag to paint roads.
import { BUILD, N } from '../data.js';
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

  /** The tile edge nearest a screen point, and how far the point is from it (in tiles). */
  const edgeAt = (sx, sy) => {
    const [wx, wy] = R.toWorld(sx, sy);
    const dx = Math.abs(wx - Math.round(wx));
    const dy = Math.abs(wy - Math.round(wy));
    const e = dx < dy ? { o: 'v', a: Math.round(wx), b: Math.floor(wy) } : { o: 'h', a: Math.floor(wx), b: Math.round(wy) };
    return { e, d: Math.min(dx, dy) };
  };
  const BIG = (tool) => BUILD[tool]?.size || 1;
  /** Big buildings are placed centred on the tapped tile. */
  const anchor = (t, tool) => {
    const off = Math.floor((BIG(tool) - 1) / 2);
    return { x: t.x - off, y: t.y - off };
  };
  const isRoof = (tool) => BUILD[tool]?.cat === 'roof';

  // Would the current tool work on tile t? (for the green/red preview)
  function previewOk(t) {
    const w = game.world;
    const tool = game.tool;
    if (isRoof(tool)) return !!w.buildingAt(t.x, t.y)?.canHaveRoof;
    if (BUILD[tool]?.size) {
      const a = anchor(t, tool);
      return !w.canPlace(tool, a.x, a.y);
    }
    if (tool === 'upgrade') return w.canEditRoad(t.x, t.y) && w.roadAt(t.x, t.y) > 0 && w.roadAt(t.x, t.y) < 3;
    if (!w.owns(t.x, t.y)) return false;
    if (tool === 'road') return !w.canRoad(t.x, t.y);
    if (tool === 'bulldoze') return !!(w.buildingAt(t.x, t.y) || (w.roadAt(t.x, t.y) && !w.isMain(t.x, t.y)));
    return !w.canPlace(tool, t.x, t.y);
  }

  function applyTool(t, first) {
    const w = game.world;
    const tool = game.tool;
    if (!t || !tool) return;
    if (tool === 'line') return;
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
    } else if (isRoof(tool)) {
      const b = w.buildingAt(t.x, t.y);
      err = b ? w.installRoof(b.id, tool) : 'Çatısına kurmak için bir binaya dokun';
      if (!err) toast(`${BUILD[tool].icon} ${nameOf(tool)} çatıya kuruldu!`);
    } else if (BUILD[tool]) {
      const a = anchor(t, tool);
      err = w.build(tool, a.x, a.y);
      if (!err) {
        toast(`${BUILD[tool].icon} ${nameOf(tool)} kuruldu!`);
        R.emoji(t.x + 0.5, t.y + 0.5, '✨');
      }
    }
    if (err && first) toast(`⚠️ ${err}`);
    game.refresh();
  }

  /** Lay a power line on the edge under a screen point (once per edge per drag). */
  function lineAt(sx, sy, first) {
    const w = game.world;
    const { e } = edgeAt(sx, sy);
    const key = `${e.o}${e.a},${e.b}`;
    if (painted.has(key)) return;
    painted.add(key);
    let err = w.buildLine(e);
    if (err === 'Zaten hat var') err = '';
    if (err && first) toast(`⚠️ ${err}`);
    game.refresh();
  }

  function tap(sx, sy) {
    const t = tileAt(sx, sy);
    const w = game.world;
    if (game.tool === 'line') return lineAt(sx, sy, true);
    if (game.tool === 'bulldoze') {
      // Close to a power line: take the line down instead of what is on the tile.
      const { e, d } = edgeAt(sx, sy);
      if (d < 0.18 && w.lines.has(e)) {
        const err = w.removeLine(e);
        if (err) toast(`⚠️ ${err}`);
        return game.refresh();
      }
    }
    // Neighbourhoods, bridges and famous places not opened yet: show them for sale.
    if (t && !game.tool) {
      const site = w.siteAt(t.x, t.y);
      if (site >= 0) return game.select({ kind: 'site', i: site });
      const br = w.bridgeAt(t.x, t.y);
      if (br >= 0 && !w.bridges[br]) return game.select({ kind: 'bridge', i: br });
      const h = w.hoodAt(t.x, t.y);
      if (h >= 0 && !w.hoods[h]) return game.select({ kind: 'hood', i: h });
    }
    if (game.tool) return applyTool(t, true);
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
    const painting = game.tool === 'road' || game.tool === 'upgrade' || game.tool === 'line';
    drag = { x: e.clientX, y: e.clientY, cx: R.cam.x, cy: R.cam.y, moved: false, painting };
    if (game.tool === 'line') lineAt(e.clientX, e.clientY, true);
    else if (painting) applyTool(tileAt(e.clientX, e.clientY), true);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'mouse' && game.tool) {
      const t = tileAt(e.clientX, e.clientY);
      if (game.tool === 'line') {
        const { e: edge } = edgeAt(e.clientX, e.clientY);
        R.hover = { edge, ok: !game.world.canLine(edge) || game.world.lines.has(edge) };
      } else if (t && BUILD[game.tool]?.size) R.hover = { ...anchor(t, game.tool), size: BIG(game.tool), type: game.tool, ok: previewOk(t) };
      else R.hover = t ? { ...t, type: BUILD[game.tool] && !isRoof(game.tool) ? game.tool : null, ok: previewOk(t) } : null;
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
    if (drag.painting) return game.tool === 'line' ? lineAt(e.clientX, e.clientY, false) : applyTool(tileAt(e.clientX, e.clientY), false);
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

  // iOS Safari ignores user-scalable=no and zooms the whole page on a pinch,
  // which magnifies the empty backdrop instead of the town. Keep pinches for the game.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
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
