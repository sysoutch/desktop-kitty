// iconList.js — the desktop's icons (main process): their names, where they are, and
// moving one. Shared by recycleBin.js (finding the bin) and desktopIcons.js (cats playing
// with icons).
//
// The icons live in a SysListView32 inside Explorer. Its messages that take a buffer need
// that buffer inside Explorer's own process, so a small block of memory is borrowed there.
// The handle and the block are kept for a moment after use so an icon sliding across the
// screen (many moves in a row) doesn't reopen Explorer every frame. (UI Automation doesn't
// list the desktop icons on every Windows build, so it isn't used.)
//
// Coordinates: "client" = the list view's own pixels (what it stores and saves);
// "screen" = physical screen pixels.

const LVM_GETITEMCOUNT = 0x1004;
const LVM_GETITEMRECT = 0x100E;
const LVM_GETITEMPOSITION = 0x1010;
const LVM_SETITEMPOSITION32 = 0x1031;
const LVM_GETITEMSPACING = 0x1033;
const LVM_GETEXTENDEDLISTVIEWSTYLE = 0x1037;
const LVM_GETITEMTEXTW = 0x1073;
const LVS_AUTOARRANGE = 0x0100;
const LVS_EX_SNAPTOGRID = 0x00080000;
const GWL_STYLE = -16;
const LVIR_ICON = 1;
const LVITEMW_SIZE = 88;         // 64-bit layout; only iSubItem, pszText, cchTextMax are used
const REMOTE_SIZE = 4096;
const REMOTE_TEXT_AT = 256;
const NAME_MAX = 260;
const KEEP_OPEN_MS = 1500;       // reuse the Explorer handle for moves in quick succession

let w32 = null;                  // koffi functions, loaded on first use
let session = null;              // { lv, hp, mem, closeTimer }

function loadWin32() {
  if (w32 !== null) return w32;
  w32 = false;
  if (process.platform !== 'win32') return w32;
  try {
    const koffi = require('koffi');
    const u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
    koffi.struct('KITTY_ICON_POINT', { x: 'int', y: 'int' });
    w32 = {
      FindWindowW: u.func('void* __stdcall FindWindowW(str16, str16)'),
      FindWindowExW: u.func('void* __stdcall FindWindowExW(void*, void*, str16, str16)'),
      IsWindowVisible: u.func('bool __stdcall IsWindowVisible(void*)'),
      IsWindow: u.func('bool __stdcall IsWindow(void*)'),
      GetWindowLongPtrW: u.func('intptr __stdcall GetWindowLongPtrW(void*, int)'),
      SendMessageW: u.func('intptr __stdcall SendMessageW(void*, uint, uintptr, intptr)'),
      GetWindowThreadProcessId: u.func('uint __stdcall GetWindowThreadProcessId(void*, _Out_ uint*)'),
      ClientToScreen: u.func('bool __stdcall ClientToScreen(void*, _Inout_ KITTY_ICON_POINT*)'),
      OpenProcess: k.func('void* __stdcall OpenProcess(uint, bool, uint)'),
      VirtualAllocEx: k.func('uintptr __stdcall VirtualAllocEx(void*, uintptr, uintptr, uint, uint)'),
      VirtualFreeEx: k.func('bool __stdcall VirtualFreeEx(void*, uintptr, uintptr, uint)'),
      ReadProcessMemory: k.func('bool __stdcall ReadProcessMemory(void*, uintptr, _Out_ uint8_t *buf, uintptr, _Out_ uintptr*)'),
      WriteProcessMemory: k.func('bool __stdcall WriteProcessMemory(void*, uintptr, const uint8_t *buf, uintptr, _Out_ uintptr*)'),
      CloseHandle: k.func('bool __stdcall CloseHandle(void*)'),
    };
  } catch (e) {
    console.log('[icons] win32 unavailable:', e.message);
    w32 = false;
  }
  return w32;
}

function findList(f) {
  let dv = f.FindWindowExW(f.FindWindowW('Progman', null), null, 'SHELLDLL_DefView', null);
  if (!dv) {
    // Some setups move the icons into a WorkerW window behind the wallpaper.
    let w = null;
    while (!dv && (w = f.FindWindowExW(null, w, 'WorkerW', null))) dv = f.FindWindowExW(w, null, 'SHELLDLL_DefView', null);
  }
  return dv ? f.FindWindowExW(dv, null, 'SysListView32', null) : null;
}

function closeSession() {
  if (!session) return;
  const f = loadWin32();
  clearTimeout(session.closeTimer);
  if (session.mem) f.VirtualFreeEx(session.hp, session.mem, 0, 0x8000 /* release */);
  f.CloseHandle(session.hp);
  session = null;
}

// Runs fn(f, s) with the list view, an Explorer process handle and a remote buffer.
// Returns null when the desktop icons aren't there (hidden, no Explorer, ...).
function withList(fn) {
  const f = loadWin32();
  if (!f) return null;
  if (session && !f.IsWindow(session.lv)) closeSession(); // Explorer restarted
  if (!session) {
    const lv = findList(f);
    if (!lv || !f.IsWindowVisible(lv)) return null;
    const pid = [0];
    f.GetWindowThreadProcessId(lv, pid);
    // PROCESS_VM_OPERATION | VM_READ | VM_WRITE | QUERY_INFORMATION
    const hp = f.OpenProcess(0x0008 | 0x0010 | 0x0020 | 0x0400, false, pid[0]);
    if (!hp) return null;
    const mem = f.VirtualAllocEx(hp, 0, REMOTE_SIZE, 0x3000 /* commit|reserve */, 0x04 /* read/write */);
    if (!mem) { f.CloseHandle(hp); return null; }
    session = { lv, hp, mem: BigInt(mem), closeTimer: null };
  }
  clearTimeout(session.closeTimer);
  session.closeTimer = setTimeout(closeSession, KEEP_OPEN_MS);
  if (session.closeTimer.unref) session.closeTimer.unref();
  return fn(f, session);
}

function remoteWrite(f, s, buf) { f.WriteProcessMemory(s.hp, s.mem, buf, buf.length, [0]); }
function remoteRead(f, s, buf, at = s.mem) { f.ReadProcessMemory(s.hp, at, buf, buf.length, [0]); return buf; }

function itemName(f, s, i) {
  const textAt = s.mem + BigInt(REMOTE_TEXT_AT);
  const item = Buffer.alloc(LVITEMW_SIZE);
  item.writeBigUInt64LE(textAt, 24);    // pszText
  item.writeInt32LE(NAME_MAX, 32);      // cchTextMax
  remoteWrite(f, s, item);
  const len = Number(f.SendMessageW(s.lv, LVM_GETITEMTEXTW, i, s.mem));
  const text = remoteRead(f, s, Buffer.alloc(NAME_MAX * 2), textAt);
  return text.toString('utf16le', 0, Math.min(len, NAME_MAX) * 2);
}

function itemIconRect(f, s, i) {
  const r = Buffer.alloc(16);
  r.writeInt32LE(LVIR_ICON, 0);
  remoteWrite(f, s, r);
  if (!f.SendMessageW(s.lv, LVM_GETITEMRECT, i, s.mem)) return null;
  remoteRead(f, s, r);
  return { x: r.readInt32LE(0), y: r.readInt32LE(4), width: r.readInt32LE(8) - r.readInt32LE(0), height: r.readInt32LE(12) - r.readInt32LE(4) };
}

function itemPosition(f, s, i) {
  const p = Buffer.alloc(8);
  remoteWrite(f, s, p);
  if (!f.SendMessageW(s.lv, LVM_GETITEMPOSITION, i, s.mem)) return null;
  remoteRead(f, s, p);
  return { x: p.readInt32LE(0), y: p.readInt32LE(4) };
}

// Every icon: { index, name, pos (client, what Explorer stores), icon (client rect of the
// picture), screen (physical screen rect of the picture) }, plus the list's layout.
function list() {
  return withList((f, s) => {
    const origin = { x: 0, y: 0 };
    f.ClientToScreen(s.lv, origin);
    const n = Number(f.SendMessageW(s.lv, LVM_GETITEMCOUNT, 0, 0));
    const icons = [];
    for (let i = 0; i < n; i++) {
      const icon = itemIconRect(f, s, i);
      const pos = itemPosition(f, s, i);
      if (!icon || !pos) continue;
      icons.push({
        index: i,
        name: itemName(f, s, i),
        pos,
        icon,
        screen: { x: icon.x + origin.x, y: icon.y + origin.y, width: icon.width, height: icon.height },
      });
    }
    const style = Number(f.GetWindowLongPtrW(s.lv, GWL_STYLE));
    const ex = Number(f.SendMessageW(s.lv, LVM_GETEXTENDEDLISTVIEWSTYLE, 0, 0));
    const sp = Number(f.SendMessageW(s.lv, LVM_GETITEMSPACING, 0, 0)); // LOWORD cx, HIWORD cy
    return {
      origin,
      icons,
      autoArrange: !!(style & LVS_AUTOARRANGE), // Explorer puts moved icons right back
      snapToGrid: !!(ex & LVS_EX_SNAPTOGRID),
      spacing: { x: sp & 0xffff, y: (sp >>> 16) & 0xffff },
    };
  });
}

// Move icon `index` so Explorer stores it at client position pos.
function setPosition(index, pos) {
  return withList((f, s) => {
    const p = Buffer.alloc(8);
    p.writeInt32LE(Math.round(pos.x), 0);
    p.writeInt32LE(Math.round(pos.y), 4);
    remoteWrite(f, s, p);
    return !!f.SendMessageW(s.lv, LVM_SETITEMPOSITION32, index, s.mem) || true; // returns nothing useful
  }) === true;
}

module.exports = { list, setPosition };
