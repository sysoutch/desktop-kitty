// recycleBin.js — the desktop Recycle Bin, as hungry cats see it (main process):
// where its icon is on the desktop, what is in it, and eating one item.
//
// Eating for real deletes the item for good: its $R file (the data) and its $I file
// (the name and where it came from) are removed from the drive's $Recycle.Bin folder,
// the same as "Delete" inside the Recycle Bin window. Only the current user's own bin
// folder is touched, and every path is checked before anything is removed.
//
// The icon's position comes straight from the desktop's icon list (a SysListView32 in
// Explorer): its messages need their buffers inside Explorer's process, so a small block
// of memory is borrowed there for each look. (UI Automation doesn't list the desktop
// icons on every Windows build.)

const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const ICON_CACHE_MS = 4000;      // the icon rarely moves; don't ask Explorer every frame
const ITEMS_CACHE_MS = 3000;
const LVM_GETITEMCOUNT = 0x1004;
const LVM_GETITEMRECT = 0x100E;
const LVM_GETITEMTEXTW = 0x1073;
const LVIR_ICON = 1;
const LVITEMW_SIZE = 88;         // 64-bit layout; only iSubItem, pszText, cchTextMax are used
const REMOTE_SIZE = 4096;
const REMOTE_TEXT_AT = 256;
const NAME_MAX = 260;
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
    const u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll'), sh = koffi.load('shell32.dll');
    const POINT = koffi.struct('KITTY_BIN_POINT', { x: 'int', y: 'int' });
    w32 = {
      koffi,
      FindWindowW: u.func('void* __stdcall FindWindowW(str16, str16)'),
      FindWindowExW: u.func('void* __stdcall FindWindowExW(void*, void*, str16, str16)'),
      IsWindowVisible: u.func('bool __stdcall IsWindowVisible(void*)'),
      SendMessageW: u.func('intptr __stdcall SendMessageW(void*, uint, uintptr, intptr)'),
      GetWindowThreadProcessId: u.func('uint __stdcall GetWindowThreadProcessId(void*, _Out_ uint*)'),
      ClientToScreen: u.func('bool __stdcall ClientToScreen(void*, _Inout_ KITTY_BIN_POINT*)'),
      OpenProcess: k.func('void* __stdcall OpenProcess(uint, bool, uint)'),
      VirtualAllocEx: k.func('uintptr __stdcall VirtualAllocEx(void*, uintptr, uintptr, uint, uint)'),
      VirtualFreeEx: k.func('bool __stdcall VirtualFreeEx(void*, uintptr, uintptr, uint)'),
      ReadProcessMemory: k.func('bool __stdcall ReadProcessMemory(void*, uintptr, _Out_ uint8_t *buf, uintptr, _Out_ uintptr*)'),
      WriteProcessMemory: k.func('bool __stdcall WriteProcessMemory(void*, uintptr, const uint8_t *buf, uintptr, _Out_ uintptr*)'),
      CloseHandle: k.func('bool __stdcall CloseHandle(void*)'),
      GetLogicalDrives: k.func('uint __stdcall GetLogicalDrives()'),
      GetDriveTypeW: k.func('uint __stdcall GetDriveTypeW(str16)'),
      SHUpdateRecycleBinIcon: sh.func('void __stdcall SHUpdateRecycleBinIcon()'),
      POINT,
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

function desktopList(f) {
  let dv = f.FindWindowExW(f.FindWindowW('Progman', null), null, 'SHELLDLL_DefView', null);
  if (!dv) {
    // Some setups move the icons into a WorkerW window behind the wallpaper.
    let w = null;
    while (!dv && (w = f.FindWindowExW(null, w, 'WorkerW', null))) dv = f.FindWindowExW(w, null, 'SHELLDLL_DefView', null);
  }
  return dv ? f.FindWindowExW(dv, null, 'SysListView32', null) : null;
}

// The bin icon in physical screen pixels: { x, y, width, height }, or null when the
// desktop icons are hidden or there is no bin icon.
function iconRect() {
  const now = Date.now();
  if (now - iconAt < ICON_CACHE_MS) return iconCache;
  iconAt = now;
  iconCache = null;
  const f = loadWin32();
  if (!f) return null;
  loadTitle();
  const lv = desktopList(f);
  if (!lv || !f.IsWindowVisible(lv)) return null;
  const pid = [0];
  f.GetWindowThreadProcessId(lv, pid);
  // PROCESS_VM_OPERATION | VM_READ | VM_WRITE | QUERY_INFORMATION
  const hp = f.OpenProcess(0x0008 | 0x0010 | 0x0020 | 0x0400, false, pid[0]);
  if (!hp) return null;
  const mem = f.VirtualAllocEx(hp, 0, REMOTE_SIZE, 0x3000 /* commit|reserve */, 0x04 /* read/write */);
  try {
    if (!mem) return null;
    const n = Number(f.SendMessageW(lv, LVM_GETITEMCOUNT, 0, 0));
    const textAt = BigInt(mem) + BigInt(REMOTE_TEXT_AT);
    for (let i = 0; i < n; i++) {
      const item = Buffer.alloc(LVITEMW_SIZE);
      item.writeBigUInt64LE(textAt, 24);    // pszText
      item.writeInt32LE(NAME_MAX, 32);      // cchTextMax
      f.WriteProcessMemory(hp, mem, item, item.length, [0]);
      const len = Number(f.SendMessageW(lv, LVM_GETITEMTEXTW, i, mem));
      const text = Buffer.alloc(NAME_MAX * 2);
      f.ReadProcessMemory(hp, textAt, text, text.length, [0]);
      if (text.toString('utf16le', 0, Math.min(len, NAME_MAX) * 2) !== title) continue;
      const r = Buffer.alloc(16);
      r.writeInt32LE(LVIR_ICON, 0);
      f.WriteProcessMemory(hp, mem, r, r.length, [0]);
      if (!f.SendMessageW(lv, LVM_GETITEMRECT, i, mem)) return null;
      f.ReadProcessMemory(hp, mem, r, r.length, [0]);
      const p = { x: r.readInt32LE(0), y: r.readInt32LE(4) };
      f.ClientToScreen(lv, p);
      iconCache = { x: p.x, y: p.y, width: r.readInt32LE(8) - r.readInt32LE(0), height: r.readInt32LE(12) - r.readInt32LE(4) };
      return iconCache;
    }
    return null;
  } finally {
    if (mem) f.VirtualFreeEx(hp, mem, 0, 0x8000 /* release */);
    f.CloseHandle(hp);
  }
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
