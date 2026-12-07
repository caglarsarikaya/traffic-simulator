// Saved games in the browser (localStorage): an autosave, 3 manual slots,
// and export/import as a JSON file for backups or moving to another device.
import { World } from './world.js';
import { TOWN_LEVELS } from './data.js';

const PREFIX = 'ghosttown:';
const LEGACY_KEY = 'ghosttown-save-v1';
export const AUTO = 'auto';
export const SLOTS = ['slot1', 'slot2', 'slot3'];
const FILE_KIND = 'ghost-town-save';

/**
 * @typedef {object} SaveMeta
 * @property {number} savedAt ms since epoch
 * @property {number} day
 * @property {string} town town level name
 * @property {number} money
 */

/** @returns {SaveMeta} */
function metaOf(world) {
  return { savedAt: Date.now(), day: world.day, town: TOWN_LEVELS[world.level].name, money: Math.floor(world.money) };
}

function read(slot) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + slot) || 'null');
  } catch {
    return null;
  }
}

// Older builds kept a single save under another key: move it to the autosave.
function migrate() {
  const old = localStorage.getItem(LEGACY_KEY);
  if (!old || localStorage.getItem(PREFIX + AUTO)) return;
  try {
    const world = new World(JSON.parse(old));
    localStorage.setItem(PREFIX + AUTO, JSON.stringify({ meta: metaOf(world), data: world.save() }));
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* unreadable: leave it */
  }
}
migrate();

/** Save the world into a slot. Returns '' or an error message. */
export function saveTo(slot, world) {
  try {
    localStorage.setItem(PREFIX + slot, JSON.stringify({ meta: metaOf(world), data: world.save() }));
    return '';
  } catch (err) {
    console.warn('Save failed', err);
    return 'Kaydedilemedi: tarayıcı hafızası dolu ya da kapalı';
  }
}

/** @returns {World|null} */
export function loadFrom(slot) {
  const s = read(slot);
  if (!s) return null;
  try {
    return new World(s.data);
  } catch (err) {
    console.warn('Save could not be loaded', err);
    return null;
  }
}

/** @returns {SaveMeta|null} */
export function metaFor(slot) {
  return read(slot)?.meta || null;
}

export function remove(slot) {
  localStorage.removeItem(PREFIX + slot);
}

export const hasAnySave = () => [AUTO, ...SLOTS].some((s) => localStorage.getItem(PREFIX + s));

/** Download the town as a .json file. */
export function exportFile(world) {
  const blob = new Blob([JSON.stringify({ kind: FILE_KIND, meta: metaOf(world), data: world.save() })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `manhattan-lord-gun${world.day}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Read a file chosen by the player. Resolves to a World, or rejects with a message. */
export async function importFile(file) {
  let s;
  try {
    s = JSON.parse(await file.text());
  } catch {
    throw new Error('Bu dosya okunamadı');
  }
  if (s?.kind !== FILE_KIND || !s.data) throw new Error('Bu bir Manhattan Lord kayıt dosyası değil');
  try {
    return new World(s.data);
  } catch {
    throw new Error('Kayıt dosyası bozuk ya da bu sürümle uyumsuz');
  }
}
