// Plays Manhattan Lord headlessly with a simple greedy player and prints each day.
// usage: node tools/town-test.js [days] [idle|nofix]
import { World, tk } from '../js/town/world.js';
import { describe } from '../js/town/issues.js';
import { BUILD, N, QUESTS, TOWN_LEVELS } from '../js/town/data.js';
import { HOODS, BRIDGES, SITES, MAIN, HUB } from '../js/town/nyc.js';

const days = Number(process.argv[2] || 8);
const idle = process.argv[3] === 'idle';
const fixIssues = process.argv[3] !== 'nofix';
const w = new World();
const t0 = Date.now();
let lastDay = 1;
let maxCars = 0;
let fullSkips = 0;

const hx = HUB % N;
const hy = Math.floor(HUB / N);
/** A free spot on owned land: next to an open main road if `byRoad`, nearest the hub first. */
function freeSpot(type, byRoad = true) {
  const s = BUILD[type].size || 1;
  const spots = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (w.canPlace(type, x, y)) continue;
    let road = false;
    for (let i = -1; i <= s; i++) for (const [ax, ay] of [[x + i, y - 1], [x + i, y + s], [x - 1, y + i], [x + s, y + i]]) if (w.roadAt(ax, ay) && MAIN[tk(ax, ay)]) road = true;
    if (byRoad && !road) continue;
    if (!byRoad && road) continue;
    spots.push([x, y, Math.abs(x - hx) + Math.abs(y - hy)]);
  }
  spots.sort((a, b) => a[2] - b[2]);
  return spots[0] ? [spots[0][0], spots[0][1]] : null;
}

function player() {
  // Press the complaint cards' fix button when affordable.
  for (const i of fixIssues ? w.issues : []) {
    const fix = describe(w, i).fix;
    if (fix && w.money > fix.cost + 100) return fix.run(w);
  }
  const shops = [...w.buildings.values()].filter((b) => BUILD[b.type].cat === 'shop');
  // Power: a rooftop unit on everything that needs it, solar once affordable.
  for (const b of w.buildings.values()) {
    if (!b.canHaveRoof || b.roof || !b.powerNeed && !(BUILD[b.type].levels?.[b.level]?.power)) continue;
    const unit = w.money > 1500 ? 'roofSolar' : 'roofGenerator';
    if (w.money > BUILD[unit].cost + 50) return w.installRoof(b.id, unit);
  }
  // Big buildings: a plant wired to them with a line along their edge.
  const short = [...w.buildings.values()].filter((b) => b.powerNeed && b.powerRatio < 1);
  if (short.length && w.level >= 2) {
    let plant = [...w.buildings.values()].find((b) => b.type === 'plant');
    if (!plant && w.money > w.costOf('plant') + 500) {
      const sp = freeSpot('plant', false);
      if (sp) return w.build('plant', ...sp);
    }
    if (plant && w.money > 2000) {
      // Line from the plant's left edge along column plant.x to each short building's left edge.
      for (const b of short) {
        const path = [];
        const [x0, y0] = [plant.x, plant.y];
        const [x1, y1] = [b.x, b.y];
        for (let y = Math.min(y0, y1); y < Math.max(y0, y1); y++) path.push({ o: 'v', a: x0, b: y });
        for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) path.push({ o: 'h', a: x, b: y1 });
        let built = 0;
        for (const e of path) if (!w.lines.has(e) && !w.buildLine(e)) built++;
        if (built) return;
      }
    }
  }
  // Cheapest upgrade or restoration first.
  const opts = [];
  for (const b of shops) {
    const next = BUILD[b.type].levels[b.level];
    if (next) opts.push({ cost: next.cost, go: () => w.upgradeBuilding(b.id) });
  }
  // A new shop by the main road: the cheapest type unlocked, one of each.
  const fresh = Object.keys(BUILD).filter((t) => BUILD[t].cat === 'shop' && BUILD[t].req <= w.level && !w.count(t));
  fresh.sort((a, b) => w.costOf(a) - w.costOf(b));
  if (fresh[0]) opts.push({ cost: w.costOf(fresh[0]), go: () => { const sp = freeSpot(fresh[0]); if (sp) w.build(fresh[0], ...sp); } });
  for (const b of w.buildings.values()) {
    if (b.type !== 'ruin' || !w.owns(b.x, b.y)) continue;
    const types = Object.keys(BUILD).filter((t) => BUILD[t].cat === 'shop' && BUILD[t].req <= w.level && t !== 'coffee');
    const t = types[types.length - 1];
    if (t) opts.push({ cost: w.costOf(t, true), go: () => w.restore(b.id, t) });
  }
  for (let k = 0; k < N * N; k++) {
    if (!MAIN[k]) continue;
    const [x, y] = [k % N, Math.floor(k / N)];
    const l = w.roadAt(x, y);
    if (l && l < 3 && (l === 1 || w.level >= 2)) opts.push({ cost: w.roadUpgradeCost(x, y) * 10 + (Math.abs(x - hx) + Math.abs(y - hy)) * 20, go: () => w.upgradeRoad(x, y) });
  }
  if (w.level >= 3 && w.count('tower') < 3) opts.push({ cost: 20000, go: () => w.build('tower', ...(freeSpot('tower') || [0, 0])) });
  if (w.level >= 1) opts.push({ cost: 3000, go: () => { const t = w.level >= 2 ? 'park' : 'fountain'; const sp = freeSpot(t, false); if (sp) w.build(t, ...sp); } });
  // Housing next to the shops: the biggest unlocked kind.
  const homes = Object.keys(BUILD).filter((t) => BUILD[t].cat === 'home' && BUILD[t].req <= w.level);
  const home = homes[homes.length - 1];
  if (home && shops.length >= 2) opts.push({ cost: w.costOf(home) * 1.2, go: () => { const sp = freeSpot(home); if (sp) w.build(home, ...sp); } });
  // Neighbourhoods, bridges and famous places: whatever is cheapest.
  HOODS.forEach((h, i) => {
    const err = w.canBuyHood(i);
    if (!err || err === 'Yeterli para yok') opts.push({ cost: h.cost * 0.8, go: () => w.buyHood(i) });
  });
  BRIDGES.forEach((br, i) => {
    const err = w.canBuyBridge(i);
    if (!err || err === 'Yeterli para yok') opts.push({ cost: br.cost * 1.5, go: () => w.buyBridge(i) });
  });
  SITES.forEach((site, i) => {
    const err = w.canOpenSite(i);
    if (!err || err === 'Yeterli para yok') opts.push({ cost: w.costOf(site.type) * 1.3, go: () => w.openSite(i) });
  });
  opts.sort((a, b) => a.cost - b.cost);
  // The cheapest option that actually does something (a full district has no free spot).
  for (const o of opts) {
    if (w.money <= o.cost) break;
    const before = w.money;
    o.go();
    if (w.money !== before) break;
  }
}

let tick = 0;
let opened = [];
let solved = [];
while (w.day <= days) {
  w.step(0.1);
  maxCars = Math.max(maxCars, w.cars.length);
  if (!idle && ++tick % 50 === 0) player();
  for (const e of w.events) {
    if (e.type === 'full') fullSkips++;
    if (e.type === 'issue') opened.push(e.title);
    if (e.type === 'solved') solved.push(e.title);
    if (e.type === 'day') {
      const l = e.last;
      console.log(
        `day ${e.day - 1}: visitors ${l.visitors} customers ${l.customers} income ${l.income} | money ${Math.round(w.money)} rep ${w.rep.toFixed(0)} fame ${w.fame.toFixed(1)} lvl ${TOWN_LEVELS[w.level].name} quest ${w.questIdx}/${QUESTS.length} gaveUp ${w.stats.gaveUp} power ${w.power.used}/${w.power.supply} maxCars ${maxCars} main ${w.mainTiles(1)} asphalt ${w.mainTiles(2)} premium ${w.mainTiles(3)} gates ${w.gates.length} bldgs ${w.buildings.size} hoods ${w.hoodsOwned()}/${HOODS.length} bridges ${w.bridgesOwned()} sites ${SITES.filter((_, i) => w.siteOpen(i)).length} pop ${w.population()} fullSkips ${fullSkips}`
      );
      console.log(`   score ${w.score.toFixed(0)} open [${w.issues.map((i) => i.key).join(' ')}] new ${opened.length} solved ${solved.length} ${solved.join(' | ')}`);
      if (process.env.DIAG) {
        const causes = {};
        for (const c of w.cars) if (c.v < 0.05) causes[(c.cause || 'none').split(':')[0]] = (causes[(c.cause || 'none').split(':')[0]] || 0) + 1;
        const lens = w.cars.map((c) => c.path.length);
        console.log('   stuck', JSON.stringify(causes), 'cars', w.cars.length, 'avgPath', (lens.reduce((a, b) => a + b, 0) / (lens.length || 1)).toFixed(1), 'rate', w.arrivalRate().toFixed(2), 'queue', w.queue, 'gates', w.gates.map((k) => `${k % N},${Math.floor(k / N)}`).join(' '));
      }
      opened = [];
      solved = [];
      maxCars = 0;
      fullSkips = 0;
    }
  }
  w.events.length = 0;
}
console.log(`${Date.now() - t0} ms`);
if (process.env.DBG) for (const b of w.buildings.values()) console.log(b.type, b.x, b.y, b.level, b.roof, "need", b.powerNeed, "ratio", b.powerRatio.toFixed(2), "reach", b.reachable, "val", b.value.toFixed(2), b.residents ?? "", b.entry ?? "");
