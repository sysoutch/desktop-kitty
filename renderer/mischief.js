// mischief.js — the cat's games with your tabs and windows. Now and then (or from the
// menu) it walks to a tab of the window it stands on and bats it (switches to it), drags
// it to a new spot or swats it closed; or it paws the window's own caption buttons to
// minimize, maximize or (YOLO) close it.
// Choreography lives here; the cat's moves are in cat.js, the real actions in main
// (tabs/tabScanner.js and windowTracker.js, through window.kitty). How far it may go is
// the mischief level chosen in the menu; "pretend" plays every game with no effect.

const AUTO_FIRST_DELAY = [25, 45];    // seconds after start before the first game
const AUTO_INTERVAL = [40, 90];       // between games
const RETRY_BUSY = [6, 10];           // user or cat was busy: try again soon
const RETRY_NOTHING = [30, 50];       // nothing to play with on that window
const WINDOW_GAME_CHANCE = 0.25;      // share of games played with the window itself
const ANGRY_MISCHIEF_SPEEDUP = 4;     // hungry/thirsty: games come this much faster
const TAB_WEIGHTS = { paw: 0.5, move: 0.3, close: 0.2 };
const WINDOW_WEIGHTS = { minimize: 0.4, maximize: 0.45, close: 0.15 };
const MIN_TABS_TO_CLOSE = 3;          // never swat away one of the last two tabs
// Tabs whose name says they hold unsaved work are never closed.
const UNSAVED_HINT = /unsaved|modified|ungespeichert|geändert|●|•/i;
const MOVE_SETTLE_MS = 260;           // let the app redraw its tab strip after a move
const MANUAL_WAIT_MS = 4000;          // menu request: wait this long for the cat to be free

// Caption buttons (minimize, maximize, close) sit at the top right of a window. Their
// exact look varies per app; the paw aims at the usual spot, the action itself is sent
// to the window directly.
const CAPTION_BUTTON_W = 46;
const CAPTION_BUTTON_H = 30;
const CAPTION_ORDER = ['close', 'maximize', 'minimize']; // from the right edge

// Paw geometry (local units, times cat.scale)
const DANGLE_MIN_BELOW = 8;           // target this far below the ledge: dangle a paw
const DANGLE_MAX_BELOW = 60;
const DANGLE_REACH_X = 14;
const SWAT_REACH_X = 42;
const PERCH_UNDER_TAB_GAP = 2;        // standing on the line just under a far-down tab strip

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function weighted(options) {
  const total = Object.values(options).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [k, v] of Object.entries(options)) { if ((r -= v) <= 0) return k; }
  return Object.keys(options)[0];
}

class Mischief {
  constructor(cat, api) {
    this.cat = cat;
    this.api = api;
    this.level = 'chaos';
    this.autoPlay = true;
    this.busy = false;
    this.countdown = rand(...AUTO_FIRST_DELAY);
  }

  setState(state) {
    if (!state) return;
    this.level = state.level;
    this.autoPlay = !!state.autoPlay;
  }

  get on() { return this.level !== 'off'; }
  get pretend() { return this.level === 'pretend'; }

  update(dt) {
    // With brain.js running, games on its own come from its "mischief" goal instead.
    if (this.brainDriven) return;
    if (!this.api || !this.on || !this.autoPlay || this.busy) return;
    // A hungry or thirsty cat gets up to mischief much more often.
    this.countdown -= dt * (this.cat.angry ? ANGRY_MISCHIEF_SPEEDUP : 1);
    if (this.countdown > 0) return;
    if (!this.cat.isFree() || this.cat.ground.id == null) {
      this.countdown = rand(...RETRY_BUSY);
      return;
    }
    this.play(Math.random() < WINDOW_GAME_CHANCE ? 'window' : 'tab', false);
  }

  // kind: 'tab' | 'window'. manual = from the menu (skips the "user is idle" check).
  async play(kind, manual) {
    if (!this.api || !this.on || this.busy || this.paused) return;
    const cat = this.cat;
    if (!manual && !cat.isFree()) return;
    // From the menu: let it finish a hop or climb first instead of ignoring the request.
    if (manual) {
      const ready = () => cat.isFree() || cat.state === 'sleep';
      for (let waited = 0; !ready() && waited < MANUAL_WAIT_MS; waited += 100) await wait(100);
      if (!ready()) return;
    }
    const hwnd = cat.ground.id;
    if (hwnd == null) { this.countdown = rand(...RETRY_BUSY); return; }
    this.busy = true;
    let mood = null;
    try {
      if (cat.state === 'sleep') cat.goIdle();
      mood = kind === 'window' ? await this.windowGame(hwnd, manual) : await this.tabGame(hwnd, manual);
      if (mood === 'busy') this.countdown = rand(...RETRY_BUSY);
      else this.countdown = rand(...(mood === undefined ? RETRY_NOTHING : AUTO_INTERVAL));
    } catch (e) {
      // Interrupted (picked up, window moved, user took over): just stop playing.
      this.countdown = rand(...AUTO_INTERVAL);
    } finally {
      this.busy = false;
      cat.tabEnd(mood);
    }
  }

  // ---------- tabs ----------
  // Returns undefined when there was nothing to play with.
  async tabGame(hwnd, manual) {
    const scan = await this.api.scanTabs(hwnd, manual);
    if (!scan.ok) {
      if (scan.reason === 'user busy') return 'busy';
      return manual ? this.windowGame(hwnd, manual) : undefined;
    }
    const strip = this.chooseStrip(scan, hwnd);
    if (!strip) return manual ? this.windowGame(hwnd, manual) : undefined;
    if (this.cat.ground.id !== hwnd || !this.cat.isFree()) return 'busy';
    const action = this.chooseTabAction(scan, strip);
    return this[action + 'Tab'](scan, strip);
  }

  // The tab strip nearest the window's top whose tabs are actually visible.
  chooseStrip(scan, hwnd) {
    const w = this.cat.world.get(hwnd);
    if (!w) return null;
    const visible = (t) => {
      const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
      return t.x >= w.x - 2 && t.x + t.w <= w.x + w.width + 2 && t.y >= w.y - 2 && t.y + t.h <= w.y + w.height &&
        !this.cat.world.pointCovered(hwnd, cx, cy);
    };
    const strips = scan.strips
      .map((s) => s.filter(visible))
      .filter((s) => s.length >= 1)
      .sort((a, b) => a[0].y - b[0].y);
    return strips[0] || null;
  }

  // Pretend mode plays every game (nothing happens anyway).
  canDo(scan, action) {
    if (action === 'cycle') action = 'move';
    return scan.pretend || (scan.can && scan.can[action]);
  }

  chooseTabAction(scan, strip) {
    const options = { paw: TAB_WEIGHTS.paw };
    if (strip.length >= 2 && (scan.pretend || (scan.canMove && scan.can.move))) options.move = TAB_WEIGHTS.move;
    if (this.canDo(scan, 'close') && this.closable(strip).length) options.close = TAB_WEIGHTS.close;
    return weighted(options);
  }

  closable(strip) {
    if (strip.length < MIN_TABS_TO_CLOSE) return [];
    return strip.filter((t) => !t.selected && !UNSAVED_HINT.test(t.name));
  }

  // Paused from the tray: nothing gets touched, whatever game was running.
  get paused() { return !!(this.cat.household && this.cat.household.paused); }

  act(scan, action, tab, dir) {
    if (this.paused) return Promise.reject(new Error('paused'));
    if (scan.pretend || !this.canDo(scan, action)) return Promise.resolve({ ok: false, reason: 'pretend' });
    return this.api.tabAction({ action, hwnd: scan.hwnd, tab, dir });
  }

  // Bat a tab a few times; the last swipe switches to it.
  async pawTab(scan, strip) {
    const others = strip.filter((t) => !t.selected);
    const tab = pick(others.length ? others : strip);
    await this.cat.tabGo(this.planFor(tab));
    await wait(rand(250, 700)); // stalk...
    await this.cat.tabBat(Math.floor(rand(2, 4)), false);
    const res = await this.act(scan, 'select', tab);
    return res.ok || scan.pretend ? 'smug' : null;
  }

  // Swat a background tab away.
  async closeTab(scan, strip) {
    const tab = pick(this.closable(strip));
    await this.cat.tabGo(this.planFor(tab));
    await wait(rand(300, 800));
    await this.cat.tabBat(Math.floor(rand(2, 4)), true);
    const res = await this.act(scan, 'close', tab);
    if (!res.ok) return scan.pretend ? 'smug' : null;
    this.cat.spawnAt('poof', tab.x + tab.w / 2, tab.y + tab.h / 2);
    await wait(450);
    return 'smug';
  }

  // Grab a tab (switching to it) and drag it one or two places along the strip.
  async moveTab(scan, strip) {
    let idx = Math.floor(Math.random() * strip.length);
    let dir;
    if (idx === 0) dir = 1;
    else if (idx === strip.length - 1) dir = -1;
    else dir = Math.random() < 0.5 ? -1 : 1;
    const room = dir > 0 ? strip.length - 1 - idx : idx;
    const steps = Math.min(room, Math.random() < 0.4 ? 2 : 1);
    let tab = strip[idx];

    // Approach from behind so the paw pushes the tab the way it will go.
    await this.cat.tabGo(this.planFor(tab, dir));
    await wait(rand(250, 600));
    await this.cat.tabBat(1, false);
    if (!tab.selected) {
      // Switch by keyboard (see tabHelper.ps1: a UIA select would block the move keys).
      const active = strip.findIndex((t) => t.selected);
      if (active < 0 && !scan.pretend) return null;
      const sel = await this.act(scan, 'cycle', tab, idx - active);
      if (!sel.ok && !scan.pretend) return null;
      await wait(150);
    }
    for (let i = 0; i < steps; i++) {
      const next = strip[idx + dir];
      if (!next) break;
      // Slide the paw over onto the neighbour's spot, then the tab jumps there.
      const plan = this.planFor({ ...tab, x: tab.x + (next.x + next.w / 2 - (tab.x + tab.w / 2)) }, dir);
      await this.cat.tabHoldTo(plan);
      if (scan.pretend) { idx += dir; tab = { ...next }; continue; }
      const res = await this.act(scan, 'move', tab, dir);
      if (!res.ok) return null;
      await wait(MOVE_SETTLE_MS);
      // Re-read the strip: tab widths differ, so positions shift.
      const again = await this.api.scanTabs(scan.hwnd, true);
      if (!again.ok) return 'smug';
      const fresh = this.chooseStrip(again, scan.hwnd);
      if (!fresh) return 'smug';
      strip = fresh;
      idx = strip.findIndex((t) => t.name === tab.name && t.selected);
      if (idx < 0) idx = strip.findIndex((t) => t.name === tab.name);
      if (idx < 0) return 'smug';
      tab = strip[idx];
    }
    return 'smug';
  }

  // ---------- the window itself ----------
  async windowGame(hwnd, manual) {
    const w = this.cat.world.get(hwnd);
    if (!w) return undefined;
    const options = {};
    const allowed = (a) => this.pretend || this.levelAllows(a);
    if (allowed('minimize')) options.minimize = WINDOW_WEIGHTS.minimize;
    if (allowed('maximize')) options.maximize = WINDOW_WEIGHTS.maximize;
    if (allowed('closeWindow')) options.close = WINDOW_WEIGHTS.close;
    if (!Object.keys(options).length) return undefined;
    const action = weighted(options);
    const btn = this.captionButton(w, action);
    if (this.cat.world.pointCovered(hwnd, btn.x + btn.w / 2, btn.y + btn.h / 2)) return undefined;

    await this.cat.tabGo(this.planFor(btn));
    await wait(rand(300, 800));
    await this.cat.tabBat(Math.floor(rand(1, 3)), action === 'close');
    if (this.pretend) return 'smug';
    const cmd = action === 'maximize' && w.maximized ? 'restore' : action;
    if (this.paused) throw new Error('paused');
    const res = await this.api.windowAction({ action: cmd, hwnd, manual });
    if (res.ok && action === 'close') this.cat.spawnAt('poof', btn.x + btn.w / 2, btn.y + btn.h / 2);
    return res.ok ? 'smug' : null;
  }

  // Mirrors MISCHIEF_LEVELS in main.js (main checks again before acting).
  levelAllows(action) {
    const order = ['off', 'pretend', 'gentle', 'playful', 'chaos', 'yolo'];
    const need = { select: 'gentle', move: 'playful', minimize: 'playful', maximize: 'playful', close: 'chaos', closeWindow: 'yolo' }[action];
    return need ? order.indexOf(this.level) >= order.indexOf(need) : false;
  }

  captionButton(w, action) {
    const k = CAPTION_ORDER.indexOf(action === 'close' ? 'close' : action);
    return { x: w.x + w.width - CAPTION_BUTTON_W * (k + 1), y: w.y, w: CAPTION_BUTTON_W, h: CAPTION_BUTTON_H };
  }

  // ---------- geometry ----------
  // Where to stand and how to reach a target rect { x, y, w, h }.
  planFor(tab, facingHint) {
    const cat = this.cat;
    const g = cat.ground;
    const s = cat.scale;
    const target = { x: tab.x + tab.w / 2, y: tab.y + tab.h / 2 };
    const below = target.y - g.y;
    let pose, perchY, reach;
    if (below >= DANGLE_MIN_BELOW && below <= DANGLE_MAX_BELOW) {
      pose = 'dangle'; perchY = g.y; reach = DANGLE_REACH_X * s;
    } else if (below > DANGLE_MAX_BELOW) {
      // Too far down to reach from the ledge: hop down and stand right under it.
      pose = 'swat'; perchY = tab.y + tab.h + PERCH_UNDER_TAB_GAP; reach = SWAT_REACH_X * s;
    } else {
      // Target at or above the cat's feet (maximized windows): stand and swat.
      pose = 'swat'; perchY = g.y; reach = SWAT_REACH_X * s;
    }
    let facing = facingHint || (target.x >= cat.x ? 1 : -1);
    let standX = target.x - facing * reach;
    if (standX < g.x0 + 16 || standX > g.x1 - 16) {
      facing = -facing;
      standX = target.x - facing * reach;
    }
    return { pose, perchY, facing, standX, target };
  }
}
