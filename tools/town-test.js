// Plays Ghost Town headlessly with a simple greedy player and prints each day.
// usage: node tools/town-test.js [days] [idle|nofix]
import { World, tk } from '../js/town/world.js';
import { describe } from '../js/town/issues.js';
import { BUILD, HY, N, QUESTS, TOWN_LEVELS } from '../js/town/data.js';

const days = Number(process.argv[2] || 8);
const idle = process.argv[3] === 'idle';
const fixIssues = process.argv[3] !== 'nofix';
const w = new World();
const t0 = Date.now();
let lastDay = 1;
let maxCars = 0;
let fullSkips = 0;

function freeSpot(type, rows) {
  for (const y of rows) for (let x = 1; x < N - 1; x++) if (!w.canPlace(type, x, y)) return [x, y];
  return null;
}

function player() {
  // Press the complaint cards' fix button when affordable.
  for (const i of fixIssues ? w.issues : []) {
    const fix = describe(w, i).fix;
    if (fix && w.money > fix.cost + 100) return fix.run(w);
  }
  const shops = [...w.buildings.values()].filter((b) => BUILD[b.type].cat === 'shop');
  // Power for the next upgrade too.
  const nextNeed = Math.max(0, ...shops.map((b) => (BUILD[b.type].levels[b.level]?.power || 0) - (w.lv(b).power || 0)));
  if (w.power.supply < w.power.demand + nextNeed + 2) {
    const plant = w.level >= 3 && w.money > 8100 ? 'plant' : w.level >= 2 && w.money > 2600 ? 'wind' : w.level >= 1 && w.money > 1300 ? 'solar' : 'generator';
    const spot = freeSpot(plant, [2, 3, 4, 5, 6, 26, 27]);
    if (spot && w.money > w.costOf(plant)) return w.build(plant, ...spot);
    if (w.money < 300) return;
  }
  // Cheapest upgrade or restoration first.
  const opts = [];
  for (const b of shops) {
    const next = BUILD[b.type].levels[b.level];
    if (next) opts.push({ cost: next.cost, go: () => w.upgradeBuilding(b.id) });
  }
  for (const b of w.buildings.values()) {
    if (b.type !== 'ruin') continue;
    const types = Object.keys(BUILD).filter((t) => BUILD[t].cat === 'shop' && BUILD[t].req <= w.level && t !== 'coffee');
    const t = types[types.length - 1];
    if (t) opts.push({ cost: w.costOf(t, true), go: () => w.restore(b.id, t) });
  }
  for (let x = 0; x < N; x++) {
    const l = w.roadAt(x, HY);
    if (l < 3 && (l === 1 || w.level >= 2)) opts.push({ cost: w.roadUpgradeCost(x, HY) * 4, go: () => w.upgradeRoad(x, HY) });
  }
  if (w.level >= 3 && w.count('tower') < 3) opts.push({ cost: 20000, go: () => w.build('tower', ...(freeSpot('tower', [20, 21, 22]) || [0, 0])) });
  if (w.level >= 1) opts.push({ cost: 3000, go: () => { const t = w.level >= 3 ? 'statue' : w.level >= 2 ? 'park' : 'fountain'; const sp = freeSpot(t, [18, 19, 11, 12]); if (sp) w.build(t, ...sp); } });
  opts.sort((a, b) => a.cost - b.cost);
  if (opts[0] && w.money > opts[0].cost) opts[0].go();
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
        `day ${e.day - 1}: visitors ${l.visitors} customers ${l.customers} income ${l.income} | money ${Math.round(w.money)} rep ${w.rep.toFixed(0)} fame ${w.fame.toFixed(1)} lvl ${TOWN_LEVELS[w.level].name} quest ${w.questIdx}/${QUESTS.length} gaveUp ${w.stats.gaveUp} power ${w.power.used}/${w.power.supply} maxCars ${maxCars} hw asphalt ${w.highwayTiles(2)} premium ${w.highwayTiles(3)} bldgs ${w.buildings.size} fullSkips ${fullSkips}`
      );
      console.log(`   score ${w.score.toFixed(0)} open [${w.issues.map((i) => i.key).join(' ')}] new ${opened.length} solved ${solved.length} ${solved.join(' | ')}`);
      opened = [];
      solved = [];
      maxCars = 0;
      fullSkips = 0;
    }
  }
  w.events.length = 0;
}
console.log(`${Date.now() - t0} ms`);
