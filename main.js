const { app, BrowserWindow, ipcMain, screen, Menu, Tray, nativeImage, dialog } = require('electron');
const path = require('path');
const tracker = require('./windowTracker');
const tabScanner = require('./tabs/tabScanner');
const settings = require('./settings');
const recycleBin = require('./desktop/recycleBin');
const desktopIcons = require('./desktop/desktopIcons');

// Same data folder for `npm start` and the installed app (the packaged build would use
// its product name, "Desktop Kitty", and start without your cats).
app.setPath('userData', path.join(app.getPath('appData'), 'desktop-kitty'));

let win = null;
let overlayBounds = null;
let trackerTimer = null;
let onTopTimer = null;
let lastKey = '';
let lastWindows = []; // perchable windows in overlay coords, topmost first
let chaseMode = false; // "Chase the cursor" (not saved: it would be tiring on every start)
let tray = null;
let catsHidden = false;  // tray: Hide cats (overlay hidden, animation stopped)
let catsPaused = false;  // tray: Pause (cats nap where they are and leave everything alone)
let catCount = 1;        // reported by the renderer, for "Adopt a cat" (max MAX_CATS)
const MAX_CATS = 6;      // same limit as renderer/household.js

const TRACK_INTERVAL_MS = 160;
// The cat only starts tab mischief on its own after the user left mouse and keyboard
// alone this long, so it never fights the user for a tab.
const AUTO_TAB_IDLE_MS = 3000;
// Moving a tab sends Ctrl+Shift+PgUp/PgDn; never while the user is typing.
const MOVE_TAB_IDLE_MS = 600;
// Native menus open with their top-left corner at the point; this centers it under the cat.
const MENU_HALF_WIDTH = 90;
const MENU_GAP_BELOW_CAT = 10;

// Each level allows everything of the levels above it plus its own actions.
// "pretend" plays every game but nothing really happens.
const MISCHIEF_LEVELS = [
  { id: 'off', label: 'Off', allows: [] },
  { id: 'pretend', label: 'Just pretend (nothing really happens)', allows: [] },
  { id: 'gentle', label: 'Gentle: switches tabs', allows: ['select'] },
  { id: 'playful', label: 'Playful: + reorders tabs and desktop icons, minimizes and maximizes', allows: ['move', 'minimize', 'maximize', 'restore', 'icons'] },
  { id: 'chaos', label: 'Chaos: + closes tabs', allows: ['close'] },
  { id: 'yolo', label: 'YOLO: + closes windows', allows: ['closeWindow'] },
];

// Union of all displays = the full virtual screen, so the overlay (and the cat)
// can roam every monitor, not just the primary one.
function virtualBounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of screen.getAllDisplays()) {
    const b = d.bounds;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// Each monitor in overlay-local coords, with its work area (screen minus taskbar),
// so the cat's floor and climbing walls follow the monitor it is on.
function localDisplays() {
  const b = overlayBounds;
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({
    primary: d.id === primaryId,
    x: d.bounds.x - b.x,
    y: d.bounds.y - b.y,
    width: d.bounds.width,
    height: d.bounds.height,
    workX: d.workArea.x - b.x,
    workY: d.workArea.y - b.y,
    workWidth: d.workArea.width,
    workHeight: d.workArea.height,
  }));
}

// Windows clamps a new window to the primary monitor's work area, which left part of a
// multi-monitor desktop without overlay (the cat got cut off there). Setting the bounds
// again after the window exists gives it the full virtual screen.
function fitOverlay() {
  if (!win || win.isDestroyed()) return;
  overlayBounds = virtualBounds();
  win.setBounds(overlayBounds);
  win.webContents.send('displays', localDisplays());
  lastKey = ''; // re-send the perch in the new coordinates
}

function createWindow() {
  overlayBounds = virtualBounds();
  const b = overlayBounds; // full virtual screen, Win32 coords

  win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
  // Don't let Chromium throttle the renderer for an always-on-top overlay window.
  try { win.webContents.setBackgroundThrottling(false); } catch (e) {}

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.webContents.on('console-message', (e, level, message) => {
    console.log('[renderer:' + level + ']', message);
  });
  win.webContents.on('did-fail-load', (e, code, desc, url) => {
    console.log('[did-fail-load]', code, desc, url);
  });
  win.webContents.on('render-process-gone', (e, details) => {
    console.log('[render-process-gone]', JSON.stringify(details));
  });

  win.once('ready-to-show', () => {
    console.log('[main] ready-to-show, showing window');
    win.showInactive();
    fitOverlay();
    console.log('[main] overlay bounds', JSON.stringify(win.getBounds()));
    win.setIgnoreMouseEvents(true, { forward: true });
    sendMischief();
    if (catsPaused) win.webContents.send('cats-paused', true);
    startTracking();
    tabScanner.start();
  });

  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(ev, fitOverlay);
  }

  onTopTimer = setInterval(() => {
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver');
  }, 4000);

  win.on('closed', () => { console.log('[main] overlay window closed'); win = null; stopTracking(); tabScanner.stop(); });
  win.webContents.on('render-process-gone', (e, d) => console.log('[main] renderer gone:', d.reason, d.exitCode));
}

// Win32 reports physical pixels; the overlay works in DIPs relative to its own origin.
function toLocal(rect) {
  const d = screen.screenToDipRect(null, rect);
  return { x: d.x - overlayBounds.x, y: d.y - overlayBounds.y, width: d.width, height: d.height };
}

// Every visible window in overlay-local coords, topmost first. The overlay spans the
// whole virtual screen, so a window on any monitor is a valid perch.
function localWindows() {
  const b = overlayBounds;
  const out = [];
  for (const w of tracker.listWindows(process.pid)) {
    const l = toLocal(w);
    const overlaps = l.x < b.width && l.x + l.width > 0 && l.y < b.height && l.y + l.height > 0;
    if (overlaps) out.push({ id: w.id, x: Math.round(l.x), y: Math.round(l.y), width: Math.round(l.width), height: Math.round(l.height), maximized: w.maximized });
  }
  return out;
}

// The renderer gets the full window stack whenever anything moves; the cat decides
// itself where to stand (it no longer follows the focused window).
function startTracking() {
  tracker.init();
  trackerTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const windows = localWindows();
    const foreground = tracker.getForegroundId();
    const key = foreground + '|' + windows.map((w) => `${w.id}:${w.x},${w.y},${w.width},${w.height},${w.maximized}`).join(';');
    if (key !== lastKey) {
      lastKey = key;
      lastWindows = windows;
      win.webContents.send('windows', { windows, foreground });
    }
  }, TRACK_INTERVAL_MS);
}

function stopTracking() {
  if (trackerTimer) { clearInterval(trackerTimer); trackerTimer = null; }
  if (onTopTimer) { clearInterval(onTopTimer); onTopTimer = null; }
}

ipcMain.on('set-ignore-mouse', (e, ignore) => {
  if (win && !win.isDestroyed()) {
    if (ignore) win.setIgnoreMouseEvents(true, { forward: true });
    else win.setIgnoreMouseEvents(false);
  }
});

function mischiefState() {
  return { level: settings.get('mischief'), autoPlay: !!settings.get('autoPlay') };
}

function sendMischief() {
  if (win && !win.isDestroyed()) win.webContents.send('mischief', mischiefState());
}

function setSetting(key, value) {
  settings.set(key, value);
  sendMischief();
  refreshTray();
}

// The cats (coats, ages, food and water, bonds) are saved here so they survive restarts.
ipcMain.on('household-save', (e, data) => {
  if (data && Array.isArray(data.cats)) settings.set('household', data);
});
ipcMain.handle('household-get', () => settings.get('household') || null);
// Older versions saved one cat's food and water as 'needs'; read once when migrating.
ipcMain.handle('needs-get', () => settings.get('needs') || null);

// "Food ▮▮▮▯▯" style meter for the menu's status line.
function meter(v) {
  const n = Math.round(Math.max(0, Math.min(1, v)) * 5);
  return '\u25AE'.repeat(n) + '\u25AF'.repeat(5 - n);
}

// ---------- menu pieces shared by the cat menu and the tray ----------
function setChase(on) {
  chaseMode = !!on;
  if (win && !win.isDestroyed()) win.webContents.send('chase-mode', chaseMode);
  refreshTray();
}

function chaseItem() {
  return { label: 'Chase the cursor', type: 'checkbox', checked: chaseMode, click: (item) => setChase(item.checked) };
}

function mischiefItem() {
  const { level, autoPlay } = mischiefState();
  return {
    label: 'Mischief',
    submenu: [
      ...MISCHIEF_LEVELS.map((m) => ({
        label: m.label, type: 'radio', checked: level === m.id, click: () => setSetting('mischief', m.id),
      })),
      { type: 'separator' },
      { label: 'Plays on its own', type: 'checkbox', checked: autoPlay, enabled: level !== 'off', click: (item) => setSetting('autoPlay', item.checked) },
    ],
  };
}

// Hungry cats raid the desktop Recycle Bin. "Really eat them" deletes files for good,
// so it asks first.
const BIN_MODES = [
  { id: 'off', label: 'Off' },
  { id: 'pretend', label: 'Pretend (the files stay)' },
  { id: 'real', label: 'Really eat them (gone for good)' },
];

function setBinMode(mode) {
  if (mode === 'real' && settings.get('binSnacks') !== 'real') {
    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Desktop Kitty',
      message: 'Let the cats really eat files from the Recycle Bin?',
      detail: 'When a cat is hungry it takes one item out of your Recycle Bin and eats it. '
        + 'That item is deleted for good and can\'t be restored.',
      buttons: ['Let them eat', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (choice !== 0) { refreshTray(); return; }
  }
  settings.set('binSnacks', mode);
  refreshTray();
}

function binItem() {
  const mode = settings.get('binSnacks');
  return {
    label: 'Recycle Bin snacks',
    submenu: BIN_MODES.map((m) => ({ label: m.label, type: 'radio', checked: mode === m.id, click: () => setBinMode(m.id) })),
  };
}

// "Just pretend" mischief also keeps the Recycle Bin untouched.
function binEatsForReal() {
  return settings.get('binSnacks') === 'real' && settings.get('mischief') !== 'pretend';
}

// Tests set KITTY_BIN_ONLY to a name prefix so the cats only eat the test's own files.
const BIN_ONLY = process.env.KITTY_BIN_ONLY || null;

// What a cat needs to plan a raid: the mode, how much is in the bin, and where the
// icon is (overlay coords; null when the desktop icons are hidden).
ipcMain.handle('bin-info', () => {
  const mode = settings.get('binSnacks');
  if (mode === 'off') return { mode };
  let icon = null, count = 0;
  try {
    const r = recycleBin.iconRect();
    if (r) icon = toLocal(r);
    const list = recycleBin.items();
    count = BIN_ONLY ? list.filter((i) => i.name.startsWith(BIN_ONLY)).length : list.length;
  } catch (e) { console.log('[bin] info failed:', e.message); }
  return { mode, count, icon };
});

// The cat's paw is in the bin: take one item out (and delete it when eating for real).
ipcMain.handle('bin-eat', () => {
  if (settings.get('binSnacks') === 'off') return { ok: false, reason: 'off' };
  try { return recycleBin.eat({ real: binEatsForReal(), only: BIN_ONLY }); }
  catch (e) { return { ok: false, reason: e.message }; }
});

// ---------- desktop icons ----------
// Cats bat, carry and swap desktop icons (Playful and up; "Just pretend" only bats).
// Where each icon lived before a cat first moved it is kept in settings so the menu can
// put them all back.
const iconHome = () => settings.get('iconHome') || {};

function toScreenPoint(p) {
  return screen.dipToScreenPoint({ x: p.x + overlayBounds.x, y: p.y + overlayBounds.y });
}

ipcMain.handle('icons-get', () => {
  const level = settings.get('mischief');
  if (level === 'off') return { ok: false, reason: 'off' };
  const st = desktopIcons.state();
  if (!st) return { ok: false, reason: 'no icons' };
  return {
    ok: true,
    canMove: modeAllows('icons') && !st.autoArrange,
    autoArrange: st.autoArrange,
    icons: st.icons.map((i) => ({ name: i.name, ...toLocal(i.rect) })),
  };
});

// { name, x, y, final }: the picture's top-left in overlay coords. Returns its new rect.
ipcMain.handle('icons-move', (e, { name, x, y, final }) => {
  if (!modeAllows('icons')) return { ok: false, reason: 'not allowed' };
  const p = toScreenPoint({ x, y });
  const d = screen.getDisplayNearestPoint(screen.screenToDipPoint(p));
  const area = screen.dipToScreenRect(null, d.workArea);
  const home = { ...iconHome() }; // a copy: compared with the saved one below
  const before = Object.keys(home).length;
  const r = desktopIcons.move(name, p, !!final, area, home);
  if (Object.keys(home).length !== before) { settings.set('iconHome', home); refreshTray(); }
  if (!r) return { ok: false, reason: 'could not move' };
  if (final) console.log('[icons] put down', name, 'at', r.x, r.y);
  return { ok: true, ...toLocal(r) };
});

function restoreIcons() {
  const n = desktopIcons.restore(iconHome());
  console.log('[icons] put back', n);
  settings.set('iconHome', {});
  refreshTray();
}

function restoreIconsItem() {
  return { label: 'Put the desktop icons back', enabled: Object.keys(iconHome()).length > 0, click: restoreIcons };
}

// ---------- tray ----------
// Start with Windows: the dev build starts electron.exe with the app folder as argument.
// `name` is what Windows shows under Startup apps (default would be "electron.app.Electron").
const LOGIN_ITEM_NAME = 'Desktop Kitty';
const quoteIfSpaced = (p) => (p.includes(' ') ? `"${p}"` : p);
function loginItemOptions() {
  if (app.isPackaged) return { name: LOGIN_ITEM_NAME };
  return { name: LOGIN_ITEM_NAME, path: quoteIfSpaced(process.execPath), args: [quoteIfSpaced(app.getAppPath())] };
}
// getLoginItemSettings() ignores `name` and checks the default one, so look for our own
// entry in launchItems instead.
function autostartOn() {
  const { launchItems = [] } = app.getLoginItemSettings(loginItemOptions());
  return launchItems.some((i) => i.name === LOGIN_ITEM_NAME && i.enabled);
}
function setAutostart(on) {
  app.setLoginItemSettings({ openAtLogin: !!on, ...loginItemOptions() });
  refreshTray();
}

function setHidden(hidden) {
  catsHidden = !!hidden;
  if (win && !win.isDestroyed()) {
    win.webContents.send('cats-visible', !catsHidden);
    if (catsHidden) win.hide();
    else { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); }
  }
  refreshTray();
}

function setPaused(paused) {
  catsPaused = !!paused;
  if (win && !win.isDestroyed()) win.webContents.send('cats-paused', catsPaused);
  refreshTray();
}

function trayMenu() {
  const many = catCount > 1;
  return Menu.buildFromTemplate([
    { label: catsHidden ? (many ? 'Show the cats' : 'Show the cat') : (many ? 'Hide the cats' : 'Hide the cat'), click: () => setHidden(!catsHidden) },
    { label: 'Pause (nap time, no mischief)', type: 'checkbox', checked: catsPaused, click: (item) => setPaused(item.checked) },
    { type: 'separator' },
    chaseItem(),
    mischiefItem(),
    binItem(),
    restoreIconsItem(),
    {
      label: catCount >= MAX_CATS ? `Adopt a cat (${MAX_CATS} is the limit)` : 'Adopt a cat',
      enabled: catCount < MAX_CATS,
      click: () => { if (catsHidden) setHidden(false); win.webContents.send('cat-menu', 'adopt'); },
    },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: autostartOn(), click: (item) => setAutostart(item.checked) },
    { type: 'separator' },
    { label: 'Quit Desktop Kitty', click: () => quitBecause('tray menu') },
  ]);
}

function trayTooltip() {
  const cats = catCount === 1 ? '1 cat' : `${catCount} cats`;
  return `Desktop Kitty: ${cats}${catsHidden ? ', hidden' : catsPaused ? ', napping (paused)' : ''}`;
}

function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(trayMenu());
  tray.setToolTip(trayTooltip());
}

function createTray() {
  // tray.png plus tray@1.25x/@1.5x/@2x/@3x.png: Electron picks the one for the display scale.
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
  tray.on('click', () => setHidden(!catsHidden)); // left click: show / hide
  refreshTray();
}

// Every way out says why in the log (helps when the app seems to vanish).
function quitBecause(why) {
  console.log('[main] quitting:', why);
  app.quit();
}

ipcMain.on('cat-count', (e, n) => { catCount = n; refreshTray(); });

// KITTY_DEBUG=1 (plus --inspect): lets a test script open the tray menu at a fixed spot
// and run its items without moving the real mouse.
if (process.env.KITTY_DEBUG === '1') {
  global.kittyDebug = {
    tray: () => tray, menu: trayMenu, state: () => ({ catsHidden, catsPaused, chaseMode, catCount, autostart: autostartOn(), tooltip: trayTooltip(), visible: !!(win && win.isVisible()) }),
    popup: (x, y) => tray.popUpContextMenu(trayMenu(), { x, y }), close: () => tray.closeContextMenu(),
    click: (label) => { const it = trayMenu().items.find((i) => i.label.startsWith(label)); it.click(it, win, {}); return it.label; },
  };
}

// payload = the point just under the cat's feet (overlay coords); the menu opens there.
ipcMain.on('show-cat-menu', (e, payload) => {
  const { level, autoPlay } = mischiefState();
  const playing = level !== 'off';
  const send = (action) => () => win.webContents.send('cat-menu', action);
  // What the clicked cat is up to and how fed it is (sent by the renderer).
  const info = payload.info || {};
  const who = info.kitten ? 'Kitten' : 'Cat';
  const status = info.hunger != null ? `Food ${meter(info.hunger)}   Water ${meter(info.thirst)}` : null;
  const menu = Menu.buildFromTemplate([
    ...(info.goal ? [{ label: `${who}: ${info.goal}`, enabled: false }] : []),
    ...(status ? [{ label: status, enabled: false }] : []),
    { label: 'Feed', click: send('feed') },
    { label: 'Give water', click: send('water') },
    { type: 'separator' },
    { label: 'Sleep / Wake', click: send('toggleSleep') },
    { label: 'Come to my window', click: send('comeHere') },
    chaseItem(),
    {
      label: 'Tricks',
      submenu: [
        { label: 'Climb the edge!', click: send('climb') },
        { label: 'Climb the screen!', click: send('climbScreen') },
        { label: 'Scratch the screen!', click: send('scratch') },
        { label: 'Raid the Recycle Bin!', enabled: settings.get('binSnacks') !== 'off', click: send('raidBin') },
        { type: 'separator' },
        { label: 'Play with a tab!', enabled: playing, click: send('playTab') },
        { label: 'Play with this window!', enabled: playing, click: send('playWindow') },
        { label: 'Play with a desktop icon!', enabled: playing, click: send('playIcons') },
      ],
    },
    mischiefItem(),
    binItem(),
    { label: 'Clean up the scratches', click: send('clearScratches') },
    restoreIconsItem(),
    { type: 'separator' },
    { label: 'Adopt another cat', enabled: info.canAdopt !== false, click: send('adopt') },
    { label: info.kitten ? 'Send this kitten away' : 'Send this cat away', enabled: (info.cats || 1) > 1, click: send('sendAway') },
    { type: 'separator' },
    { label: 'Quit', click: () => quitBecause('cat menu') },
  ]);
  menu.popup({
    window: win,
    x: Math.round(payload.x - MENU_HALF_WIDTH),
    y: Math.round(payload.y + MENU_GAP_BELOW_CAT),
  });
});

// ---------- tab mischief ----------
// Is `action` allowed at the current mischief level?
function modeAllows(action) {
  const level = settings.get('mischief');
  for (const m of MISCHIEF_LEVELS) {
    if (m.allows.includes(action)) return true;
    if (m.id === level) return false;
  }
  return false;
}

const windowExists = (hwnd) => lastWindows.some((w) => w.id === hwnd);

// Lists the tab strips of the window the cat stands on, in overlay coords.
ipcMain.handle('tabs-scan', async (e, { manual, hwnd }) => {
  if (settings.get('mischief') === 'off') return { ok: false, reason: 'off' };
  if (!hwnd || !windowExists(hwnd)) return { ok: false, reason: 'no window' };
  if (!manual && tracker.getIdleMs() < AUTO_TAB_IDLE_MS) return { ok: false, reason: 'user busy' };
  const res = await tabScanner.listTabs(hwnd);
  if (!res.ok) return { ok: false, reason: res.error };
  const r = res.result;
  const strips = (r.strips || []).map((strip) => strip.map((t) => {
    const l = toLocal({ x: t.x, y: t.y, width: t.w, height: t.h });
    return { name: t.name, selected: !!t.selected, x: l.x, y: l.y, w: l.width, h: l.height, sx: t.x, sy: t.y };
  }));
  return {
    ok: true,
    hwnd,
    app: r.app,
    // Moving sends keystrokes, which only reach the focused window.
    canMove: !!r.canMove && tracker.getForegroundId() === hwnd,
    pretend: settings.get('mischief') === 'pretend',
    can: { select: modeAllows('select'), move: modeAllows('move'), close: modeAllows('close') },
    strips,
  };
});

// Performs what the cat's paw just did. Selecting and closing work through UI Automation
// on any window; moving needs the window focused and the user's hands off the keyboard.
ipcMain.handle('tabs-act', async (e, { action, hwnd, tab, dir }) => {
  // Cycling only happens to pick up a tab for a move, so it counts as a move.
  if (!modeAllows(action === 'cycle' ? 'move' : action)) return { ok: false, reason: 'not allowed' };
  if (!windowExists(hwnd)) return { ok: false, reason: 'window gone' };
  // Every real change gets a log line, so "where did my tab go?" has an answer.
  console.log('[mischief] tab', action, tab ? JSON.stringify(tab.name) : '', dir || '', 'in window', hwnd);
  if (action === 'select') return tabScanner.selectTab(hwnd, tab);
  if (action === 'close') return tabScanner.closeTab(hwnd, tab);
  if (action === 'move' || action === 'cycle') {
    // Both type keys, so they need the window focused and the user's hands off the keyboard.
    if (tracker.getForegroundId() !== hwnd) return { ok: false, reason: 'window not focused' };
    if (tracker.getIdleMs() < MOVE_TAB_IDLE_MS) return { ok: false, reason: 'user busy' };
    return action === 'move' ? tabScanner.moveActiveTab(dir) : tabScanner.cycleTabs(dir);
  }
  return { ok: false, reason: 'unknown action' };
});

// The renderer asks once on start (it may load after the first 'displays' push).
ipcMain.handle('get-displays', () => (overlayBounds ? localDisplays() : []));

// The cat pawed a caption button of window `hwnd`.
const WINDOW_ACTIONS = { minimize: 'minimize', maximize: 'maximize', restore: 'restore', close: 'closeWindow' };
ipcMain.handle('window-act', (e, { action, hwnd, manual }) => {
  const level = WINDOW_ACTIONS[action];
  if (!level || !modeAllows(level)) return { ok: false, reason: 'not allowed' };
  if (!windowExists(hwnd)) return { ok: false, reason: 'window gone' };
  if (!manual && tracker.getIdleMs() < AUTO_TAB_IDLE_MS) return { ok: false, reason: 'user busy' };
  console.log('[mischief] window', action, 'on', hwnd, manual ? '(from menu)' : '(on its own)');
  return { ok: tracker.windowCommand(hwnd, action) };
});

ipcMain.handle('get-mischief', () => mischiefState());

// Global cursor position in overlay coords (works over every app and monitor).
ipcMain.handle('get-cursor', () => {
  if (!overlayBounds) return null;
  const p = screen.getCursorScreenPoint();
  return { x: p.x - overlayBounds.x, y: p.y - overlayBounds.y };
});

ipcMain.on('quit', () => quitBecause('renderer asked'));

// One kitty at a time (Start with Windows plus a manual start would mean two overlays).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => setHidden(false)); // starting it again shows the cats
  app.whenReady().then(() => {
    settings.load(app.getPath('userData'));
    createWindow();
    createTray();
  });
}
app.on('window-all-closed', () => quitBecause('window closed'));
app.on('before-quit', () => tabScanner.stop());
