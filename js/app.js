import { Simulation, PARAM_DEFAULTS, maxRampEvents, levelOfService } from './model.js';
import { RoadView, speedGradientCSS, EXIT_COLORS } from './render.js';
import { LineChart, SpaceTimeChart, FundamentalChart } from './charts.js';

const DT = 0.1; // simulation step, seconds

// ------------------------------------------------------------ settings UI
const pct = (v) => `${Math.round(v * 100)}%`;
const CONTROLS = [
  {
    group: 'Road',
    items: [
      { key: 'lanes', label: 'Lanes', type: 'stepper', min: 1, max: 6 },
      { key: 'onRamps', label: 'Entrances (on-ramps)', type: 'stepper', min: 0, max: 4 },
      { key: 'offRamps', label: 'Exits (off-ramps)', type: 'stepper', min: 0, max: 4 },
      { key: 'lengthKm', label: 'Road length', min: 1, max: 6, step: 0.5, fmt: (v) => `${v.toFixed(1)} km`, desc: 'Changing the length restarts the simulation.' },
      { key: 'speedLimit', label: 'Speed limit', min: 60, max: 140, step: 10, fmt: (v) => `${v} km/h` },
    ],
  },
  {
    group: 'Traffic demand',
    items: [
      { key: 'mainDemand', label: 'Highway inflow', min: 0, max: 9000, step: 100, fmt: (v) => `${v.toLocaleString()} veh/h`, desc: 'Cars arriving at the start of the highway, all lanes together. One lane carries about 2,000 veh/h at most.' },
      { key: 'rampDemand', label: 'Inflow per entrance', min: 0, max: 2000, step: 50, fmt: (v) => `${v.toLocaleString()} veh/h` },
    ],
  },
  {
    group: 'Drivers',
    items: [
      { key: 'exitShare', label: 'Want to exit', min: 0, max: 0.8, step: 0.05, fmt: pct, desc: 'Share of drivers heading for one of the exits. They must work their way to the right lane.' },
      { key: 'lateShare', label: 'Decide at the last moment', min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Share of exiting drivers who only notice their exit a few hundred metres before it.' },
      { key: 'aggressiveness', label: 'Lane-change aggressiveness', min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Low: polite drivers who need big gaps. High: weaving drivers who cut in and force others to brake.' },
      { key: 'truckShare', label: 'Trucks', min: 0, max: 0.4, step: 0.02, fmt: pct, desc: 'Slower (max 90 km/h), longer, and kept out of the leftmost lane on 3+ lane roads.' },
      { key: 'variability', label: 'Driver randomness', min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Differences between drivers plus random speed wobbles that can grow into "phantom" jams.' },
    ],
  },
];

const PRESETS = [
  {
    id: 'free', em: '🟢', name: 'Free flow',
    tip: 'Light traffic: everyone cruises. Try sliding <b>Highway inflow</b> up step by step and find where it breaks.',
    p: { lanes: 3, lengthKm: 3, onRamps: 2, offRamps: 2, mainDemand: 2400, rampDemand: 300, exitShare: 0.2, lateShare: 0.1, aggressiveness: 0.3, speedLimit: 120, truckShare: 0.08, variability: 0.4 },
  },
  {
    id: 'busy', em: '🟡', name: 'Busy but flowing',
    tip: 'Dense traffic that still flows, because drivers are calm and few need to change lanes. Now nudge <b>Want to exit</b> from 10% to 30% (more lane changes, same number of cars) and watch red waves appear in the space–time diagram.',
    p: { lanes: 3, lengthKm: 3, onRamps: 1, offRamps: 1, mainDemand: 4400, rampDemand: 300, exitShare: 0.1, lateShare: 0, aggressiveness: 0.1, speedLimit: 120, truckShare: 0.04, variability: 0.25 },
  },
  {
    id: 'chaos', em: '🔀', name: 'Lane-change chaos',
    tip: 'Same road and the same number of cars as <i>Busy but flowing</i>, but 40% need to cross lanes to the exit and half of them decide late. Which knob brings the flow back? Try fewer late deciders, or more assertive (aggressive) lane changing: the result may surprise you.',
    p: { lanes: 3, lengthKm: 3, onRamps: 1, offRamps: 1, mainDemand: 4400, rampDemand: 300, exitShare: 0.4, lateShare: 0.5, aggressiveness: 0.15, speedLimit: 120, truckShare: 0.04, variability: 0.25 },
  },
  {
    id: 'merge', em: '🔻', name: 'Merge bottleneck',
    tip: 'A busy entrance on a 2-lane road: the merge is the bottleneck and the jam grows <i>upstream</i>. Record a result, then try <b>+1 lane</b>, or a lower entrance inflow (ramp metering!).',
    p: { lanes: 2, lengthKm: 3, onRamps: 1, offRamps: 0, mainDemand: 3000, rampDemand: 1000, exitShare: 0, lateShare: 0, aggressiveness: 0.35, speedLimit: 120, truckShare: 0.08, variability: 0.4 },
  },
  {
    id: 'exit', em: '↘️', name: 'Exit rush',
    tip: 'Half the drivers want to leave, many decide late. Watch the right lane clog before each exit. Does adding a lane help as much as you would think?',
    p: { lanes: 3, lengthKm: 4, onRamps: 2, offRamps: 3, mainDemand: 4400, rampDemand: 500, exitShare: 0.5, lateShare: 0.4, aggressiveness: 0.5, speedLimit: 120, truckShare: 0.08, variability: 0.4 },
  },
  {
    id: 'phantom', em: '👻', name: 'Phantom jam',
    tip: 'One lane, no ramps, no crash, and still jams appear out of nowhere and travel backwards. Lower <b>Driver randomness</b> to see them disappear.',
    p: { lanes: 1, lengthKm: 5, onRamps: 0, offRamps: 0, mainDemand: 1900, rampDemand: 0, exitShare: 0, lateShare: 0, aggressiveness: 0.3, speedLimit: 120, truckShare: 0.1, variability: 0.8 },
  },
  {
    id: 'rush', em: '🚨', name: 'Rush hour',
    tip: 'Demand is higher than the road can carry. Watch the waiting counters grow. What fixes it: more lanes, fewer entrances, or less demand?',
    p: { lanes: 3, lengthKm: 4, onRamps: 3, offRamps: 2, mainDemand: 5000, rampDemand: 700, exitShare: 0.3, lateShare: 0.2, aggressiveness: 0.5, speedLimit: 120, truckShare: 0.1, variability: 0.4 },
  },
];

// ------------------------------------------------------------ state
const $ = (id) => document.getElementById(id);
let sim = new Simulation(readHashParams() || PRESETS[1].p);
let running = true;
let speed = 1;
let lastChangeT = 0;
let activePreset = readHashParams() ? null : 'busy';
const view = new RoadView($('road'), sim);

const tipOf = (canvas) => canvas.parentElement.querySelector('.tooltip');
const charts = {
  st: new SpaceTimeChart($('chartST'), tipOf($('chartST'))),
  flow: new LineChart($('chartFlow'), tipOf($('chartFlow')), {
    unit: 'veh/h',
    minMax: 1000,
    series: [
      { key: 'served', label: 'Served', color: '#338ced', unit: 'veh/h' },
      { key: 'demand', label: 'Demand', color: '#c9d1d9', dash: [4, 4], unit: 'veh/h' },
    ],
  }),
  speed: new LineChart($('chartSpeed'), tipOf($('chartSpeed')), {
    unit: 'km/h',
    minMax: 60,
    series: [{ key: 'speed', label: 'Avg speed', color: '#00a888', unit: 'km/h' }],
  }),
  fd: new FundamentalChart($('chartFD'), tipOf($('chartFD'))),
};

// ------------------------------------------------------------ controls
const ctlRefs = {};

function buildControls() {
  const root = $('controls');
  root.innerHTML = '';
  for (const g of CONTROLS) {
    const sec = document.createElement('div');
    sec.className = 'group';
    sec.innerHTML = `<h2>${g.group}</h2>`;
    for (const it of g.items) {
      const el = document.createElement('div');
      el.className = 'ctl';
      if (it.type === 'stepper') {
        el.innerHTML = `<div class="stepper"><span class="label">${it.label}</span><span class="box"><button type="button" aria-label="Fewer ${it.label}">−</button><output></output><button type="button" aria-label="More ${it.label}">+</button></span></div><div class="note" hidden></div>`;
        const [minus, plus] = el.querySelectorAll('button');
        minus.addEventListener('click', () => changeParam(it.key, sim.p[it.key] - 1));
        plus.addEventListener('click', () => changeParam(it.key, sim.p[it.key] + 1));
        ctlRefs[it.key] = { it, out: el.querySelector('output'), minus, plus, note: el.querySelector('.note') };
      } else {
        const id = `ctl-${it.key}`;
        el.innerHTML = `<div class="row"><label for="${id}">${it.label}</label><output></output></div><input id="${id}" type="range" min="${it.min}" max="${it.max}" step="${it.step}">${it.desc ? `<div class="desc">${it.desc}</div>` : ''}`;
        const input = el.querySelector('input');
        const out = el.querySelector('output');
        input.addEventListener('input', () => {
          const v = Number(input.value);
          out.textContent = it.fmt(v);
          if (it.key === 'lengthKm') return; // applied on release
          changeParam(it.key, v);
        });
        input.addEventListener('change', () => {
          if (it.key === 'lengthKm') changeParam(it.key, Number(input.value));
        });
        ctlRefs[it.key] = { it, input, out };
      }
      sec.appendChild(el);
    }
    root.appendChild(sec);
  }
}

function syncControls() {
  const maxE = maxRampEvents(sim.p.lengthKm);
  for (const [key, ref] of Object.entries(ctlRefs)) {
    const v = sim.p[key];
    if (ref.it.type === 'stepper') {
      ref.out.textContent = v;
      let max = ref.it.max;
      if (key === 'onRamps') max = Math.min(max, maxE - sim.p.offRamps);
      if (key === 'offRamps') max = Math.min(max, maxE - sim.p.onRamps);
      ref.minus.disabled = v <= ref.it.min;
      ref.plus.disabled = v >= max;
      const limited = (key === 'onRamps' || key === 'offRamps') && v < ref.it.max && v >= max;
      ref.note.hidden = !limited;
      ref.note.textContent = limited ? `Road too short for more ramps. Make it longer.` : '';
    } else {
      ref.input.value = v;
      ref.out.textContent = ref.it.fmt(v);
    }
  }
  document.querySelectorAll('.preset').forEach((b) => b.classList.toggle('on', b.dataset.id === activePreset));
  const pr = PRESETS.find((p) => p.id === activePreset);
  $('presetTip').hidden = !pr;
  if (pr) $('presetTip').innerHTML = `💡 ${pr.tip}`;
  $('legendMax').textContent = `${sim.p.speedLimit} km/h`;
}

function changeParam(key, value) {
  const ref = ctlRefs[key];
  if (ref?.it.type === 'stepper') {
    value = Math.max(ref.it.min, Math.min(ref.it.max, value));
    const maxE = maxRampEvents(sim.p.lengthKm);
    if (key === 'onRamps') value = Math.min(value, maxE - sim.p.offRamps);
    if (key === 'offRamps') value = Math.min(value, maxE - sim.p.onRamps);
  }
  if (sim.p[key] === value) return syncControls();
  if (key === 'lengthKm') {
    // keep ramp counts within what fits
    const maxE = maxRampEvents(value);
    sim.p.offRamps = Math.min(sim.p.offRamps, Math.max(0, maxE - Math.min(sim.p.onRamps, maxE)));
    sim.p.onRamps = Math.min(sim.p.onRamps, maxE - sim.p.offRamps);
  }
  sim.setParam(key, value);
  lastChangeT = sim.t;
  activePreset = null;
  view.invalidate();
  syncControls();
  writeHash();
  refreshPanels(true);
}

function loadPreset(pr) {
  sim = new Simulation({ ...PARAM_DEFAULTS, ...pr.p });
  view.sim = sim;
  view.invalidate();
  lastChangeT = 0;
  activePreset = pr.id;
  syncControls();
  writeHash();
  refreshPanels(true);
  if (!running) togglePlay();
}

function buildPresets() {
  const root = $('presets');
  for (const pr of PRESETS) {
    const b = document.createElement('button');
    b.className = 'preset';
    b.dataset.id = pr.id;
    b.innerHTML = `<span class="em">${pr.em}</span>${pr.name}`;
    b.addEventListener('click', () => loadPreset(pr));
    root.appendChild(b);
  }
}

// ------------------------------------------------------------ URL sharing
function writeHash() {
  const keys = Object.keys(PARAM_DEFAULTS).filter((k) => k !== 'seed');
  const q = keys.map((k) => `${k}=${sim.p[k]}`).join('&');
  history.replaceState(null, '', `#${q}`);
}

function readHashParams() {
  if (!location.hash || location.hash.length < 3) return null;
  const out = {};
  for (const part of location.hash.slice(1).split('&')) {
    const [k, v] = part.split('=');
    if (k in PARAM_DEFAULTS && v !== undefined && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return Object.keys(out).length ? { ...PARAM_DEFAULTS, ...out } : null;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2600);
}

// ------------------------------------------------------------ live panels
function kpi(label, value, unit, sub, alert) {
  return `<div class="kpi${alert ? ' alert' : ''}"><div class="label">${label}</div><div class="value">${value}<small>${unit}</small></div><div class="sub">${sub}</div></div>`;
}

function trafficState() {
  const h = sim.latest();
  if (!h) return { cls: 'good', title: 'Starting…', why: '' };
  const limit = sim.p.speedLimit;
  let worst = null;
  sim.sectionStats.forEach((s, i) => {
    if (!worst || s.v < worst.v) worst = { ...s, i };
  });
  const queueGrowing = (() => {
    const hs = sim.history;
    if (hs.length < 30) return h.queue > 30;
    return h.queue > 20 && h.queue >= hs[hs.length - 30].queue;
  })();
  const worstSpeed = worst ? worst.v : limit;
  const secName = worst ? sectionName(worst.i) : '';
  if (worstSpeed < limit * 0.35 || (queueGrowing && h.queue > 60)) {
    return { cls: 'bad', title: 'Jammed', why: queueGrowing ? `Demand exceeds what the road can carry: ${h.queue} cars waiting to enter.` : `Stop-and-go around ${secName}.` };
  }
  if (worstSpeed < limit * 0.65 || queueGrowing) {
    return { cls: 'warn', title: 'Heavy / unstable', why: queueGrowing ? 'Entry queues are building up.' : `Slow traffic around ${secName}.` };
  }
  return { cls: 'good', title: 'Flowing', why: 'Traffic moves close to the desired speed.' };
}

function sectionName(i) {
  const s = sim.sections[i];
  const a = s.startSeg ? (s.startSeg.type === 'on' ? `IN ${s.startSeg.num}` : `OUT ${s.startSeg.num}`) : 'start';
  const b = s.endSeg ? (s.endSeg.type === 'on' ? `IN ${s.endSeg.num}` : `OUT ${s.endSeg.num}`) : 'end';
  return `${a} → ${b}`;
}

function renderKPIs() {
  const h = sim.latest();
  const st = trafficState();
  $('status').className = `status ${st.cls}`;
  $('status').innerHTML = `<span class="dot"></span><b>${st.title}</b><span class="why">${st.why}</span>`;
  if (!h) {
    $('kpis').innerHTML = '';
    return;
  }
  const worstK = Math.max(0, ...sim.sectionStats.map((s) => s.k));
  const los = levelOfService(worstK);
  const ramps = sim.rampQueues.reduce((a, b) => a + b, 0);
  $('kpis').innerHTML = [
    kpi('Throughput', Math.round(h.served).toLocaleString(), 'veh/h', `demand ${Math.round(h.demand).toLocaleString()}`, h.served < h.demand * 0.85 && sim.t > 90),
    kpi('Average speed', Math.round(h.speed), 'km/h', `limit ${sim.p.speedLimit}`, h.speed < sim.p.speedLimit * 0.4),
    kpi('Delay per trip', Math.round(h.delay), 's', 'vs. driving at the limit', h.delay > 60),
    kpi('Cars on road', h.onRoad, '', `${h.density.toFixed(1)} veh/km/lane`, false),
    kpi('Waiting to enter', h.queue, '', `highway ${sim.mainQueue} · ramps ${ramps}`, h.queue > 20),
    kpi('Lane changes', Math.round(h.lcPerMin), '/min', `${sim.counts.laneChanges.toLocaleString()} total`, false),
    kpi('Missed exits', sim.counts.missed, '', `${sim.counts.exited.toLocaleString()} exited`, false),
    kpi('Worst LOS', `<span class="los los-${los}">${los}</span>`, '', `${Math.round(worstK)} veh/km/lane`, los === 'F'),
  ].join('');
}

function renderSections() {
  const rows = sim.sections.map((s, i) => {
    const st = sim.sectionStats[i];
    const vc = s.demand / s.cap;
    const vcCol = vc > 1 ? '#f85149' : vc > 0.85 ? '#d29922' : '#3fb950';
    const los = levelOfService(st.k);
    const measured = st.q * sim.p.lanes;
    return `<tr>
      <td>${sectionName(i).replace(/IN (\d)/g, '<span class="in">IN $1</span>').replace(/OUT (\d)/g, '<span class="out">OUT $1</span>')}</td>
      <td class="num">${(s.a / 1000).toFixed(2)}–${(s.b / 1000).toFixed(2)} km</td>
      <td class="num">${Math.round(s.demand).toLocaleString()}</td>
      <td class="num">${Math.round(s.cap).toLocaleString()}</td>
      <td><span class="bar"><i style="width:${Math.min(100, vc * 100)}%;background:${vcCol}"></i></span>${Math.round(vc * 100)}%</td>
      <td class="num">${Math.round(measured).toLocaleString()}</td>
      <td class="num">${Math.round(st.v)}</td>
      <td class="num">${st.k.toFixed(1)}</td>
      <td><span class="los los-${los}">${los}</span></td>
    </tr>`;
  });
  $('sectionsTable').innerHTML = `<thead><tr>
    <th>Section</th><th class="num">Where</th><th class="num">Demand veh/h</th><th class="num">Capacity veh/h</th><th>Load (demand/capacity)</th>
    <th class="num">Measured flow</th><th class="num">Speed km/h</th><th class="num">Density</th><th>LOS</th></tr></thead><tbody>${rows.join('')}</tbody>`;
}

function renderLegend() {
  const dest = view.colorMode === 'dest';
  $('legendSpeed').hidden = dest;
  $('legendDest').hidden = !dest;
  if (dest) {
    const exits = sim.geo.segs.filter((s) => s.type === 'off');
    $('legendDest').innerHTML =
      `<span><i style="background:#aab3c0"></i>through traffic</span>` +
      exits.map((s) => `<span><i style="background:${EXIT_COLORS[(s.num - 1) % EXIT_COLORS.length]}"></i>to OUT ${s.num}</span>`).join('');
  }
}

let lastPanel = 0;
function refreshPanels(force) {
  const now = performance.now();
  if (!force && now - lastPanel < 450) return;
  lastPanel = now;
  renderKPIs();
  renderSections();
  renderLegend();
  charts.flow.setData(sim.history);
  charts.speed.setData(sim.history);
  charts.st.setSim(sim);
  charts.fd.setSim(sim);
  renderMeasuring();
}

// ------------------------------------------------------------ experiments
const EXP_KEY = 'hfl-experiments-v1';
let experiments = [];
try {
  experiments = JSON.parse(localStorage.getItem(EXP_KEY) || '[]');
} catch {
  experiments = [];
}

function measureWindow() {
  return Math.min(180, sim.t - lastChangeT);
}

function renderMeasuring() {
  const w = measureWindow();
  const el = $('measuring');
  if (w < 60) el.innerHTML = `⏳ Settling after your last change: ${Math.floor(w)} s (wait at least 60 s, 120 s+ is better)`;
  else el.innerHTML = `✅ Averaging the last ${Math.floor(w)} s`;
}

function recordExperiment() {
  const w = measureWindow();
  if (w < 20) return toast('Let it run a bit longer first (at least 20 simulated seconds).');
  const s = sim.summary(w);
  const p = sim.p;
  experiments.push({
    lanes: p.lanes, on: sim.geo.nOn, off: sim.geo.nOff, main: p.mainDemand, ramp: p.rampDemand,
    exit: p.exitShare, late: p.lateShare, aggr: p.aggressiveness,
    served: s.served, demand: s.demand, speed: s.speed, delay: s.delay, queue: s.queue, window: Math.round(w),
  });
  localStorage.setItem(EXP_KEY, JSON.stringify(experiments));
  renderExperiments();
  toast(`Recorded (averaged over ${Math.round(w)} s)`);
}

function renderExperiments() {
  const t = $('expTable');
  if (!experiments.length) {
    t.innerHTML = `<tbody><tr><td class="empty">No results yet. Press <b>Record result</b> once the traffic has settled.</td></tr></tbody>`;
    return;
  }
  const bestDelay = Math.min(...experiments.map((e) => e.delay));
  const worstDelay = Math.max(...experiments.map((e) => e.delay));
  const rows = experiments.map((e, i) => {
    const cls = experiments.length > 1 ? (e.delay === bestDelay ? 'best' : e.delay === worstDelay ? 'worst' : '') : '';
    return `<tr>
      <td>#${i + 1}</td>
      <td>${e.lanes} lanes · <span class="in">${e.on} in</span> / <span class="out">${e.off} out</span></td>
      <td class="num">${e.main.toLocaleString()} + ${e.on}×${e.ramp}</td>
      <td class="num">${pct(e.exit)} / ${pct(e.late)} / ${pct(e.aggr)}</td>
      <td class="num">${Math.round(e.served).toLocaleString()} / ${Math.round(e.demand).toLocaleString()}</td>
      <td class="num">${Math.round(e.speed)}</td>
      <td class="num ${cls}">${Math.round(e.delay)} s</td>
      <td class="num">${e.queue}</td>
      <td><button class="del" data-i="${i}" aria-label="Delete result ${i + 1}">×</button></td>
    </tr>`;
  });
  t.innerHTML = `<thead><tr><th></th><th>Road</th><th class="num">Inflow veh/h</th><th class="num">Exit / late / aggr.</th>
    <th class="num">Served / demand</th><th class="num">Speed km/h</th><th class="num">Delay/trip</th><th class="num">Waiting</th><th></th></tr></thead><tbody>${rows.join('')}</tbody>`;
  t.querySelectorAll('.del').forEach((b) =>
    b.addEventListener('click', () => {
      experiments.splice(Number(b.dataset.i), 1);
      localStorage.setItem(EXP_KEY, JSON.stringify(experiments));
      renderExperiments();
    })
  );
}

// ------------------------------------------------------------ main loop
let acc = 0;
let lastTs = performance.now();
function frame(ts) {
  const real = Math.min(0.1, (ts - lastTs) / 1000);
  lastTs = ts;
  if (running) {
    acc += real * speed;
    let n = 0;
    const before = sim.lastSample;
    while (acc >= DT && n < 120) {
      sim.step(DT);
      acc -= DT;
      n++;
    }
    if (n === 120) acc = 0;
    if (sim.lastSample !== before) refreshPanels(false);
  }
  view.draw();
  requestAnimationFrame(frame);
}

function togglePlay() {
  running = !running;
  $('btnPlay').textContent = running ? '❚❚' : '▶';
  $('btnPlay').setAttribute('aria-label', running ? 'Pause' : 'Play');
}

// ------------------------------------------------------------ wiring
function init() {
  buildPresets();
  buildControls();
  syncControls();
  renderExperiments();
  $('legendBar').style.background = speedGradientCSS();

  $('btnPlay').addEventListener('click', togglePlay);
  $('btnReset').addEventListener('click', () => {
    sim.p.seed = (sim.p.seed % 9999) + 1;
    sim.reset();
    lastChangeT = 0;
    view.invalidate();
    refreshPanels(true);
  });
  $('btnHelp').addEventListener('click', () => $('help').showModal());
  document.querySelectorAll('#speedSeg button').forEach((b) =>
    b.addEventListener('click', () => {
      speed = Number(b.dataset.speed);
      document.querySelectorAll('#speedSeg button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-checked', String(x === b));
      });
    })
  );
  document.querySelectorAll('#colorSeg button').forEach((b) =>
    b.addEventListener('click', () => {
      view.colorMode = b.dataset.mode;
      document.querySelectorAll('#colorSeg button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-checked', String(x === b));
      });
      renderLegend();
    })
  );
  $('zoomIn').addEventListener('click', () => {
    view.zoom = Math.min(4, view.zoom * 1.4);
    view.invalidate();
  });
  $('zoomOut').addEventListener('click', () => {
    view.zoom = Math.max(0.4, view.zoom / 1.4);
    view.invalidate();
  });
  $('road').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const hit = view.hit(e.clientX - r.left, e.clientY - r.top);
    if (!hit) return;
    const had = sim.vehicles.filter((c) => c.obstacle).length;
    sim.toggleIncident(hit.x, hit.lane);
    const has = sim.vehicles.filter((c) => c.obstacle).length;
    toast(has > had ? `💥 Crash at ${(hit.x / 1000).toFixed(2)} km, lane ${hit.lane + 1} from the right` : 'Crash cleared');
  });
  $('clearCrashes').addEventListener('click', () => sim.clearIncidents());
  $('btnBurst').addEventListener('click', () => {
    sim.addBurst(50);
    toast('50 extra cars are queuing at the start of the highway');
  });
  $('btnShare').addEventListener('click', async () => {
    writeHash();
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied: it opens with exactly these settings');
    } catch {
      toast('Copy the address bar to share these settings');
    }
  });
  $('btnRecord').addEventListener('click', recordExperiment);
  $('btnClearExp').addEventListener('click', () => {
    experiments = [];
    localStorage.setItem(EXP_KEY, '[]');
    renderExperiments();
  });
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !['INPUT', 'BUTTON', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      togglePlay();
    }
  });
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      view.invalidate();
      refreshPanels(true);
    }, 120);
  });
  if (!localStorage.getItem('hfl-seen-help')) {
    localStorage.setItem('hfl-seen-help', '1');
    $('help').showModal();
  }
  refreshPanels(true);
  requestAnimationFrame(frame);
}

init();
