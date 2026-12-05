// Usage: node tools/scan.js '<base params json>' <param> <v1,v2,...> [seconds] [seeds]
// Averages key metrics over several random seeds for each value of <param>.
import { Simulation, PARAM_DEFAULTS } from '../js/model.js';
const base = JSON.parse(process.argv[2] || '{}');
const key = process.argv[3];
const values = (process.argv[4] || '').split(',').map(Number);
const T = Number(process.argv[5] || 900);
const n = Number(process.argv[6] || 4);
for (const v of values) {
  const agg = { served: 0, speed: 0, minSec: 0, delay: 0, lcPerMin: 0, queue: 0, missed: 0 };
  for (let seed = 1; seed <= n; seed++) {
    const s = new Simulation({ ...PARAM_DEFAULTS, ...base, [key]: v, seed });
    while (s.t < T) s.step(0.1);
    const m = s.summary(T / 2);
    m.minSec = Math.min(...s.sectionStats.map((x) => x.v));
    for (const k in agg) agg[k] += m[k] / n;
  }
  console.log(`${key}=${v}`.padEnd(22), Object.entries(agg).map(([k, x]) => `${k} ${x.toFixed(0)}`).join('  '));
}
