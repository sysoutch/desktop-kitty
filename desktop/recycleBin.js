// recycleBin.js — the desktop Recycle Bin, as hungry cats see it (main process):
// where its icon is on the desktop, what is in it, and eating one item.
//
// Eating for real deletes the item for good: its $R file (the data) and its $I file
// (the name and where it came from) are removed from the drive's $Recycle.Bin folder,
// the same as "Delete" inside the Recycle Bin window. Only the current user's own bin
// folder is touched, and every path is checked before anything is removed.
//
// The icon's position comes from the desktop's icon list (iconList.js).

const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const iconList = require('./iconList');

const ICON_CACHE_MS = 4000;      // the icon rarely moves; don't ask Explorer every frame
const ITEMS_CACHE_MS = 3000;
const DRIVE_REMOVABLE = 2, DRIVE_FIXED = 3;

let w32 = null;          // koffi functions, loaded on first use
let sid = null;          // current user's SID: names the bin folder on each drive
let title = null;        // localized "Recycle Bin"
let iconCache = null, iconAt = 0;
let itemsCache = null, itemsAt = 0;

function loadWin32() {
  if (w32 !== null) return w32;
  w32 = false;
  if (process.platform !== 'win32') return w32;
  try {
    const koffi = require('koffi');
    const k = koffi.load('kernel32.dll'), sh = koffi.load('shell32.dll');
    w32 = {
      GetLogicalDrives: k.func('uint __stdcall GetLogicalDrives()'),
      GetDriveTypeW: k.func('uint __stdcall GetDriveTypeW(str16)'),
      SHUpdateRecycleBinIcon: sh.func('void __stdcall SHUpdateRecycleBinIcon()'),
    };
  } catch (e) {
    console.log('[bin] win32 unavailable:', e.message);
    w32 = false;
  }
  return w32;
}

function userSid() {
  if (sid !== null) return sid;
  sid = '';
  try {
    const whoami = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe');
    const out = execFileSync(whoami, ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
    const s = out.trim().split(',').pop().replace(/"/g, '');
    if (/^S-1-5-21-[\d-]+$/.test(s)) sid = s;
  } catch (e) { console.log('[bin] no SID:', e.message); }
  return sid;
}

// The bin's name on the desktop is localized; ask the shell once, in the background.
function loadTitle() {
  if (title !== null) return;
  title = 'Recycle Bin';
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; (New-Object -ComObject Shell.Application).Namespace(10).Title'],
  { windowsHide: true, encoding: 'utf8' }, (err, out) => { if (!err && out.trim()) title = out.trim(); });
}

// The bin icon in physical screen pixels: { x, y, width, height }, or null when the
// desktop icons are hidden or there is no bin icon.
function iconRect() {
  const now = Date.now();
  if (now - iconAt < ICON_CACHE_MS) return iconCache;
  iconAt = now;
  loadTitle();
  const desk = iconList.list();
  const bin = desk && desk.icons.find((i) => i.name === title);
  iconCache = bin ? bin.screen : null;
  return iconCache;
}

// Local drives that can have a Recycle Bin (network drives have none).
function binDirs() {
  const f = loadWin32();
  const s = userSid();
  if (!f || !s) return [];
  const mask = f.GetLogicalDrives();
  const dirs = [];
  for (let i = 0; i < 26; i++) {
    if (!(mask & (1 << i))) continue;
    const root = String.fromCharCode(65 + i) + ':\\';
    const type = f.GetDriveTypeW(root);
    if (type !== DRIVE_FIXED && type !== DRIVE_REMOVABLE) continue;
    dirs.push(path.join(root, '$Recycle.Bin', s));
  }
  return dirs;
}

// $I file: version (8 bytes), size (8), deletion time (8), then the original path:
// version 1 has a fixed 260-char field, version 2 a char count followed by the path.
function readInfo(file) {
  const b = fs.readFileSync(file);
  if (b.length < 28) return null;
  const version = Number(b.readBigInt64LE(0));
  const size = Number(b.readBigInt64LE(8));
  let orig;
  if (version === 2) {
    const n = b.readUInt32LE(24);
    orig = b.toString('utf16le', 28, Math.min(b.length, 28 + n * 2));
  } else {
    orig = b.toString('utf16le', 24, Math.min(b.length, 24 + 520));
  }
  orig = orig.replace(/\0.*$/s, '');
  return { orig, size };
}

// Everything in the bin: [{ name, size, data, info }] (data = $R path, info = $I path).
function items() {
  const now = Date.now();
  if (itemsCache && now - itemsAt < ITEMS_CACHE_MS) return itemsCache;
  const out = [];
  for (const dir of binDirs()) {
    let names;
    try { names = fs.readdirSync(dir); } catch (e) { continue; }
    for (const n of names) {
      if (!n.startsWith('$I')) continue;
      const data = path.join(dir, '$R' + n.slice(2));
      if (!fs.existsSync(data)) continue; // leftover record without its file
      try {
        const inf = readInfo(path.join(dir, n));
        if (inf) out.push({ name: path.basename(inf.orig) || n, size: inf.size, data, info: path.join(dir, n) });
      } catch (e) { /* unreadable record: skip it */ }
    }
  }
  itemsCache = out;
  itemsAt = now;
  return out;
}

// Both paths must be a $R/$I pair directly inside one of the user's bin folders.
function safeToRemove(item) {
  const dir = path.dirname(item.data);
  return binDirs().some((d) => d.toLowerCase() === dir.toLowerCase())
    && path.dirname(item.info).toLowerCase() === dir.toLowerCase()
    && path.basename(item.data).startsWith('$R')
    && path.basename(item.info).startsWith('$I')
    && path.basename(item.data).slice(2) === path.basename(item.info).slice(2);
}

// A cat eats one item. real=false only picks one (nothing is deleted). `only` limits
// the choice to names starting with it (tests use it to keep away from real files).
// Returns { ok, name, size, real, left } or { ok: false, reason }.
function eat({ real, only } = {}) {
  let list = items();
  if (only) list = list.filter((i) => i.name.startsWith(only));
  if (!list.length) return { ok: false, reason: 'empty', left: items().length };
  const item = list[Math.floor(Math.random() * list.length)];
  if (real) {
    if (!safeToRemove(item)) return { ok: false, reason: 'unsafe path' };
    try {
      fs.rmSync(item.data, { recursive: true, force: true });
      fs.rmSync(item.info, { force: true });
    } catch (e) {
      return { ok: false, reason: e.code || e.message };
    }
    itemsCache = null;
    const f = loadWin32();
    if (f) f.SHUpdateRecycleBinIcon(); // the desktop icon shows empty when it is
  }
  return { ok: true, name: item.name, size: item.size, real: !!real, left: items().length };
}

module.exports = { iconRect, items, eat, safeToRemove };
