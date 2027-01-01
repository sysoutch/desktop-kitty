// app.js — renderer entry: canvas, game loop, input, and the bridge to main.

const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, dpr = 1;

const screenMap = new ScreenMap();
const world = new PerchWorld(screenMap);
const scratches = new Scratches();
const bridge = window.kitty || null; // preload API (window.kitty)
const household = new Household({ map: screenMap, world, scratches, api: bridge });
const chase = new CursorChase(household, bridge);
let catsVisible = true;   // tray: Hide / Show
let chaseWanted = false;  // "Chase the cursor" as set in the menu (kept through a pause)

function resize() {
  dpr = window.devicePixelRatio || 1;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  screenMap.setSize(W, H);
  household.onDisplaysChanged();
}
window.addEventListener('resize', resize);
resize();

// The household loads once the monitors are known (cats start on the primary floor).
function loadHousehold() {
  if (household.loaded || !bridge) return;
  Promise.all([
    bridge.getHousehold ? bridge.getHousehold() : null,
    bridge.getNeeds ? bridge.getNeeds() : null,
  ]).then(([saved, legacyNeeds]) => household.load(saved, legacyNeeds));
}

if (bridge) {
  // Monitors (overlay coords, with work areas) for floors and climbable screen edges.
  bridge.onDisplays((displays) => {
    screenMap.setDisplays(displays);
    household.onDisplaysChanged();
  });
  // Every visible window, topmost first, in overlay coords.
  bridge.onWindows((data) => {
    world.set(data);
    household.onWorldChanged();
  });
  bridge.onMischief((state) => household.setMischief(state));
  bridge.onChaseMode((on) => { chaseWanted = on; if (!household.paused) chase.setMode(on); });
  // Tray: Hide stops the whole loop (no CPU while hidden); Pause lets the cats nap.
  if (bridge.onCatsVisible) bridge.onCatsVisible((on) => { catsVisible = on; if (!on) ctx.clearRect(0, 0, W, H); });
  if (bridge.onCatsPaused) bridge.onCatsPaused((on) => { household.setPaused(on); if (on) chase.setMode(false); else chase.setMode(chaseWanted); });
  bridge.getMischief().then((state) => household.setMischief(state));
  bridge.getDisplays().then((displays) => {
    screenMap.setDisplays(displays);
    loadHousehold();
  });
} else {
  household.load(null);
}

// ---------- input ----------
let hoverCat = null;
let dragCat = null;
let menuCat = null;
let downPos = null;
let downTime = 0;
let moved = false;

function setIgnore(ignore) {
  if (bridge && bridge.setIgnoreMouse) bridge.setIgnoreMouse(ignore);
}

function updateHover(mx, my) {
  const over = household.catAt(mx, my);
  if (over && !hoverCat) { setIgnore(false); canvas.style.cursor = 'grab'; }
  else if (!over && hoverCat) { setIgnore(true); canvas.style.cursor = 'default'; }
  hoverCat = over;
}

canvas.addEventListener('mousemove', (e) => {
  const mx = e.clientX, my = e.clientY;
  for (const c of household.cats) { c.mouseX = mx; c.mouseY = my; }
  if (dragCat) {
    dragCat.updateDrag(mx, my);
    if (downPos && (Math.abs(mx - downPos.x) > 3 || Math.abs(my - downPos.y) > 3)) moved = true;
    return;
  }
  updateHover(mx, my);
});

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const mx = e.clientX, my = e.clientY;
  const c = household.catAt(mx, my);
  if (!c) return;
  dragCat = c;
  moved = false;
  downPos = { x: mx, y: my };
  downTime = performance.now();
  c.beginDrag(mx, my);
  setIgnore(false);
  canvas.style.cursor = 'grabbing';
  e.preventDefault();
});

window.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !dragCat) return;
  const c = dragCat;
  dragCat = null;
  canvas.style.cursor = 'default';
  const mx = e.clientX, my = e.clientY;
  const wasClick = !moved && (performance.now() - downTime) < 400;
  if (wasClick) {
    c.cancelDrag();
    c.react();
  } else {
    c.endDrag(mx, my);
  }
  hoverCat = null;
  setIgnore(true);
  updateHover(mx, my);
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const c = household.catAt(e.clientX, e.clientY);
  if (!c || !bridge) return;
  menuCat = c;
  const m = household.memberOf(c);
  household.save();
  // Open the menu just below the cat, not on top of it; it shows this cat's status.
  const a = c.menuAnchor();
  bridge.showCatMenu(a.x, a.y, {
    goal: m.brain.label,
    hunger: m.needs.hunger,
    thirst: m.needs.thirst,
    kitten: c.kitten,
    cats: household.members.length,
    canAdopt: household.members.length < MAX_CATS,
  });
});

if (bridge && bridge.onCatMenu) {
  bridge.onCatMenu((action) => {
    const m = household.memberOf(menuCat) || household.members[0];
    if (!m) return;
    const c = m.cat;
    if (action === 'toggleSleep') c.toggleSleep();
    else if (action === 'comeHere') c.comeHere();
    else if (action === 'climb') c.climbNow();
    else if (action === 'climbScreen') c.climbScreenNow();
    else if (action === 'scratch') c.scratchScreenNow();
    else if (action === 'feed') m.needs.give('food');
    else if (action === 'water') m.needs.give('water');
    else if (action === 'clearScratches') scratches.clear();
    else if (action === 'playTab') m.mischief.play('tab', true);
    else if (action === 'playWindow') m.mischief.play('window', true);
    else if (action === 'raidBin') m.brain.doNext('raid');
    else if (action === 'playIcons') m.brain.doNext('icons');
    else if (action === 'adopt') household.adopt(c);
    else if (action === 'sendAway') household.remove(c);
  });
}

// ---------- loop ----------
let last = performance.now();
let reportedCount = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!catsVisible) { requestAnimationFrame(frame); return; }
  household.update(dt);
  if (!household.paused) chase.update(dt);
  scratches.update(dt);
  // The tray needs the number of cats (for "Adopt a cat" and its tooltip).
  if (bridge && bridge.setCatCount && household.members.length !== reportedCount) {
    reportedCount = household.members.length;
    bridge.setCatCount(reportedCount);
  }
  ctx.clearRect(0, 0, W, H);
  scratches.draw(ctx);
  household.draw(ctx);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
