// Top bar: money, town level, town score, mood, power, traffic, clock, and the
// left panel with driver complaints and the current goal.
import { TOWN_LEVELS, QUESTS } from '../data.js';
import { describe, whereIs } from '../issues.js';
import { $, fmt, toast } from './dom.js';

export function createHud(game) {
  let lastMoney = 0;

  function update() {
    const w = game.world;
    $('money').textContent = fmt(w.money);
    if (Math.floor(w.money) > lastMoney) {
      const pill = $('money').parentElement;
      pill.classList.remove('bump');
      void pill.offsetWidth; // restart the animation
      pill.classList.add('bump');
    }
    lastMoney = Math.floor(w.money);

    const cur = TOWN_LEVELS[w.level];
    const next = TOWN_LEVELS[w.level + 1];
    $('townName').textContent = `${cur.icon} ${cur.name} · ${cur.year}`;
    $('fameTxt').textContent = next ? `${Math.floor(w.fame)} / ${next.fame} ⭐` : `${Math.floor(w.fame)} ⭐`;
    $('fameBar').style.width = `${next ? Math.min(100, Math.max(0, ((w.fame - cur.fame) / (next.fame - cur.fame)) * 100)) : 100}%`;

    const score = Math.round(w.score);
    const drift = w.scoreTarget - w.score;
    $('scoreVal').textContent = score;
    $('scoreTrend').innerHTML = drift > 1 ? '<span class="up">▲</span>' : drift < -1 ? '<span class="down">▼</span>' : '';
    $('score').classList.toggle('warn', score < 40);

    const rep = Math.round(w.rep);
    $('rep').textContent = `${rep >= 70 ? '😄' : rep >= 50 ? '🙂' : rep >= 30 ? '😐' : '😠'} ${rep}%`;
    $('rep').classList.toggle('warn', rep < 35);
    $('power').innerHTML = `⚡ ${w.power.used}/${w.power.supply}<span class="unit"> kW</span>`;
    $('power').classList.toggle('warn', w.power.demand > w.power.supply);
    $('pop').textContent = `👥 ${fmt(w.population())}`;
    $('traffic').textContent = `🚗 ${w.cars.length}${w.queue > 3 ? ` · ⏳${w.queue}` : ''}`;
    $('traffic').classList.toggle('warn', w.queue > 6);

    const h = w.hour;
    const hh = String(Math.floor(h)).padStart(2, '0');
    const mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
    $('clock').textContent = `Gün ${w.day} · ${hh}:${mm}`;
    $('sun').textContent = h >= 6 && h < 19 ? '☀️' : h >= 19 && h < 21 ? '🌇' : '🌙';

    renderIssues(w);

    const q = QUESTS[w.questIdx];
    $('qCount').textContent = `${w.questIdx}/${QUESTS.length}`;
    $('qText').textContent = q ? q.text : 'Tüm görevler tamam!';
    $('qBody').innerHTML = q ? `${q.text}<div class="reward">Ödül: 🪙 ${fmt(q.reward)}</div>` : '🏆 Tüm görevler tamam! Sen artık Manhattan Lord\'sun.';
  }

  // Complaint cards. Only re-rendered when their text changes, so taps are not lost.
  let issuesHtml = '';
  function renderIssues(w) {
    const box = $('issues');
    const html = w.issues.length
      ? `<div class="ihead"><span>😠 Şikâyetler</span><span>−${Math.round(w.rep - w.scoreTarget)} puan</span></div>` +
        w.issues
          .map((i) => {
            const d = describe(w, i);
            const fix = d.fix
              ? `<button class="btn" data-fix="${i.id}" ${w.money < d.fix.cost ? 'disabled' : ''}><span>🔧 ${d.fix.label}</span><small>🪙${fmt(d.fix.cost)}</small></button>`
              : '';
            const tray = d.tray ? `<button class="btn small blue" data-tray="${d.tray}">⚡ Santral kur</button>` : '';
            return `<div class="icard">
              <div class="it">${d.icon} ${d.title}</div>
              <div class="iw">${d.why}</div>
              <div class="ib">${fix}${tray}<button class="btn small ghost" data-go="${i.id}">📍 Göster</button></div>
              ${d.alt ? `<div class="ia">💡 ${d.alt}</div>` : ''}
            </div>`;
          })
          .join('')
      : '';
    if (html === issuesHtml) return;
    issuesHtml = html;
    box.innerHTML = html;
    box.hidden = !html;
  }

  $('issues').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const w = game.world;
    if (btn.dataset.tray) return game.buildbar.open(btn.dataset.tray, true);
    const issue = w.issues.find((i) => i.id === Number(btn.dataset.fix ?? btn.dataset.go));
    if (!issue) return;
    if (btn.dataset.go) {
      const at = whereIs(w, issue);
      if (!at) return;
      game.renderer.centerOn(at.x + 0.5, at.y + 0.5);
      const b = w.buildingAt(at.x, at.y);
      game.select(b ? { kind: 'b', id: b.id } : { kind: 'road', x: at.x, y: at.y });
      return;
    }
    const err = describe(w, issue).fix?.run(w);
    toast(err ? `⚠️ ${err}` : '🔧 Yapıldı! Sürücüler farkı birazdan görecek.');
    game.refresh();
  });

  // Desktop: the goal card starts open and collapses. Phones: it starts as one line and opens.
  $('landBtn').addEventListener('click', () => {
    game.mapOn = !game.mapOn;
    game.updateLandMode();
    if (game.mapOn) toast('🗺️ Arazi değeri: 🟩 çok kazandırır · 🟨 orta · 🟥 az');
  });
  $('qToggle').addEventListener('click', () => {
    $('quests').classList.toggle('collapsed');
    $('quests').classList.toggle('open');
  });
  // Tapping the speed that is already on steps to the next one (phones only show that one).
  document.querySelectorAll('.speeds button').forEach((b) =>
    b.addEventListener('click', () => {
      const v = Number(b.dataset.speed);
      game.setSpeed(v > 0 && v === game.speed ? (v % 4) + 1 : v);
    })
  );

  return {
    update,
    showSpeed(v) {
      document.querySelectorAll('.speeds button').forEach((x) => x.classList.toggle('on', Number(x.dataset.speed) === v));
    },
  };
}
