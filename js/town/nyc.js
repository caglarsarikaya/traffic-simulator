// Manhattan Lord: the map of New York.
//
// Manhattan runs down the middle of the map (north at the top right, the
// Battery at the bottom left), the Hudson to its west with New Jersey beyond,
// the East River to its east with Queens and Brooklyn beyond, and the harbour
// to the south with Liberty Island. Everything here is fixed: the shape of the
// land, the neighbourhoods the player buys one by one, the main roads along
// their edges (hidden until a neighbourhood next to them is bought), the
// bridges, and the places where the famous landmarks and restaurants stand.

import { N, BUILD } from './data.js';

const NN = N * N;
const key = (x, y) => y * N + x;
const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;

// ------------------------------------------------------------------ terrain
/** Manhattan: rows TOP..TIP, between the west shore W(y) and the east shore E(y). */
const TOP = 2;
const TIP = 56;
export const W = (y) => (y >= 49 ? 18 + Math.round((y - 48) * 1.0) : 18 + Math.round(0.8 * Math.sin(y * 0.3)));
export const E = (y) => (y >= 49 ? 38 - Math.round((y - 48) * 1.5) : 38 + Math.round(0.8 * Math.sin(y * 0.27 + 1)));
/** Queens and Brooklyn: east of B(y), from row 12 down. */
const B = (y) => 43 + Math.round(Math.sin(y * 0.35));
/** New Jersey: west of J(y), down to row 54. */
const J = (y) => 7 + Math.round(Math.sin(y * 0.2));

export const T_WATER = 0;
export const T_MANHATTAN = 1;
export const T_BOROUGH = 2;
export const T_JERSEY = 3;
export const T_LIBERTY = 4;

export const TERRAIN = new Uint8Array(NN);
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    let t = T_WATER;
    if (y >= TOP && y <= TIP && x >= W(y) && x <= E(y)) t = T_MANHATTAN;
    else if (y >= 12 && x >= B(y)) t = T_BOROUGH;
    else if (y <= 54 && x <= J(y)) t = T_JERSEY;
    else if (x >= 12 && x <= 14 && y >= 58 && y <= 60) t = T_LIBERTY;
    TERRAIN[key(x, y)] = t;
  }
}
export const isWater = (x, y) => !inside(x, y) || TERRAIN[key(x, y)] === T_WATER;

/** Tiles from the nearest water (1 = on the shore), up to 4. */
export const SHORE = new Uint8Array(NN).fill(9);
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    if (isWater(x, y)) continue;
    let d = 9;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (inside(x + dx, y + dy) && isWater(x + dx, y + dy)) d = Math.min(d, Math.max(Math.abs(dx), Math.abs(dy)));
    SHORE[key(x, y)] = d;
  }
}

// --------------------------------------------------------------- main roads
/** 1 where a main road runs (hidden until it is revealed by buying land or a bridge). */
export const MAIN = new Uint8Array(NN);
const road = (x, y) => {
  if (inside(x, y)) MAIN[key(x, y)] = 1;
};
const row = (y, x0, x1) => {
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) road(x, y);
};
/** A road along a wavy shore, stepping over where the shore moves (on the land side). */
function shoreRoad(f, y0, y1, westSide) {
  for (let y = y0; y <= y1; y++) {
    road(f(y), y);
    if (y === y1) continue;
    const a = f(y);
    const b = f(y + 1);
    if (a === b) continue;
    // Step on the row whose land reaches both columns.
    const onThisRow = westSide ? a < b : a > b;
    row(onThisRow ? y : y + 1, a, b);
  }
}
// Manhattan: West Side Highway, FDR Drive, the cross streets between neighbourhoods,
// Broadway down the middle and the avenues along Central Park.
shoreRoad(W, TOP, TIP, true);
shoreRoad(E, TOP, TIP, false);
const CROSS = [2, 7, 18, 24, 30, 36, 41, 47, 52, 56];
for (const y of CROSS) row(y, W(y), E(y));
for (let y = 18; y <= 47; y++) road(28, y);
for (let y = 7; y <= 18; y++) {
  road(23, y);
  road(31, y);
}
// Queens and Brooklyn: the waterfront, a few streets out to Long Island and one avenue.
shoreRoad(B, 12, N - 1, true);
for (const y of [12, 32, 40]) row(y, B(y), N - 1);
for (let y = 12; y < N; y++) road(52, y);

// ------------------------------------------------------------------ bridges
/** Bridges: road tiles over the water, bought one by one. */
export const BRIDGES = [
  { id: 'brooklynBridge', name: 'Brooklyn Köprüsü', y: 50, cost: 12000, from: 'fidi', desc: 'Taş kuleli, çelik halatlı efsane köprü. Brooklyn\'e yol açar ve şehre yeni ziyaretçiler getirir.' },
  { id: 'manhattanBridge', name: 'Manhattan Köprüsü', y: 44, cost: 10000, from: 'les', desc: 'Chinatown\'dan Brooklyn\'e mavi çelik köprü.' },
  { id: 'williamsburgBridge', name: 'Williamsburg Köprüsü', y: 38, cost: 10000, from: 'noho', desc: 'Lower East Side\'dan Williamsburg\'e.' },
  { id: 'queensboro', name: 'Queensboro Köprüsü', y: 22, cost: 18000, from: 'mideast', desc: 'Midtown\'dan Queens\'e uzanan çelik kafes köprü.' },
  { id: 'gwb', name: 'George Washington Köprüsü', y: 4, cost: 20000, from: 'harlem', desc: 'Hudson\'ın üstünden New Jersey\'ye. Batıdan akın akın ziyaretçi gelir.' },
];
/** Bridge index per tile, -1 elsewhere. */
export const BRIDGE_AT = new Int8Array(NN).fill(-1);
BRIDGES.forEach((br, i) => {
  const y = br.y;
  const [x0, x1] = br.id === 'gwb' ? [0, W(y) - 1] : [E(y) + 1, B(y) - 1];
  br.tiles = [];
  for (let x = x0; x <= x1; x++) {
    BRIDGE_AT[key(x, y)] = i;
    MAIN[key(x, y)] = 1;
    br.tiles.push(key(x, y));
  }
  br.mid = [(x0 + x1 + 1) / 2, y + 0.5];
});

// ------------------------------------------------------------ neighbourhoods
/**
 * Neighbourhoods, bought one by one. rect = [x0, y0, x1, y1] (inclusive); a
 * hood is the land in its rectangle that is not a main road. adj = hoods that
 * must be owned first (any of them); bridges = it is across the water and one
 * of these bridges must be open.
 */
export const HOODS = [
  { id: 'fidi', name: 'Financial District', icon: '🏦', rect: [0, 48, 63, 55], cost: 0, adj: [], desc: 'Adanın güney ucu: Battery, liman ve Wall Street. Her şey burada başlıyor.' },
  { id: 'tribeca', name: 'Tribeca', icon: '🎬', rect: [0, 42, 27, 46], cost: 2000, adj: ['fidi'], desc: 'Eski depolar, arnavut kaldırımlı sokaklar.' },
  { id: 'les', name: 'Chinatown & Lower East Side', icon: '🏮', rect: [29, 42, 63, 46], cost: 2500, adj: ['fidi'], desc: 'Göçmenlerin mahallesi: kalabalık pazarlar, efsane deli.' },
  { id: 'soho', name: 'SoHo', icon: '🛍️', rect: [0, 37, 27, 40], cost: 4000, adj: ['tribeca', 'noho'], desc: 'Dökme demir cepheler, butikler ve galeriler.' },
  { id: 'noho', name: 'NoHo & East Village', icon: '🎸', rect: [29, 37, 63, 40], cost: 4500, adj: ['les', 'soho'], desc: 'Punk kulüpleri, barlar, sanatçı stüdyoları.' },
  { id: 'village', name: 'Greenwich Village', icon: '🎭', rect: [0, 31, 27, 35], cost: 7000, adj: ['soho', 'flatiron'], desc: 'Washington Meydanı, caz ve şairlerin sokakları.' },
  { id: 'flatiron', name: 'Flatiron & Gramercy', icon: '📐', rect: [29, 31, 63, 35], cost: 8000, adj: ['noho', 'village'], desc: 'Ütü biçimli kule ve Madison Square.' },
  { id: 'chelsea', name: 'Chelsea', icon: '🖼️', rect: [0, 25, 27, 29], cost: 12000, adj: ['village', 'murray'], desc: 'Galeriler ve eski fabrikalardan dönüşen pazar.' },
  { id: 'murray', name: 'Murray Hill', icon: '🏢', rect: [29, 25, 63, 29], cost: 15000, adj: ['flatiron', 'chelsea'], desc: 'Empire State\'in gölgesinde.' },
  { id: 'midwest', name: 'Midtown & Times Square', icon: '🌃', rect: [0, 19, 27, 23], cost: 22000, adj: ['chelsea', 'mideast'], desc: 'Neon ışıklar, Broadway, Rockefeller ve Radio City.' },
  { id: 'mideast', name: 'Midtown East', icon: '🚉', rect: [29, 19, 63, 23], cost: 22000, adj: ['murray', 'midwest'], desc: 'Grand Central ve gökdelen ormanı.' },
  { id: 'uws', name: 'Upper West Side', icon: '🦕', rect: [0, 8, 22, 17], cost: 35000, adj: ['midwest', 'park'], desc: 'Müzeler, brownstone sokaklar, Hudson manzarası.' },
  { id: 'park', name: 'Central Park', icon: '🏞️', rect: [24, 8, 30, 17], cost: 40000, adj: ['midwest', 'mideast'], park: true, desc: 'Şehrin ortasında dev bir park: göl, çayırlar, ağaçlar. Bina yapılamaz ama çevresindeki her yer değerlenir.' },
  { id: 'ues', name: 'Upper East Side', icon: '🖼️', rect: [32, 8, 63, 17], cost: 40000, adj: ['mideast', 'park'], desc: 'Zarif apartmanlar ve büyük sanat müzesi.' },
  { id: 'harlem', name: 'Harlem', icon: '🎷', rect: [0, 3, 63, 6], cost: 50000, adj: ['uws', 'park', 'ues'], desc: 'Caz, gospel ve soul food.' },
  { id: 'brooklyn', name: 'Brooklyn', icon: '🌉', rect: [0, 41, 63, 63], cost: 40000, adj: [], bridges: ['brooklynBridge', 'manhattanBridge'], desc: 'Nehrin karşısı: DUMBO, odun fırını pizzacılar, Manhattan manzarası.' },
  { id: 'williamsburg', name: 'Williamsburg', icon: '🥩', rect: [0, 33, 63, 39], cost: 35000, adj: [], bridges: ['williamsburgBridge'], desc: 'Eski fabrikalar, hipster kafeler, efsane biftekevi.' },
  { id: 'queens', name: 'Queens', icon: '🌐', rect: [0, 13, 63, 31], cost: 50000, adj: [], bridges: ['queensboro'], desc: 'Dünyanın her yerinden insanlar ve dev çelik küre.' },
  { id: 'liberty', name: 'Liberty Island', icon: '🗽', rect: [0, 57, 63, 63], cost: 15000, adj: ['fidi'], island: true, desc: 'Limandaki küçük ada. Vapurla gidilir; Özgürlük Heykeli burada.' },
];
export const START_HOOD = 0;
export const hoodIndex = Object.fromEntries(HOODS.map((h, i) => [h.id, i]));
export const bridgeIndex = Object.fromEntries(BRIDGES.map((b, i) => [b.id, i]));

/** Hood index per tile, -1 for water, main roads and land nobody can buy. */
export const HOOD_AT = new Int8Array(NN).fill(-1);
HOODS.forEach((h, i) => {
  const [x0, y0, x1, y1] = h.rect;
  const want = h.island ? T_LIBERTY : i >= hoodIndex.brooklyn && i <= hoodIndex.queens ? T_BOROUGH : T_MANHATTAN;
  h.tiles = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const k = key(x, y);
      if (TERRAIN[k] !== want || MAIN[k] || HOOD_AT[k] >= 0) continue;
      HOOD_AT[k] = i;
      h.tiles.push(k);
    }
  }
  const cx = h.tiles.reduce((s, k) => s + (k % N), 0) / h.tiles.length;
  const cy = h.tiles.reduce((s, k) => s + Math.floor(k / N), 0) / h.tiles.length;
  h.center = [cx + 0.5, cy + 0.5];
});
// Which hood a bridge starts from, and the hoods across each bridge.
for (const br of BRIDGES) br.fromHood = hoodIndex[br.from];

/**
 * Which neighbourhoods each main-road tile belongs to: the nearest ones. The
 * road appears once any of them is bought (bridges: once the bridge is).
 */
export const MAIN_HOODS = new Array(NN).fill(null);
for (let k = 0; k < NN; k++) {
  if (!MAIN[k] || BRIDGE_AT[k] >= 0) continue;
  const x = k % N;
  const y = Math.floor(k / N);
  for (let r = 1; r <= 6 && !MAIN_HOODS[k]; r++) {
    const found = new Set();
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && inside(x + dx, y + dy) && HOOD_AT[key(x + dx, y + dy)] >= 0) found.add(HOOD_AT[key(x + dx, y + dy)]);
    if (found.size) MAIN_HOODS[k] = [...found];
  }
}

/** Where the drivers' routes are measured from: a main road in the starting hood. */
export const HUB = key(24, 47);

// -------------------------------------------------------------------- sites
/**
 * Famous places stand where they really are. They are locked until the
 * player opens them (pays), and nothing else can be built on their spot.
 */
export const SITES = [
  { type: 'bull', hood: 'fidi', at: [29, 51] },
  { type: 'deli', hood: 'les', at: [32, 42] },
  { type: 'bistro', hood: 'soho', at: [24, 37] },
  { type: 'cupcake', hood: 'village', at: [21, 33] },
  { type: 'arch', hood: 'village', at: [25, 32] },
  { type: 'flatiron', hood: 'flatiron', at: [29, 31] },
  { type: 'market', hood: 'chelsea', at: [22, 25] },
  { type: 'empire', hood: 'murray', at: [31, 26] },
  { type: 'halal', hood: 'midwest', at: [22, 19] },
  { type: 'timessq', hood: 'midwest', at: [25, 19] },
  { type: 'radiocity', hood: 'midwest', at: [21, 21] },
  { type: 'rockefeller', hood: 'midwest', at: [25, 22] },
  { type: 'grandcentral', hood: 'mideast', at: [30, 20] },
  { type: 'museum', hood: 'uws', at: [21, 12] },
  { type: 'met', hood: 'ues', at: [32, 12] },
  { type: 'jazz', hood: 'harlem', at: [27, 3] },
  { type: 'pizza', hood: 'brooklyn', at: [42, 51] },
  { type: 'steakhouse', hood: 'williamsburg', at: [43, 34] },
  { type: 'globe', hood: 'queens', at: [47, 24] },
  { type: 'statue', hood: 'liberty', at: [13, 58] },
];
/** Site index per tile it covers, -1 elsewhere. */
export const SITE_AT = new Int8Array(NN).fill(-1);
{
  const touchesRoad = (x, y, s) => {
    for (let i = -1; i <= s; i++) {
      for (const [ax, ay] of [[x + i, y - 1], [x + i, y + s], [x - 1, y + i], [x + s, y + i]]) if (inside(ax, ay) && MAIN[key(ax, ay)] && i >= 0 && i < s) return true;
    }
    return false;
  };
  SITES.forEach((site, i) => {
    const d = BUILD[site.type];
    const s = d.size || 1;
    const h = hoodIndex[site.hood];
    const fits = (x, y) => {
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) if (!inside(x + dx, y + dy) || HOOD_AT[key(x + dx, y + dy)] !== h || SITE_AT[key(x + dx, y + dy)] >= 0) return false;
      return d.cat !== 'shop' || touchesRoad(x, y, s);
    };
    // The spot asked for, or the nearest one that fits (shops need a main road at the door).
    let best = null;
    for (let r = 0; r < 12 && !best; r++) {
      for (let dy = -r; dy <= r && !best; dy++) {
        for (let dx = -r; dx <= r && !best; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (fits(site.at[0] + dx, site.at[1] + dy)) best = [site.at[0] + dx, site.at[1] + dy];
        }
      }
    }
    if (!best) throw new Error(`No room for ${site.type}`);
    site.x = best[0];
    site.y = best[1];
    site.size = s;
    site.hoodIndex = h;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) SITE_AT[key(site.x + dx, site.y + dy)] = i;
  });
}
