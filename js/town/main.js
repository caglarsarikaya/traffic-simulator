// Manhattan Lord: entry point. Wires the world, the renderer and the UI modules,
// and runs the game loop.
import { World } from './world.js';
import { Renderer } from './draw.js';
import { BUILD, TOWN_LEVELS, N } from './data.js';
import { HOODS, BRIDGES, SITES, HUB } from './nyc.js';
import { $, fmt, nameOf, toast, modal } from './ui/dom.js';
import { createHud } from './ui/hud.js';
import { createBuildBar } from './ui/buildbar.js';
import { createInspector } from './ui/inspector.js';
import { createInput } from './ui/input.js';
import { showSaves } from './ui/saves.js';
import { AUTO, saveTo, loadFrom, remove, hasAnySave } from './save.js';

const STEP = 0.05; // simulation step, s
const MAX_STEPS_PER_FRAME = 30;
const AUTOSAVE_EVERY = 120; // real seconds

const autosave = () => saveTo(AUTO, game.world);
// Saves from before the sea (30×30 map) cannot be opened: those players start a new city.
const hadSave = hasAnySave();
const startWorld = loadFrom(AUTO);

// Shared state the UI modules read and change through these methods.
const game = {
  world: startWorld || new World(),
  renderer: null,
  speed: 1,
  tool: null, // 'road' | 'upgrade' | 'bulldoze' | building type
  selected: null, // {kind: 'b', id} | {kind: 'road', x, y} | {kind: 'hood'|'bridge'|'site', i}

  setSpeed(v) {
    this.speed = v;
    this.hud.showSpeed(v);
  },
  /** Land value colours: on while the 🗺️ button is on or something is being placed. */
  mapOn: false,
  updateLandMode() {
    const d = BUILD[this.tool];
    this.renderer.landMode = this.mapOn || !!(d && ['shop', 'home', 'power', 'decor'].includes(d.cat));
    $('landBtn')?.classList.toggle('on', this.mapOn);
  },
  setTool(t) {
    this.tool = t;
    this.updateLandMode();
    this.renderer.hover = null;
    $('cv').classList.toggle('building', !!t);
    this.buildbar.showToolHint(t);
  },
  select(sel) {
    this.selected = sel;
    const w = this.world;
    this.renderer.selected = !sel ? null : sel.kind === 'b' ? w.buildings.get(sel.id) : sel.kind === 'hood' ? { hood: sel.i } : sel.kind === 'bridge' ? { bridge: sel.i } : sel.kind === 'site' ? { site: sel.i } : { x: sel.x, y: sel.y };
    this.inspector.render();
  },
  /** Re-render everything that shows money or buildings. */
  refresh() {
    this.hud.update();
    this.buildbar.render();
    this.inspector.render();
  },
  /** Replace the running town (new game or a loaded save). */
  loadWorld(world) {
    this.world = world;
    this.renderer.w = world;
    this.renderer.particles = [];
    this.buildbar.close();
    this.select(null);
    this.renderer.fitStartPlot();
    this.refresh();
    autosave();
  },
  newGame() {
    remove(AUTO);
    this.loadWorld(new World());
  },
};
// Keep the bottom of the screen tidy on phones: everything else sits above the build bar,
// and the goal card steps aside while the player builds or inspects something.
const bar = document.querySelector('.buildbar');
const top = $('top');
const setVar = (name, el) => document.documentElement.style.setProperty(name, `${Math.ceil(el.getBoundingClientRect().height)}px`);
new ResizeObserver(() => setVar('--bar-h', bar)).observe(bar);
new ResizeObserver(() => setVar('--top-h', top)).observe(top);
function updateBusy() {
  document.body.classList.toggle('busy', !!game.tool || !$('tray').hidden || !$('inspector').hidden);
}
const busyWatch = new MutationObserver(updateBusy);
for (const id of ['tray', 'inspector', 'cv']) busyWatch.observe($(id), { attributes: true, attributeFilter: ['hidden', 'class'] });

const isFirstVisit = !hasAnySave();
game.renderer = new Renderer($('cv'), game.world);
game.hud = createHud(game);
game.buildbar = createBuildBar(game);
game.inspector = createInspector(game);
createInput(game, $('cv'));

// ------------------------------------------------------------------ dialogs
function showHelp() {
  modal(
    `<h2>🗽 Manhattan Lord</h2>
    <p><b>1625, Yeni Amsterdam.</b> Hollandalı göçmenler Manhattan adasının güney ucuna, denizle karanın buluştuğu yere ayak bastı. Limanın yanında birkaç patika ve yolcuların uğradığı salaş tek bir han var: Steak &amp; Eggs. Gerisini sen, para kazandıkça kuracaksın.</p>
    <p>Çağ çağ ilerle: liman kasabası (1790), sanayi şehri (1880), gökdelenler çağı (1930) ve sonunda <b>günümüz Manhattan'ı</b>.</p>
    <h3>Nasıl oynanır?</h3>
    <ul>
      <li>🚗 <b>Arabalar yoldan geçer</b>, bazıları dükkânlara uğrar ve para bırakır.</li>
      <li>🛣️ <b>Yolu yükselt</b>: toprak → asfalt → premium. Hızlı, akıcı yol = daha çok ziyaretçi.</li>
      <li>😤 <b>Trafik sıkışırsa</b> sürücüler sıkılıp gider. Neden kızdıkları solda <b>😠 Şikâyetler</b> kartında yazar; tek dokunuşla çözebilirsin.</li>
      <li>🏅 <b>Şehir Puanı</b> = sürücülerin keyfi − çözülmemiş şikâyetler. Puan düşerse şehre daha az insan gelir.</li>
      <li>🚦 Kavşaklar aynı anda tek araba geçirir, <b>premium yol</b> kavşağı akıllı yapar. Premium yolda dükkân önünde <b>cep</b> olur, park bekleyenler şeridi kapatmaz.</li>
      <li>🏘️ <b>Mahalle satın al</b>: Financial District'te başlarsın. Kıyıdan içeri doğru Tribeca, SoHo, Village, Midtown… Bir mahalleyi alınca etrafındaki ana yollar açılır ve yeni girişlerden ziyaretçi gelir.</li>
      <li>🌉 <b>Köprüleri aç</b>: Brooklyn, Williamsburg ve Queens nehrin karşısında; önce köprüyü satın al.</li>
      <li>🔒 <b>Ünlü yerler</b> kendi yerlerinde kilitli bekler: Wall Street boğası, Empire State, Times Meydanı, Rockefeller, Özgürlük Heykeli… Efsane restoranları açınca işletmesi senin olur. Kilitli bir yere dokun, parayı öde, aç.</li>
      <li>🏪 <b>Yeni dükkân aç ve büyüt</b> (Sv. 1 → 3). Yeni markalar şehre şube açar.</li>
      <li>⚡ <b>Elektrik kur</b>: elektriksiz dükkânlar gece kapanır ve ucuz satar.</li>
      <li>⭐ <b>Şöhret</b> = şehrin çekiciliği × Şehir Puanı. Şöhret yeni bir çağı başlatır, her çağ yeni binaların kilidini açar.</li>
    </ul>
    <h3>Kontroller</h3>
    <ul>
      <li>Sürükle: kaydır · İki parmak / tekerlek: yakınlaştır</li>
      <li>Bir binaya ya da yola dokun: bilgi ve yükseltme</li>
      <li>Sağ üstte hız: ❚❚ 1× 2× 3× 4× (klavye: boşluk, 1-4)</li>
    </ul>`,
    [{ label: 'Hadi başlayalım! 🚀' }]
  );
}

function showMenu() {
  const w = game.world;
  modal(
    `<h2>☰ Menü</h2><p>Gün ${w.day} · ${TOWN_LEVELS[w.level].name} · 🪙 ${fmt(w.money)}</p>
    <p class="desc">Toplam ${fmt(w.stats.customers)} müşteri, 🪙 ${fmt(w.stats.income)} kazanç. ${w.stats.gaveUp} sürücü trafikten sıkılıp gitti.</p>`,
    [
      { label: '▶ Devam et' },
      { label: '💾 Kaydet / Yükle', cls: 'blue', go: () => showSaves(game) },
      { label: '❓ Nasıl oynanır', cls: 'ghost', go: showHelp },
      { label: '🧪 Trafik laboratuvarı', cls: 'ghost', go: () => (location.href = 'lab.html') },
      {
        label: '🗑️ Yeni oyun başlat',
        cls: 'red',
        go: () => modal('<h2>Emin misin?</h2><p>Bu şehir silinecek ve en baştan başlayacaksın.</p>', [{ label: 'Vazgeç' }, { label: 'Evet, sıfırdan başla', cls: 'red', go: () => game.newGame() }]),
      },
    ]
  );
}

function showLevelUp(level) {
  const L = TOWN_LEVELS[level];
  const unlocked = Object.keys(BUILD)
    .filter((t) => BUILD[t].req === level)
    .map((t) => `${BUILD[t].icon} ${nameOf(t)}`);
  const final = level === TOWN_LEVELS.length - 1;
  modal(
    `<div class="big">${L.icon}</div><p class="center era">Yeni çağ · ${L.year}</p><h2 class="center">${L.name}${final ? '' : '!'}</h2>
    <p class="center">${L.story}</p>
    ${unlocked.length ? `<h3>Yeni açılanlar</h3><p>${unlocked.join(' · ')}</p>` : ''}`,
    [{ label: final ? 'Manhattan Lord benim! 👑' : 'Yeni çağa geç ➜' }]
  );
}

$('btnMenu').addEventListener('click', showMenu);
// Ctrl/Cmd+S: quick save to the autosave.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    const err = autosave();
    toast(err ? `⚠️ ${err}` : '💾 Kaydedildi');
  }
});

// ------------------------------------------------------------- world events
let coinCooldown = 0;
function handleEvents() {
  const w = game.world;
  const R = game.renderer;
  for (const e of w.events) {
    switch (e.type) {
      case 'coin': {
        const b = w.buildings.get(e.id);
        if (b && coinCooldown <= 0) {
          R.coin(b, e.amount);
          coinCooldown = 0.12;
        }
        break;
      }
      case 'gaveUp':
        R.emoji(e.x ?? HUB % N, e.y ?? Math.floor(HUB / N), '😤');
        break;
      case 'full': {
        const b = w.buildings.get(e.id);
        if (b && Math.random() < 0.3) R.emoji(b.x + 0.5, b.y + 0.5, '🅿️');
        break;
      }
      case 'issue':
        toast(`😠 Yeni şikâyet: ${e.title} · soldaki karta bak`, 3500);
        break;
      case 'solved':
        toast(`😊 Şikâyet çözüldü: ${e.title} · +🪙${fmt(e.reward)}, Şehir Puanı ▲`, 3500);
        break;
      case 'quest':
        toast(`🎯 Görev tamam: ${e.text} · +🪙${fmt(e.reward)}`, 3500);
        break;
      case 'noRoad':
        toast('🚫 Buraya yol yok: ana yola bağlı bir yol çekene kadar kimse gelemez.', 4000);
        break;
      case 'land':
        R.emoji(...HOODS[e.hood].center, '🎉');
        break;
      case 'bridge':
        R.emoji(...BRIDGES[e.bridge].mid, '🎉');
        break;
      case 'site': {
        const b = w.buildings.get(e.id);
        if (b) R.emoji(b.x + b.size / 2, b.y + b.size / 2, '✨');
        break;
      }
      case 'level':
        showLevelUp(e.level);
        game.buildbar.render();
        break;
      case 'day':
        toast(`🌅 Gün ${e.day - 1} bitti: ${e.last.visitors} ziyaretçi, ${e.last.customers} müşteri, +🪙${fmt(e.last.income)}`, 4000);
        break;
    }
  }
  w.events.length = 0;
}

// --------------------------------------------------------------------- loop
let drawErrorShown = false;
function reportDrawError(err) {
  console.error(err);
  if (drawErrorShown) return;
  drawErrorShown = true;
  toast(`⚠️ Çizim hatası: ${err && err.message ? err.message : err}`, 8000);
}
// Mobile browsers can drop the canvas under memory pressure; rebuild it when they do.
$('cv').addEventListener('contextlost', () => toast('⚠️ Harita tuvali kaybedildi, yeniden kuruluyor', 8000));
$('cv').addEventListener('contextrestored', () => resize());
let acc = 0;
let last = performance.now();
let hudTimer = 0;
let saveTimer = 0;
function frame(ts) {
  const real = Math.min(0.1, (ts - last) / 1000);
  last = ts;
  acc += real * game.speed;
  let n = 0;
  while (acc >= STEP && n < MAX_STEPS_PER_FRAME) {
    game.world.step(STEP);
    acc -= STEP;
    n++;
  }
  if (n === MAX_STEPS_PER_FRAME) acc = 0; // device too slow for this speed: drop the backlog
  coinCooldown -= real;
  handleEvents();
  // Animations follow game speed; when paused they idle slowly.
  try {
    game.renderer.draw(game.speed ? real * Math.max(1, game.speed * 0.7) : real * 0.2);
  } catch (err) {
    // Never let one bad frame stop the loop (that leaves only the brown backdrop).
    reportDrawError(err);
  }
  hudTimer += real;
  if (hudTimer > 0.25) {
    hudTimer = 0;
    game.hud.update();
    game.inspector.tick();
  }
  saveTimer += real;
  if (saveTimer > AUTOSAVE_EVERY) {
    saveTimer = 0;
    if (!autosave()) toast('💾 Otomatik kaydedildi', 1500);
  }
  requestAnimationFrame(frame);
}

// Also save when the tab is hidden or closed, so nothing is lost between autosaves.
document.addEventListener('visibilitychange', () => document.hidden && autosave());
window.addEventListener('pagehide', autosave);

let firstResize = true;
function resize() {
  const R = game.renderer;
  const [cx, cy] = R.toWorld(R.W / 2, R.H / 2);
  R.resize();
  if (firstResize) R.fitStartPlot();
  else R.centerOn(cx, cy);
  firstResize = false;
}
window.addEventListener('resize', resize);
resize();
game.hud.update();
if (isFirstVisit) showHelp();
else if (!startWorld && hadSave) toast('🌊 Harita büyüdü ve denize kavuştu! Eski şehir yeni haritaya taşınamadığı için kıyıda yeni bir şehir kuruldu.', 6000);
requestAnimationFrame(frame);
