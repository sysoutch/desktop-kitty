// tabScanner.js — main-process side of tab mischief.
// Runs tabHelper.ps1 (Windows UI Automation) as one long-lived PowerShell process and
// talks to it with one JSON line per request. Windows only; elsewhere every call fails soft.

const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

const REQUEST_TIMEOUT_MS = 6000;
const RESTART_DELAY_MS = 3000;

let child = null;
let nextId = 1;
const pending = new Map(); // id -> { resolve, timer }
let ready = false;
let stopped = false;

function start() {
  if (process.platform !== 'win32' || child) return;
  stopped = false;
  // In a packaged build the script is unpacked next to app.asar (PowerShell can't read
  // files inside the asar archive).
  const script = path.join(__dirname, 'tabHelper.ps1').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8');
  child.stdin.setDefaultEncoding('utf8');
  readline.createInterface({ input: child.stdout }).on('line', onLine);
  child.stderr.on('data', (d) => console.log('[tabs] helper stderr:', String(d).trim()));
  child.on('exit', (code) => {
    console.log('[tabs] helper exited', code);
    child = null;
    ready = false;
    for (const [, p] of pending) { clearTimeout(p.timer); p.resolve({ ok: false, error: 'helper exited' }); }
    pending.clear();
    if (!stopped) setTimeout(start, RESTART_DELAY_MS);
  });
}

function onLine(line) {
  let msg;
  try { msg = JSON.parse(line.replace(/^\uFEFF/, '')); } catch (e) { return; }
  if (msg.id === 0) { ready = true; console.log('[tabs] helper ready'); return; }
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  clearTimeout(p.timer);
  p.resolve(msg);
}

// Send one command; always resolves with { ok, result | error }.
function request(cmd) {
  return new Promise((resolve) => {
    if (!child) { resolve({ ok: false, error: 'helper not running' }); return; }
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: 'timeout' });
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, { resolve, timer });
    child.stdin.write(JSON.stringify({ id, ...cmd }) + '\n');
  });
}

function stop() {
  stopped = true;
  if (child) { try { child.kill(); } catch (e) {} child = null; }
}

module.exports = {
  start,
  stop,
  isReady: () => ready,
  listTabs: (hwnd) => request({ cmd: 'tabs', hwnd }),
  selectTab: (hwnd, tab) => request({ cmd: 'select', hwnd, name: tab.name, x: tab.sx, y: tab.sy }),
  closeTab: (hwnd, tab) => request({ cmd: 'close', hwnd, name: tab.name, x: tab.sx, y: tab.sy }),
  moveActiveTab: (dir) => request({ cmd: 'move', dir }),
  cycleTabs: (n) => request({ cmd: 'cycle', n }),
};
