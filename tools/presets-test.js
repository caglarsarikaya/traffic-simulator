// Verifies that each preset behaves as its description promises.
import { readFileSync } from 'node:fs';
import { Simulation, PARAM_DEFAULTS } from '../js/model.js';
const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const PRESETS = eval(src.match(/const PRESETS = (\[[\s\S]*?\n\]);/)[1]);
const T = Number(process.argv[2] || 600);
const variants = [
  ...PRESETS.map((p) => [p.name, p.p]),
  ['busy + aggr 0.8', { ...PRESETS[1].p, aggressiveness: 0.8 }],
  ['busy + exit 0.4', { ...PRESETS[1].p, exitShare: 0.4 }],
  ['busy + exit .4 late .5', { ...PRESETS[1].p, exitShare: 0.4, lateShare: 0.5 }],
  ['chaos calm', { ...PRESETS[2].p, aggressiveness: 0.1 }],
  ['merge + lane', { ...PRESETS[3].p, lanes: 3 }],
  ['merge ramp 600', { ...PRESETS[3].p, rampDemand: 600 }],
  ['phantom var 0.1', { ...PRESETS[5].p, variability: 0.1 }],
  ['rush 4 lanes', { ...PRESETS[6].p, lanes: 4 }],
];
for (const [name, p] of variants) {
  const runs = [1, 2].map((seed) => {
    const sim = new Simulation({ ...PARAM_DEFAULTS, ...p, seed });
    while (sim.t < T) sim.step(0.1);
    const minSec = Math.min(...sim.sectionStats.map((s) => s.v));
    return { ...sim.summary(240), minSec };
  });
  const f = (k, d = 0) => runs.map((r) => r[k].toFixed(d)).join('/');
  console.log(name.padEnd(24), `served ${f('served')} of ${runs[0].demand.toFixed(0)}`, `spd ${f('speed')}`, `minSec ${f('minSec')}`, `delay ${f('delay')}`, `queue ${f('queue')}`, `lc ${f('lcPerMin')}`, `missed ${f('missed')}`);
}
