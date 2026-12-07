// "Save / Load" dialog: autosave, 3 slots, export to and import from a file.
import { AUTO, SLOTS, saveTo, loadFrom, metaFor, remove, exportFile, importFile } from '../save.js';
import { fmt, toast, modal } from './dom.js';

const when = (ms) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function describe(meta) {
  return meta ? `Gün ${meta.day} · ${meta.town} · 🪙 ${fmt(meta.money)}<br><small>${when(meta.savedAt)}</small>` : '<small>Boş</small>';
}

export function showSaves(game) {
  const slotRow = (slot, label, canSave) => {
    const meta = metaFor(slot);
    return `<div class="slot">
      <div class="slot-info"><b>${label}</b><span>${describe(meta)}</span></div>
      <div class="slot-btns">
        ${canSave ? `<button class="btn small" data-save="${slot}">💾 Kaydet</button>` : ''}
        ${meta ? `<button class="btn small blue" data-load="${slot}">📂 Yükle</button>` : ''}
        ${meta && canSave ? `<button class="btn small ghost" data-del="${slot}" aria-label="Sil">🗑️</button>` : ''}
      </div></div>`;
  };

  const html = `<h2>💾 Kaydet / Yükle</h2>
    <p class="desc">Oyunun her 10 saniyede bir otomatik kaydedilir. İstersen bir yuvaya ayrıca kaydedebilir ya da dosya olarak indirebilirsin.</p>
    <div class="slots">
      ${slotRow(AUTO, '⏱️ Otomatik kayıt', false)}
      ${SLOTS.map((s, i) => slotRow(s, `Yuva ${i + 1}`, true)).join('')}
    </div>
    <div class="file-row">
      <button class="btn small ghost" id="exportBtn">⬇️ Dosyaya indir</button>
      <label class="btn small ghost file-btn">⬆️ Dosyadan yükle<input type="file" id="importFile" accept=".json,application/json" hidden></label>
    </div>`;

  modal(html, [{ label: 'Kapat' }], (body) => {
    const reopen = () => showSaves(game);
    body.querySelectorAll('[data-save]').forEach((b) =>
      b.addEventListener('click', () => {
        const slot = b.dataset.save;
        const go = () => {
          const err = saveTo(slot, game.world);
          toast(err ? `⚠️ ${err}` : '💾 Kaydedildi');
          reopen();
        };
        if (metaFor(slot)) modal('<h2>Üzerine yazılsın mı?</h2><p>Bu yuvadaki eski kayıt silinecek.</p>', [{ label: 'Vazgeç', go: reopen }, { label: 'Evet, kaydet', cls: 'red', go }]);
        else go();
      })
    );
    body.querySelectorAll('[data-load]').forEach((b) =>
      b.addEventListener('click', () => {
        const slot = b.dataset.load;
        modal('<h2>Kayıt yüklensin mi?</h2><p>Şu anki kasabadaki kaydedilmemiş ilerleme kaybolur.</p>', [
          { label: 'Vazgeç', go: reopen },
          {
            label: '📂 Yükle',
            cls: 'blue',
            go: () => {
              const w = loadFrom(slot);
              if (!w) return toast('⚠️ Kayıt okunamadı');
              game.loadWorld(w);
              toast(`📂 Yüklendi: Gün ${w.day}`);
            },
          },
        ]);
      })
    );
    body.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () =>
        modal('<h2>Kayıt silinsin mi?</h2><p>Bu geri alınamaz.</p>', [
          { label: 'Vazgeç', go: reopen },
          {
            label: '🗑️ Sil',
            cls: 'red',
            go: () => {
              remove(b.dataset.del);
              reopen();
            },
          },
        ])
      )
    );
    body.querySelector('#exportBtn').addEventListener('click', () => {
      exportFile(game.world);
      toast('⬇️ Kayıt dosyası indirildi');
    });
    body.querySelector('#importFile').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const w = await importFile(file);
        game.loadWorld(w);
        document.getElementById('modal').close();
        toast(`📂 Dosyadan yüklendi: Gün ${w.day}`);
      } catch (err) {
        toast(`⚠️ ${err.message}`);
      }
    });
  });
}
