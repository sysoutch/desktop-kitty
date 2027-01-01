// windowTracker.js
// Reads the desktop's windows through the Windows API (koffi): every visible top-level
// window in z-order (for perching), the foreground window, and the user's idle time.
// Degrades gracefully (empty / null) if koffi is unavailable or we're not on Windows.

let koffi = null;
let fns = null;
let available = false;

const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_TRANSPARENT = 0x00000020;
const WS_EX_NOACTIVATE = 0x08000000;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;
const WM_SYSCOMMAND = 0x0112;
// WM_SYSCOMMAND codes: the same as pressing the caption buttons, so apps still ask
// about unsaved work when the cat closes them.
const SYS_COMMANDS = { minimize: 0xF020, maximize: 0xF030, restore: 0xF120, close: 0xF060 };
// Windows smaller than this are popups/tooltips, not ledges.
const MIN_WIDTH = 120;
const MIN_HEIGHT = 80;
// Desktop and taskbar windows are no perches.
const SKIP_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow']);

function init() {
  if (available) return true;
  if (process.platform !== 'win32') {
    console.log('[tracker] not windows, tracking disabled');
    return false;
  }
  try {
    koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const dwmapi = koffi.load('dwmapi.dll');

    // RECT struct so GetWindowRect can fill it as an _Out_ param.
    koffi.struct('RECT', {
      left: 'long',
      top: 'long',
      right: 'long',
      bottom: 'long',
    });
    // LASTINPUTINFO for GetLastInputInfo (cbSize must be set before the call).
    koffi.struct('LASTINPUTINFO', {
      cbSize: 'uint',
      dwTime: 'uint',
    });
    const EnumProc = koffi.proto('int __stdcall EnumWindowsProc(void *hwnd, intptr_t lParam)');

    fns = {
      GetForegroundWindow: user32.func('void *__stdcall GetForegroundWindow()'),
      GetWindowRect: user32.func('int __stdcall GetWindowRect(void *hwnd, _Out_ RECT *rect)'),
      IsWindowVisible: user32.func('int __stdcall IsWindowVisible(void *hwnd)'),
      IsIconic: user32.func('int __stdcall IsIconic(void *hwnd)'),
      IsZoomed: user32.func('int __stdcall IsZoomed(void *hwnd)'),
      PostMessageW: user32.func('int __stdcall PostMessageW(intptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)'),
      GetShellWindow: user32.func('void *__stdcall GetShellWindow()'),
      GetWindowLongPtrW: user32.func('intptr_t __stdcall GetWindowLongPtrW(void *hwnd, int index)'),
      GetWindowTextLengthW: user32.func('int __stdcall GetWindowTextLengthW(void *hwnd)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(void *hwnd, void *buf, int max)'),
      GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, void *pid)'),
      EnumWindows: user32.func('int __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)'),
      DwmGetWindowAttribute: dwmapi.func('long __stdcall DwmGetWindowAttribute(void *hwnd, uint32_t attr, void *out, uint32_t size)'),
      GetLastInputInfo: user32.func('int __stdcall GetLastInputInfo(_Inout_ LASTINPUTINFO *info)'),
      GetTickCount: kernel32.func('uint __stdcall GetTickCount()'),
    };
    available = true;
    console.log('[tracker] koffi window tracking ready');
    return true;
  } catch (err) {
    console.error('[tracker] failed to init:', err && err.message ? err.message : err);
    available = false;
    return false;
  }
}

// Convert a koffi pointer result to a stable string id (or null if null pointer).
function ptrId(p) {
  if (p == null) return null;
  try {
    const a = koffi.address(p);
    return a === 0n ? null : a.toString();
  } catch (e) {
    const n = Number(p);
    return n === 0 ? null : String(p);
  }
}

// The visible frame: DWM's extended frame bounds leave out the invisible resize borders
// that GetWindowRect includes, so the cat stands exactly on the window's top line.
function frameRect(hwnd) {
  const buf = Buffer.alloc(16);
  if (fns.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, buf, 16) === 0) {
    const l = buf.readInt32LE(0), t = buf.readInt32LE(4), r = buf.readInt32LE(8), b = buf.readInt32LE(12);
    return { x: l, y: t, width: r - l, height: b - t };
  }
  const rect = {};
  fns.GetWindowRect(hwnd, rect);
  return { x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top };
}

function isCloaked(hwnd) {
  const buf = Buffer.alloc(4);
  return fns.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, buf, 4) === 0 && buf.readUInt32LE(0) !== 0;
}

function className(hwnd) {
  const buf = Buffer.alloc(512);
  const n = fns.GetClassNameW(hwnd, buf, 256);
  return n > 0 ? buf.toString('utf16le', 0, n * 2) : '';
}

function processId(hwnd) {
  const buf = Buffer.alloc(4);
  fns.GetWindowThreadProcessId(hwnd, buf);
  return buf.readUInt32LE(0);
}

// All windows a cat could stand on, topmost first: [{ id, x, y, width, height }].
// skipPid = our own process (the overlay itself).
function listWindows(skipPid) {
  if (!available) return [];
  const out = [];
  try {
    fns.EnumWindows((hwnd) => {
      try {
        if (!fns.IsWindowVisible(hwnd) || fns.IsIconic(hwnd)) return 1;
        const ex = Number(fns.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
        if (ex & WS_EX_TOOLWINDOW) return 1;
        // Click-through overlays (other desktop widgets, GPU monitors) are not real windows.
        if ((ex & WS_EX_TRANSPARENT) || ((ex & WS_EX_NOACTIVATE) && fns.GetWindowTextLengthW(hwnd) === 0)) return 1;
        if (fns.GetWindowTextLengthW(hwnd) === 0) return 1;
        if (isCloaked(hwnd)) return 1;
        if (skipPid && processId(hwnd) === skipPid) return 1;
        if (SKIP_CLASSES.has(className(hwnd))) return 1;
        const r = frameRect(hwnd);
        if (r.width < MIN_WIDTH || r.height < MIN_HEIGHT) return 1;
        out.push({ id: ptrId(hwnd), ...r, maximized: !!fns.IsZoomed(hwnd) });
      } catch (e) { /* skip this window */ }
      return 1;
    }, 0);
  } catch (err) {
    return [];
  }
  return out;
}

// Id of the focused window (or null).
function getForegroundId() {
  if (!available) return null;
  try {
    const hwnd = fns.GetForegroundWindow();
    const id = ptrId(hwnd);
    const shellId = ptrId(fns.GetShellWindow());
    return id && id !== shellId ? id : null;
  } catch (err) {
    return null;
  }
}

// Milliseconds since the user last touched mouse or keyboard (0 if unknown, so callers
// that wait for an idle user stay careful).
function getIdleMs() {
  if (!available) return 0;
  try {
    const info = { cbSize: 8, dwTime: 0 };
    if (!fns.GetLastInputInfo(info)) return 0;
    // Both are 32-bit tick counts; >>> 0 keeps the difference right across wrap-around.
    return (fns.GetTickCount() - info.dwTime) >>> 0;
  } catch (err) {
    return 0;
  }
}

// Press a caption button of window `id` (decimal handle string): minimize | maximize |
// restore | close. Returns true if the message was posted.
function windowCommand(id, cmd) {
  if (!available || !SYS_COMMANDS[cmd]) return false;
  try {
    return !!fns.PostMessageW(BigInt(id), WM_SYSCOMMAND, SYS_COMMANDS[cmd], 0);
  } catch (err) {
    console.log('[tracker] windowCommand failed:', err.message);
    return false;
  }
}

module.exports = { init, listWindows, windowCommand, getForegroundId, getIdleMs, isAvailable: () => available };
