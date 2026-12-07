// Side panel for the selected road tile or building: stats and upgrades.
import { BUILD, ROADS, TOWN_LEVELS, BULLDOZE_COST, RESIDENTS, LAND, landPay } from '../data.js';
import { HOODS, BRIDGES, SITES } from '../nyc.js';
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
    const tiles = w.upgradableRoad(x, y).length;
    const blurb = ['', 'Tozlu ve yavaş. Arabalar burada sürünür, sürücüler sıkılır.', 'Düzgün asfalt: daha hızlı, daha çok araba geçer.', 'Premium asfalt ve sokak lambaları: şehrin vitrini.'][l];
    const head = `<span class="ic">🛣️</span><div><h3>${R.name}</h3><span class="stars">${stars(l)}</span>${w.isMain(x, y) ? '<small> · ana yol</small>' : ''}</div>`;
    const next = ROADS[l + 1];
    const body = `<div class="stats"><div><small>Azami hız</small><b>${Math.round(R.speed * 30)} km/s</b></div><div><small>Konfor</small><b>${Math.round(R.comfort * 100)}%</b></div></div>
      <p class="desc">${blurb}</p>
      ${next ? button('upOne', `Bu kareyi ${next.name} yap`, `🪙 ${fmt(next.cost)}`) + button('upAll', `Bağlı ${tiles} kareyi yükselt`, `🪙 ${fmt(next.cost * tiles)}`, 'blue') : '<div class="status ok">En üst seviye 🎉</div>'}
      ${!w.isMain(x, y) ? button('del', 'Yolu kaldır', `🪙 ${BULLDOZE_COST}`, 'red') : ''}`;
    return { head, body };
  }

  const statusOf = (err, cost) =>
    !err ? '' : err === 'Yeterli para yok' ? `<div class="status bad">🪙 Yeterli para yok (${fmt(cost)} gerekli)</div>` : `<div class="status mid">🔒 ${err}</div>`;

  function hoodView(w, { i }) {
    const h = HOODS[i];
    const err = w.canBuyHood(i);
    const sites = SITES.filter((s) => s.hoodIndex === i).map((s) => `${BUILD[s.type].icon} ${BUILD[s.type].name || BUILD[s.type].levels[0].name}`);
    const head = `<span class="ic">${h.icon}</span><div><h3>${h.name}</h3><small>${h.park ? 'park' : 'mahalle'} · ${h.tiles.length} kare</small></div>`;
    const body = `<p class="desc">${h.desc}</p>
      <p class="desc">${h.park ? 'Bina yapılamaz; süs koyabilirsin. Çevresindeki mahallelerin arazisi değerlenir.' : 'Satın alınca etrafındaki ana yollar açılır, yeni ziyaretçiler gelir ve burada inşa edebilirsin.'}</p>
      ${sites.length ? `<div class="status mid">⭐ Ünlü yerler: ${sites.join(' · ')}</div>` : ''}
      ${statusOf(err, h.cost)}
      ${button('buyHood', 'Mahalleyi satın al', `🪙 ${fmt(h.cost)}`, 'blue', !!err)}`;
    return { head, body };
  }

  function bridgeView(w, { i }) {
    const br = BRIDGES[i];
    const err = w.canBuyBridge(i);
    const across = HOODS.filter((h) => h.bridges?.includes(br.id)).map((h) => `${h.icon} ${h.name}`);
    const head = `<span class="ic">🌉</span><div><h3>${br.name}</h3><small>${br.tiles.length} kare köprü</small></div>`;
    const body = `<p class="desc">${br.desc}</p>
      <p class="desc">Açılınca karşı yakadan yeni bir giriş olur: daha çok ziyaretçi gelir${across.length ? ` ve ${across.join(', ')} satın alınabilir` : ''}.</p>
      ${statusOf(err, br.cost)}
      ${button('buyBridge', 'Köprüyü aç', `🪙 ${fmt(br.cost)}`, 'blue', !!err)}`;
    return { head, body };
  }

  function siteView(w, { i }) {
    const site = SITES[i];
    const d = BUILD[site.type];
    const err = w.canOpenSite(i);
    const cost = w.costOf(site.type);
    const name = d.name || d.levels[0].name;
    const shop = d.cat === 'shop';
    const head = `<span class="ic">${d.icon}</span><div><h3>${name}</h3><small>🔒 ${shop ? 'efsane restoran' : 'simge yapı'} · ${HOODS[site.hoodIndex].name}</small></div>`;
    const stats = shop
      ? `<div class="stats"><div><small>Müşteri başı</small><b>🪙 ${d.levels[0].price}</b></div><div><small>Otopark</small><b>${d.levels[0].slots}</b></div><div><small>Çekicilik</small><b>⭐ ${d.levels[0].appeal}</b></div><div><small>Elektrik</small><b>⚡ ${d.levels[0].power} kW</b></div></div>`
      : `<div class="stats"><div><small>Çekicilik</small><b>⭐ ${d.appeal}</b></div>${d.power ? `<div><small>Elektrik</small><b>⚡ ${d.power} kW</b></div>` : ''}</div>`;
    const body = `<p class="desc">${d.desc}</p>${stats}
      <p class="desc">${shop ? 'Açınca işletmesi senin: müşteri gelir, kazanç sana kalır, seviye atlatabilirsin.' : 'Açınca şehre turist çeker, çevresindeki arazi değerlenir.'}</p>
      ${statusOf(err, cost)}
      ${button('openSite', shop ? 'Satın al ve işletmeye başla' : 'Kilidi aç', `🪙 ${fmt(cost)}`, 'blue', !!err)}`;
    return { head, body };
  }

  function shopStatus(w, b) {
    if (b.entry == null) return ['bad', '🚫 Ana yola bağlı yol yok: kimse gelemiyor'];
    if (!b.powerNeed) return w.isOpen(b) ? ['ok', '☀️ Açık (gündüz)'] : ['mid', '🌙 Gece kapalı: elektrik tesisatı yok'];
    if (b.powered) return ['ok', '💡 Açık · elektrik var'];
    if (b.powerRatio >= 0.5) return ['mid', `⚡ Elektrik yarım (%${Math.round(b.powerRatio * 100)}): fiyat düşük`];
    return ['bad', `⚡ Elektrik yetmiyor (%${Math.round(b.powerRatio * 100)}): sadece gündüz açık`];
  }

  const BANDS = { green: ['ok', '🟩 Değerli arazi'], yellow: ['mid', '🟨 Orta arazi'], red: ['bad', '🟥 Değersiz arazi'] };
  const band = (v) => (v >= LAND.green ? 'green' : v >= LAND.yellow ? 'yellow' : 'red');

  /** Land value line: what the tile is worth and what it does to spending. */
  function landLine(b) {
    const [cls, label] = BANDS[band(b.value)];
    return `<div class="status ${cls}">${label} · harcama ×${landPay(b.value).toFixed(2)}</div>`;
  }

  /** Power: what the building needs, where it gets it, and rooftop units to install. */
  function powerBlock(w, b) {
    if (!b.canHaveRoof) return '';
    const need = b.powerNeed;
    const roof = b.roof ? BUILD[b.roof] : null;
    const fromRoof = Math.min(need, b.roofSupply);
    const fromGrid = Math.max(0, b.gotPower - fromRoof);
    const stats = need
      ? `<div class="stats">
        <div><small>Elektrik</small><b>⚡ ${Math.round(b.gotPower)}/${need} kW</b></div>
        <div><small>Çatı · hat</small><b>${roof ? roof.icon : '—'} ${Math.round(fromRoof)} · 🔌 ${Math.round(fromGrid)}</b></div>
      </div>`
      : '';
    const big = need && b.roofSupply < need && roof && b.powerRatio < 1 ? `<div class="status mid">🏭 Çatı ${b.roofSupply} kW verir: kalanı için santralden hat çek</div>` : '';
    const units = ['roofGenerator', 'roofSolar']
      .filter((u) => u !== b.roof)
      .map((u) => {
        const d = BUILD[u];
        const kw = d.perTile * b.size * b.size;
        return button(`data-roof="${u}"`, `${d.icon} ${b.roof ? 'Değiştir: ' : ''}${d.name} (${kw} kW)`, `🪙 ${fmt(d.cost)}`, d.green ? 'blue' : '', w.money < d.cost);
      })
      .join('');
    return `${stats}${big}${units}`;
  }

  function shopView(w, b) {
    const d = BUILD[b.type];
    const lv = w.lv(b);
    const [cls, text] = shopStatus(w, b);
    const next = d.levels[b.level];
    const head = `<span class="ic">${d.icon}</span><div><h3>${lv.name}</h3><span class="stars">${stars(b.level)}</span></div>`;
    const body = `<p class="desc">${d.desc}</p><div class="status ${cls}">${text}</div>
      <div class="stats">
        <div><small>Müşteri başı</small><b>🪙 ${lv.price}</b></div>
        <div><small>Otopark</small><b>${b.parked.length}/${lv.slots}</b></div>
        <div><small>Toplam müşteri</small><b>${fmt(b.customers)}</b></div>
        <div><small>Toplam kazanç</small><b>🪙 ${fmt(b.income)}</b></div>
      </div>
      ${d.site ? '<div class="status ok">⭐ Efsane restoran: kendi yerinde, herkes onu arar</div>' : ''}
      ${landLine(b)}
      ${powerBlock(w, b)}
      ${
        next
          ? `<div class="next"><span class="t">Sonraki: ${next.name}</span>
        <span class="desc">🪙${next.price}/müşteri · ${next.slots} park yeri · ⭐${next.appeal} · ⚡${next.power} kW</span>
        ${next.power > b.gotPower ? `<span class="status mid">⚠️ ⚡${next.power} kW gerekecek (şu an ${Math.round(b.gotPower)} kW)</span>` : ''}
        ${button('upB', `Seviye ${b.level + 1} yap`, `🪙 ${fmt(next.cost)}`)}</div>`
          : '<div class="status ok">🏆 Zincirin amiral mağazası!</div>'
      }
      ${d.site ? '' : button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}`;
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

  function homeView(w, b) {
    const d = BUILD[b.type];
    const near = w.shopsNear(b);
    const open = near.filter(({ shop }) => w.isOpen(shop)).length;
    const status = !b.reachable
      ? ['bad', '🚫 Ana yola bağlı yol yok: kimse taşınamıyor']
      : !near.length
      ? ['bad', `🚶 ${RESIDENTS.walk} kare yakınında dükkân yok: sakinler para harcayamıyor`]
      : !b.powered
        ? [b.powerRatio >= 0.5 ? 'mid' : 'bad', `⚡ Elektrik %${Math.round(b.powerRatio * 100)}: daire boş kalıyor`]
        : near.some(({ shop }) => shop.walkFull)
          ? ['mid', `🛍️ Yakındaki dükkânlar dolu: sakinler için yakına yeni dükkân aç ya da dükkânları büyüt`]
          : ['ok', `🛍️ Yakında ${near.length} dükkân (${open} açık)`];
    const head = `<span class="ic">${d.icon}</span><div><h3>${d.name}</h3><small>${d.floors} kat</small></div>`;
    const body = `<p class="desc">${d.desc} Sakinler ${RESIDENTS.walk} kare yakınındaki dükkânlara ve eğlence yerlerine gidip para harcar.</p>
      <div class="status ${status[0]}">${status[1]}</div>
      <div class="stats">
        <div><small>Sakinler</small><b>👥 ${Math.floor(b.residents)}/${d.cap}</b></div>
        <div><small>Harcadıkları</small><b>🪙 ${fmt(b.spent)}</b></div>
      </div>
      ${landLine(b)}
      ${powerBlock(w, b)}
      ${button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}`;
    return { head, body };
  }

  function powerView(w, b) {
    const d = BUILD[b.type];
    const st = b.stats;
    const g = w.power.grid;
    const next = d.levels?.[b.level];
    const wired = w.lines.touches(b);
    return {
      head: `<span class="ic">${d.icon}</span><div><h3>${st.name || d.name}</h3>${d.levels ? `<span class="stars">${stars(b.level)}</span>` : ''}</div>`,
      body: `<p class="desc">${d.desc}</p>
      <div class="stats"><div><small>Üretim</small><b>⚡ ${st.supply} kW</b></div><div><small>Şebekede</small><b>${Math.round(g.used)}/${g.supply} kW</b></div></div>
      ${wired ? '' : '<div class="status bad">🔌 Hat bağlı değil: kenarından elektrik hattı çek</div>'}
      ${g.used >= g.supply && g.supply ? '<div class="status mid">⚠️ Kapasite doldu: santrali büyüt ya da yeni santral kur</div>' : ''}
      ${next ? `<div class="next"><span class="t">Sonraki: ${next.name}</span><span class="desc">⚡${next.supply} kW</span>${button('upB', `Büyüt`, `🪙 ${fmt(next.cost)}`, '', w.money < next.cost)}</div>` : ''}
      ${button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}`,
    };
  }

  function otherView(w, b) {
    const d = BUILD[b.type];
    if (d.cat === 'power') return powerView(w, b);
    const info = `<div class="stats"><div><small>Çekicilik</small><b>⭐ ${d.appeal}</b></div>${d.power ? `<div><small>Elektrik</small><b>⚡ ${Math.round(b.gotPower)}/${d.power} kW</b></div>` : ''}</div>
      ${d.power && !b.powered ? '<div class="status mid">🔌 Elektrik yetmiyor: ışıkları sönük, çekiciliği düşük. Santralden elektrik hattı çek.</div>' : ''}
      ${d.cat === 'landmark' ? landLine(b) : ''}`;
    return { head: `<span class="ic">${d.icon}</span><div><h3>${d.name}</h3>${d.cat === 'landmark' ? '<small>Simge yapı</small>' : ''}</div>`, body: `<p class="desc">${d.desc}</p>${info}${d.site ? '' : button('del', 'Yık', `🪙 ${BULLDOZE_COST}`, 'ghost')}` };
  }

  function render() {
    const sel = game.selected;
    const w = game.world;
    if (!sel) {
      el.hidden = true;
      return;
    }
    let view;
    if (sel.kind === 'hood') {
      if (w.hoods[sel.i]) return game.select(null);
      view = hoodView(w, sel);
    } else if (sel.kind === 'bridge') {
      if (w.bridges[sel.i]) return game.select(null);
      view = bridgeView(w, sel);
    } else if (sel.kind === 'site') {
      if (w.siteOpen(sel.i)) return game.select(null);
      view = siteView(w, sel);
    } else if (sel.kind === 'road') {
      if (!w.roadAt(sel.x, sel.y)) return game.select(null);
      view = roadView(w, sel);
    } else {
      const b = w.buildings.get(sel.id);
      if (!b) return game.select(null);
      const cat = BUILD[b.type].cat;
      view = cat === 'shop' ? shopView(w, b) : cat === 'ruin' ? ruinView(w, b) : cat === 'home' ? homeView(w, b) : otherView(w, b);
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
    const buy = (err, ok) => {
      if (err) return toast(`⚠️ ${err}`);
      toast(ok, 3500);
      game.select(null);
      game.refresh();
    };
    on('buyHood', () => buy(w.buyHood(sel.i), `${HOODS[sel.i].icon} ${HOODS[sel.i].name} artık senin! Yollar açıldı.`));
    on('buyBridge', () => buy(w.buyBridge(sel.i), `🌉 ${BRIDGES[sel.i].name} açıldı! Karşı yakadan ziyaretçiler geliyor.`));
    on('openSite', () => {
      const site = SITES[sel.i];
      const err = w.openSite(sel.i);
      if (err) return toast(`⚠️ ${err}`);
      toast(`${BUILD[site.type].icon} ${BUILD[site.type].name || BUILD[site.type].levels[0].name} açıldı!`, 3500);
      game.select({ kind: 'b', id: w.buildingAt(site.x, site.y).id });
      game.refresh();
    });
    on('upOne', () => act(w.upgradeRoad(sel.x, sel.y), '🛣️ Yol yükseltildi'));
    on('upAll', () => act(w.upgradeRoadAll(sel.x, sel.y), '🛣️ Bütün yol yükseltildi!'));
    on('upB', () => act(w.upgradeBuilding(sel.id), '✨ Büyüdü!'));
    el.querySelectorAll('[data-roof]').forEach((b) => (b.onclick = () => act(w.installRoof(sel.id, b.dataset.roof), `${BUILD[b.dataset.roof].icon} Çatıya kuruldu`)));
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
