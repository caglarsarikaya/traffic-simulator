// Bottom bar: build categories and the tray of buildable items.
import { BUILD, ROADS, TOWN_LEVELS, BULLDOZE_COST } from '../data.js';
import { $, fmt, nameOf, toast, hint } from './dom.js';

const TOOL_CATS = ['road', 'upgrade', 'bulldoze']; // categories that are a tool themselves
const TRAY_CATS = ['shop', 'power', 'decor'];
const itemsOf = (cat) => Object.keys(BUILD).filter((t) => BUILD[t].cat === cat);

export function createBuildBar(game) {
  let cat = null;

  /** Toggle a category; keepOpen = always show it (e.g. a complaint card's "build power"). */
  function open(c, keepOpen = false) {
    cat = cat === c && !keepOpen ? null : c;
    document.querySelectorAll('#cats button').forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
    if (TOOL_CATS.includes(c)) {
      $('tray').hidden = true;
      game.setTool(cat ? c : null);
      return;
    }
    game.setTool(null);
    render();
  }

  function close() {
    cat = null;
    document.querySelectorAll('#cats button').forEach((b) => b.classList.remove('on'));
    $('tray').hidden = true;
    game.setTool(null);
  }

  function render() {
    const tray = $('tray');
    if (!TRAY_CATS.includes(cat)) {
      tray.hidden = true;
      return;
    }
    const w = game.world;
    tray.hidden = false;
    tray.innerHTML = itemsOf(cat)
      .map((t) => {
        const d = BUILD[t];
        const locked = d.req > w.level;
        const cost = w.costOf(t);
        const extra = d.cat === 'power' ? `+${d.supply} kW` : d.cat === 'shop' ? `🪙${d.levels[0].price}/müşteri` : `⭐+${d.appeal}`;
        return `<button class="item ${game.tool === t ? 'on' : ''} ${locked ? 'locked' : ''} ${w.money < cost ? 'poor' : ''}" data-type="${t}" title="${d.desc}">
          <span class="ic">${d.icon}</span><span class="nm">${nameOf(t)}</span>
          <span class="pr">${locked ? `🔒 ${TOWN_LEVELS[d.req].name}` : `🪙 ${fmt(cost)}`}</span>
          ${locked ? '' : `<small class="ex">${extra}</small>`}</button>`;
      })
      .join('');
    tray.querySelectorAll('.item').forEach((el) =>
      el.addEventListener('click', () => {
        const t = el.dataset.type;
        if (BUILD[t].req > game.world.level) return toast(`🔒 "${TOWN_LEVELS[BUILD[t].req].name}" seviyesinde açılır`);
        game.setTool(game.tool === t ? null : t);
        render();
      })
    );
  }

  /** Help text shown while a tool is active. */
  function showToolHint(tool) {
    const texts = {
      road: `Toprak yol çiz: sürükle veya dokun · 🪙${ROADS[1].cost}/kare`,
      upgrade: 'Yolu yükseltmek için yol karesine dokun (sürükleyerek de olur)',
      bulldoze: `Yıkmak için dokun · 🪙${BULLDOZE_COST}`,
    };
    if (!tool) hint('');
    else if (texts[tool]) hint(texts[tool]);
    else hint(`${BUILD[tool].icon} ${nameOf(tool)}: yerleştirmek için dokun${BUILD[tool].cat === 'shop' ? ' (yol kenarına)' : ''}`);
  }

  document.querySelectorAll('#cats button').forEach((b) => b.addEventListener('click', () => open(b.dataset.cat)));
  return { render, open, close, showToolHint };
}
