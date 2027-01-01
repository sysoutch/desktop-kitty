// settings.js — tiny persisted settings (userData/settings.json).

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  // How far the cat's mischief goes: off | pretend | gentle | playful | chaos | yolo
  // (see MISCHIEF_LEVELS in main.js). Playful by default: closing tabs loses work, so
  // the user has to pick Chaos (or YOLO) on purpose.
  mischief: 'playful',
  // Plays with tabs and windows by itself now and then (else only from the menu).
  autoPlay: true,
  // Hungry cats raid the desktop Recycle Bin: off | pretend | real. Real deletes the
  // eaten file for good, so it is never the default (the menu asks before turning it on).
  binSnacks: 'pretend',
};

let file = null;
let values = { ...DEFAULTS };

function load(dir) {
  file = path.join(dir, 'settings.json');
  try { values = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) { values = { ...DEFAULTS }; }
}

function get(key) { return values[key]; }

function set(key, value) {
  values[key] = value;
  if (!file) return;
  try { fs.writeFileSync(file, JSON.stringify(values, null, 2)); }
  catch (e) { console.log('[settings] save failed:', e.message); }
}

module.exports = { load, get, set };
