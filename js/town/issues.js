// Driver complaints → issues the player can fix.
//
// Traffic reports why each slow car is slow (World#complain). Complaints build
// up "heat" per cause and cool down over time. When a cause gets hot it opens
// an issue: a card that says what is wrong, why, and how to fix it. Every open
// issue drags the town score down until it is fixed.
//
// Cause keys: 'parking:<shopId>', 'closed:<shopId>', 'junction:<tile>',
// 'congestion:<tile>', 'entry'.

import { N, ROADS, BUILD } from './data.js';
import { MAIN, HUB } from './nyc.js';
import { tk, tx, ty } from './roads.js';

export const ISSUE = {
  openAt: 30, // heat (seconds of driver frustration) that opens an issue
  cool: 0.985, // heat multiplier per second (half-life ≈ 45 s)
  maxOpen: 4, // at most this many cards at once
  scorePenalty: 5, // town score points each open issue costs (target)
  forgetAfter: 300, // s an issue may sit cold before it is dropped unfixed
};

export const ISSUE_ICONS = { parking: '🅿️', closed: '🌙', junction: '🚦', congestion: '🐌', entry: '⏳' };

// Congestion is reported per tile; group it into 5×5 blocks of road so one jam = one issue.
const STRETCH = 5;
export function normaliseCause(key) {
  if (!key.startsWith('congestion:')) return key;
  const k = Number(key.slice(11));
  return `congestion:${Math.floor(tx(k) / STRETCH)},${Math.floor(ty(k) / STRETCH)}`;
}

function stretchTiles(w, ref) {
  const [bx, by] = ref.split(',').map(Number);
  const tiles = [];
  for (let y = by * STRETCH; y < Math.min(N, (by + 1) * STRETCH); y++) for (let x = bx * STRETCH; x < Math.min(N, (bx + 1) * STRETCH); x++) if (w.roadAt(x, y)) tiles.push(tk(x, y));
  return tiles;
}

const avgLevel = (w, tiles) => (tiles.length ? tiles.reduce((s, k) => s + w.roadLevels[k], 0) / tiles.length : 0);
/** The main road near the gates into town: what a queue at the town limits needs widened. */
const highway = (w) => {
  const tiles = [];
  for (const g of w.gates || []) {
    const gx = tx(g);
    const gy = ty(g);
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const k = tk(gx + dx, gy + dy);
      if (gx + dx >= 0 && gy + dy >= 0 && gx + dx < N && gy + dy < N && MAIN[k] && w.roadLevels[k] && Math.abs(dx) + Math.abs(dy) <= 4 && !tiles.includes(k)) tiles.push(k);
    }
  }
  return tiles;
};
const highwayLevel = (w) => avgLevel(w, highway(w));
const NOT_OWNED_ALT = 'bu yol senin mahallende değil: önce mahalleyi satın al';

/** Snapshot taken when an issue opens, to tell later whether the player fixed it. */
export function baselineOf(w, type, ref) {
  switch (type) {
    case 'parking':
    case 'closed': {
      const b = w.buildings.get(Number(ref));
      return b ? { level: b.level, bay: b.entry != null ? w.roadLevels[b.entry] : 0, branches: w.count(b.type) } : {};
    }
    case 'junction':
      return { level: w.roadLevels[Number(ref)] };
    case 'congestion':
      return { level: avgLevel(w, stretchTiles(w, ref)) };
    case 'entry':
      return { level: highwayLevel(w) };
    default:
      return {};
  }
}

/** Has the player fixed what caused this issue? */
export function isFixed(w, issue) {
  const { type, ref, base } = issue;
  switch (type) {
    case 'parking': {
      const b = w.buildings.get(Number(ref));
      // Bigger car park, a turning bay, or a second branch to share the customers.
      return !b || b.level > base.level || (b.entry != null && w.roadLevels[b.entry] >= 3 && base.bay < 3) || w.count(b.type) > (base.branches ?? Infinity);
    }
    case 'closed': {
      const b = w.buildings.get(Number(ref));
      return !b || (b.powerNeed > 0 && b.powerRatio >= 0.5);
    }
    case 'junction': {
      const k = Number(ref);
      return w.roadLevels[k] >= 3 || !w.roads.isJunction(k);
    }
    // A road already at the top level has nothing left to fix: those jams come
    // from parking and junctions, which raise their own complaints.
    case 'congestion': {
      const l = avgLevel(w, stretchTiles(w, ref));
      return l > base.level + 0.5 || l >= 3;
    }
    case 'entry': {
      const l = highwayLevel(w);
      return l > base.level + 0.4 || l >= 3;
    }
    default:
      return true;
  }
}

/** Map position to point at, in tile coordinates. */
export function whereIs(w, issue) {
  const { type, ref } = issue;
  if (type === 'parking' || type === 'closed') {
    const b = w.buildings.get(Number(ref));
    return b ? { x: b.x, y: b.y } : null;
  }
  if (type === 'junction') return { x: tx(Number(ref)), y: ty(Number(ref)) };
  if (type === 'congestion') {
    const tiles = stretchTiles(w, ref);
    if (tiles.length) return { x: tx(tiles[0]), y: ty(tiles[0]) };
    const [bx, by] = ref.split(',').map(Number);
    return { x: Math.min(N - 1, bx * STRETCH + 2), y: Math.min(N - 1, by * STRETCH + 2) };
  }
  const g = w.gates?.[0] ?? HUB;
  return { x: tx(g), y: ty(g) };
}

/**
 * Text and the one-click fix for an issue card.
 * fix: {label, cost, run(w) → error ''} or null; tray: build category to open instead.
 */
export function describe(w, issue) {
  const { type, ref } = issue;
  if (type === 'parking') {
    const b = w.buildings.get(Number(ref));
    const name = b ? w.lv(b).name : 'Dükkân';
    const next = b && w.def(b).levels[b.level];
    const bay = b && b.entry != null ? w.roadLevels[b.entry] : 3;
    return {
      icon: ISSUE_ICONS.parking,
      title: `${name}: otopark dolu`,
      why: `Müşteriler park yeri beklerken şeritte duruyor, arkalarındaki herkes sıkışıyor. (${b ? w.lv(b).slots : '?'} park yeri)`,
      fix: next ? { label: `Seviye ${b.level + 1} yap: ${next.slots} park yeri`, cost: next.cost, run: (ww) => ww.upgradeBuilding(b.id) } : null,
      alt: [bay < 3 && 'önündeki yolu premium yap: bekleyenler cebe çekilir', b && `${w.def(b).icon} ikinci bir şube aç`].filter(Boolean).join(' · ya da '),
    };
  }
  if (type === 'closed') {
    const b = w.buildings.get(Number(ref));
    const needsUpgrade = b && !b.powerNeed && b.level < 3;
    const next = needsUpgrade && w.def(b).levels[b.level];
    const roofFix = b && !b.roof && !needsUpgrade;
    const unit = w.money >= BUILD.roofSolar.cost ? 'roofSolar' : 'roofGenerator';
    return {
      icon: ISSUE_ICONS.closed,
      title: `${b ? w.lv(b).name : 'Dükkân'}: gece kapalı`,
      why: needsUpgrade
        ? 'Müşteriler geldi ama dükkân kapalıydı. Bu derme çatma dükkânın elektrik tesisatı yok, karanlıkta kapanıyor.'
        : `Müşteriler geldi ama dükkân kapalıydı: elektrik yetmiyor (⚡${b ? Math.round(b.gotPower) : 0}/${b ? b.powerNeed : '?'} kW), gece açamıyor.`,
      fix: needsUpgrade
        ? { label: `Seviye ${b.level + 1} yap: elektrik tesisatı`, cost: next.cost, run: (ww) => ww.upgradeBuilding(b.id) }
        : roofFix
          ? { label: `Çatıya ${BUILD[unit].name.toLowerCase()} kur`, cost: BUILD[unit].cost, run: (ww) => ww.installRoof(b.id, unit) }
          : null,
      tray: needsUpgrade || roofFix ? null : 'power',
      alt: needsUpgrade
        ? `sonra ⚡${next.power} kW elektrik gerekir: çatısına jeneratör ya da güneş paneli kur`
        : 'Büyük binalara çatı yetmez: santral kur ve elektrik hattıyla bağla',
    };
  }
  if (type === 'junction') {
    const k = Number(ref);
    const l = w.roadLevels[k];
    const cost = ROADS.slice(l + 1).reduce((s, r) => s + r.cost, 0);
    return {
      icon: ISSUE_ICONS.junction,
      title: 'Kavşak tıkanıyor',
      why: 'Bu kavşaktan aynı anda tek araba geçebiliyor, diğerleri sıra bekliyor.',
      fix: w.canEditRoad(tx(k), ty(k)) ? { label: 'Akıllı kavşak yap (premium yol: arabalar beklemeden geçer)', cost, run: (ww) => upgradeTiles(ww, [k], 3) } : null,
      alt: w.canEditRoad(tx(k), ty(k)) ? 'ya da yan yolu kaldır' : NOT_OWNED_ALT,
    };
  }
  if (type === 'congestion') {
    const tiles = stretchTiles(w, ref);
    const owned = tiles.filter((k) => w.canEditRoad(tx(k), ty(k)));
    const todo = owned.filter((k) => w.roadLevels[k] < 3);
    const cost = todo.reduce((s, k) => s + ROADS[w.roadLevels[k] + 1].cost, 0);
    return {
      icon: ISSUE_ICONS.congestion,
      title: 'Yol kapasitesi yetmiyor',
      why: 'Bu yolda araba çok, yol onları yeterince hızlı taşıyamıyor.',
      fix: todo.length ? { label: `${todo.length} kare yolu bir seviye yükselt`, cost, run: (ww) => upgradeTiles(ww, todo) } : null,
      alt: todo.length ? '' : !owned.length ? NOT_OWNED_ALT : 'yol zaten en iyi seviyede: yakındaki dükkânların otoparklarını büyüt',
    };
  }
  const todo = highway(w).filter((k) => w.roadLevels[k] < 3);
  return {
    icon: ISSUE_ICONS.entry,
    title: 'Şehir girişinde kuyruk',
    why: 'Gelenler şehre giremiyor: girişlerdeki ana yol bu kadar arabayı taşıyamıyor.',
    fix: todo.length ? { label: 'Girişlerdeki ana yolu bir seviye yükselt', cost: todo.reduce((s, k) => s + ROADS[w.roadLevels[k] + 1].cost, 0), run: (ww) => upgradeTiles(ww, todo) } : null,
    alt: todo.length ? '' : 'yoldaki otopark ve kavşak sorunlarını çöz',
  };
}

/** Upgrade road tiles by one level, or all the way to `to`; all or nothing. */
function upgradeTiles(w, tiles, to = null) {
  const steps = (k) => ROADS.slice(w.roadLevels[k] + 1, (to ?? w.roadLevels[k] + 1) + 1);
  const cost = tiles.reduce((s, k) => s + steps(k).reduce((a, r) => a + r.cost, 0), 0);
  if (w.money < cost) return 'Yeterli para yok';
  for (const k of tiles) for (let n = steps(k).length; n > 0; n--) w.upgradeRoad(tx(k), ty(k));
  return '';
}
