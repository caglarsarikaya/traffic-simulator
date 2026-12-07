// Side panel for the selected road tile or building: stats and upgrades.
import { BUILD, ROADS, TOWN_LEVELS, HY, BULLDOZE_COST } from '../data.js';
import { $, fmt, toast } from './dom.js';

const stars = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
const button = (id, label, cost, cls = '', disabled = false) =>
  `<button class="btn ${cls}" ${id.startsWith('data-') ? id : `id="${id}"`} ${disabled ? 'disabled' : ''}>${label} <small>${cost}</small></button>`;

export function createInspector(game) {
  const el = $('inspector');
  let touchedAt = 0; // don't re-render under the player's finger
  el.addEventListener('pointerdown', () => (touchedAt = performance.now()));
  el.addEventListener('pointermove', () => (touchedAt = performance.now()));

  function roadView(w, { x, y }) {
    const l = w.roadAt(x, y);
    const R = ROADS[l];
    const tiles = w.connectedRoad(x, y).length;
    const blurb = ['', 'Tozlu ve yavaş. Arabalar burada sürünür, sürücüler sıkılır.', 'Düzgün asfalt: daha hızlı, daha çok araba geçer.', 'Premium asfalt ve sokak lambaları: şehrin vitrini.'][l];
    const head = `<span class="ic">🛣️</span><div><h3>${R.name}</h3><span class="stars">${stars(l)}</span></div>`;
    const next = ROADS[l + 1];
    const body = `<div class="stats"><div><small>Azami hız</small><b>${Math.round(R.speed * 30)} km/s</b></div><div><small>Konfor</small><b>${Math.round(R.comfort * 100)}%</b></div></div>
      <p class="desc">${blurb}</p>
      ${next ? button('upOne', `Bu kareyi ${next.name} yap`, `🪙 ${fmt(next.cost)}`) + button('upAll', `Bağlı ${tiles} kareyi yükselt`, `🪙 ${fmt(next.cost * tiles)}`, 'blue') : '<div class="status ok">En üst seviye 🎉</div>'}
      ${y !== HY ? button('del', 'Yolu kaldır', `🪙 ${BULLDOZE_COST}`, 'red') : ''}`;
    return { head, body };
  }

  function shopStatus(w, b) {
    const lv = w.lv(b);
    if (b.entry == null) return ['bad', '🚫 Yol bağlantısı yok'];
    if (!lv.power) return w.isOpen(b) ? ['ok', '☀️ Açık (gündüz)'] : ['mid', '🌙 Gece kapalı: elektrik gerekiyor'];
    if (b.powered) return ['ok', '💡 Açık · elektrik var'];
    return ['bad', `⚡ Elektrik yok (${lv.power} kW gerekli): sadece gündüz, %60 fiyat`];
  }

  function shopView(w, b) {
    const d = BUILD[b.type];
    const lv = w.lv(b);
    const [cls, text] = shopStatus(w, b);
    const next = d.levels[b.level];
    const spare = w.power.supply - w.power.used;
    const head = `<span class="ic">${d.icon}</span><div><h3>${lv.name}</h3><span class="stars">${stars(b.level)}</span></div>`;
    const body = `<p class="desc">${d.desc}</p><div class="status ${cls}">${text}</div>
      <div class="stats">
        <div><small>Müşteri başı</small><b>🪙 ${lv.price}</b></div>
        <div><small>Otopark</small><b>${b.parked.length}/${lv.slots}</b></div>
        <div><small>Toplam müşteri</small><b>${fmt(b.customers)}</b></div>
        <div><small>Toplam kazanç</small><b>🪙 ${fmt(b.income)}</b></div>
      </div>
      ${
        next
          ? `<div class="next"><span class="t">Sonraki: ${next.name}</span>
        <span class="desc">🪙${next.price}/müşteri · ${next.slots} park yeri · ⭐${next.appeal} · ⚡${next.power} kW</span>
        ${spare < next.power - (lv.power || 0) ? '<span class="status mid">⚠️ Yeterli elektrik yok: önce santral kur</span>' : ''}
        ${button('upB', `Seviye ${b.level + 1} yap`, `🪙 ${fmt(next.cost)}`)}</div>`
          : '<div class="status ok">🏆 Zincirin amiral mağazası!</div>'
      }
      ${button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}`;
    return { head, body };
  }

  function ruinView(w, b) {
    const d = BUILD[b.type];
    const options = Object.keys(BUILD)
      .filter((t) => BUILD[t].cat === 'shop')
      .map((t) => {
        const s = BUILD[t];
        const locked = s.req > w.level;
        const cost = w.costOf(t, true);
        return button(`data-restore="${t}"`, `${s.icon} ${s.levels[0].name}`, locked ? `🔒 ${TOWN_LEVELS[s.req].name}` : `🪙 ${fmt(cost)}`, locked ? 'ghost' : 'blue', locked || w.money < cost);
      })
      .join('');
    return {
      head: `<span class="ic">🏚️</span><div><h3>${d.name}</h3></div>`,
      body: `<p class="desc">${d.desc} Yeni yapmaktan %40 daha ucuz.</p>${options}${button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}`,
    };
  }

  function otherView(w, b) {
    const d = BUILD[b.type];
    const info =
      d.cat === 'power'
        ? `<div class="stats"><div><small>Üretim</small><b>⚡ ${d.supply} kW</b></div><div><small>Kasabada</small><b>${w.power.used}/${w.power.supply} kW</b></div></div>`
        : `<div class="stats"><div><small>Çekicilik</small><b>⭐ ${d.appeal}</b></div>${d.power ? `<div><small>Elektrik</small><b>${b.powered ? '💡 var' : '⚡ yok'}</b></div>` : ''}</div>`;
    return { head: `<span class="ic">${d.icon}</span><div><h3>${d.name}</h3></div>`, body: `<p class="desc">${d.desc}</p>${info}${button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}` };
  }

  function render() {
    const sel = game.selected;
    const w = game.world;
    if (!sel) {
      el.hidden = true;
      return;
    }
    let view;
    if (sel.kind === 'road') {
      if (!w.roadAt(sel.x, sel.y)) return game.select(null);
      view = roadView(w, sel);
    } else {
      const b = w.buildings.get(sel.id);
      if (!b) return game.select(null);
      const cat = BUILD[b.type].cat;
      view = cat === 'shop' ? shopView(w, b) : cat === 'ruin' ? ruinView(w, b) : otherView(w, b);
    }
    el.hidden = false;
    el.innerHTML = `<div class="ihead">${view.head}<button class="x" id="ix" aria-label="Kapat">✕</button></div><div class="ibody">${view.body}</div>`;
    wire(sel);
  }

  function wire(sel) {
    const w = game.world;
    const act = (err, ok) => {
      if (err) toast(`⚠️ ${err}`);
      else if (ok) toast(ok);
      game.refresh();
    };
    const on = (id, fn) => {
      const b = $(id);
      if (b) b.onclick = fn;
    };
    on('ix', () => game.select(null));
    on('upOne', () => act(w.upgradeRoad(sel.x, sel.y), '🛣️ Yol yükseltildi'));
    on('upAll', () => act(w.upgradeRoadAll(sel.x, sel.y), '🛣️ Bütün yol yükseltildi!'));
    on('upB', () => act(w.upgradeBuilding(sel.id), '✨ Dükkân büyüdü!'));
    el.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = () => act(w.restore(sel.id, b.dataset.restore), '🔧 Restore edildi! Kapılar yeniden açılıyor.')));
    on('del', () => {
      const { x, y } = sel.kind === 'road' ? sel : w.buildings.get(sel.id);
      const err = w.bulldoze(x, y);
      if (err) return toast(`⚠️ ${err}`);
      game.select(null);
      game.refresh();
    });
  }

  return {
    render,
    /** Periodic refresh for live numbers. */
    tick() {
      if (game.selected && performance.now() - touchedAt > 1500) render();
    },
  };
}
