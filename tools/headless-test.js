// Runs scenarios without a browser and prints key metrics.
import { Simulation, capacityPerLane, PARAM_DEFAULTS } from '../js/model.js';

const scenarios = JSON.parse(process.argv[2] || 'null') || [
  { name: 'default', p: {} },
  { name: 'light 3 lanes', p: { mainDemand: 2500, rampDemand: 300 } },
  { name: 'heavy 3 lanes', p: { mainDemand: 5200, rampDemand: 600, exitShare: 0.3 } },
  { name: 'heavy, calm drivers', p: { mainDemand: 5200, rampDemand: 600, exitShare: 0.3, aggressiveness: 0, lateShare: 0 } },
  { name: 'heavy, aggressive', p: { mainDemand: 5200, rampDemand: 600, exitShare: 0.3, aggressiveness: 0.9, lateShare: 0.6 } },
  { name: 'heavy 4 lanes', p: { lanes: 4, mainDemand: 5200, rampDemand: 600, exitShare: 0.3 } },
];
const T = Number(process.argv[3] || 600);
console.log('cap/lane', capacityPerLane(PARAM_DEFAULTS).toFixed(0));
for (const sc of scenarios) {
  const sim = new Simulation(sc.p);
  const t0 = Date.now();
  while (sim.t < T) sim.step(0.1);
  const s = sim.summary(180);
  console.log(
    sc.name.padEnd(24),
    `served ${s.served.toFixed(0)}/${s.demand.toFixed(0)}`,
    `speed ${s.speed.toFixed(0)}`,
    `trip ${s.tripSpeed.toFixed(0)}`,
    `delay ${s.delay.toFixed(0)}s`,
    `queue ${s.queue}`,
    `lc/min ${s.lcPerMin.toFixed(0)}`,
    `missed ${s.missed}`,
    `cars ${sim.vehicles.length}`,
    `${Date.now() - t0}ms`
  );
}
