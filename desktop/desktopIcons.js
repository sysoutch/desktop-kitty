// desktopIcons.js — cats playing with desktop icons (main process): which icons there
// are, moving one (batted aside, carried, swapped with another), and putting them all
// back. Before an icon is moved the first time, its spot is saved (settings "iconHome"),
// so "Put the desktop icons back" can undo everything the cats did.
//
// All points here are physical screen pixels; main.js converts from the overlay's DIPs.
// With "Align icons to grid" on, Explorer snaps every move to the grid and pushes any icon
// already in that cell down the column. So a moving icon only ever goes to free cells
// (it hops from cell to cell, skipping taken ones), and the whole layout is saved before
// the first move, so putting things back also undoes anything Explorer shuffled.
// With "Auto arrange" on, icons can't be moved at all.

const iconList = require('./iconList');

const GRID_SEARCH_RINGS = 6;     // how far (in cells) to look for a free one when putting down
const MOVING_SEARCH_RINGS = 1;   // ...and while moving (beside the taken cell, else wait a beat)

// Tests set KITTY_ICON_ONLY to a name prefix so the cats only touch the test's icons.
const ONLY = process.env.KITTY_ICON_ONLY || null;

function read() {
  const desk = iconList.list();
  if (!desk) return null;
  desk.playable = ONLY ? desk.icons.filter((i) => i.name.startsWith(ONLY)) : desk.icons;
  return desk;
}

function find(desk, name) { return desk.icons.find((i) => i.name === name) || null; }

// Client position Explorer stores for `icon` so its picture's top-left is at screen point p.
function posFor(desk, icon, p) {
  return {
    x: p.x - desk.origin.x - (icon.icon.x - icon.pos.x),
    y: p.y - desk.origin.y - (icon.icon.y - icon.pos.y),
  };
}

// The grid: cell size and the offset of its lines (they run through the icons' positions).
function grid(desk) {
  const sx = desk.spacing.x || 100, sy = desk.spacing.y || 100;
  const ref = desk.icons[0].pos;
  return { sx, sy, gx: ((ref.x % sx) + sx) % sx, gy: ((ref.y % sy) + sy) % sy };
}

function cellAt(desk, pos) {
  const { sx, sy, gx, gy } = grid(desk);
  return { x: gx + Math.round((pos.x - gx) / sx) * sx, y: gy + Math.round((pos.y - gy) / sy) * sy };
}

function taken(desk, icon, x, y) {
  const { sx, sy } = grid(desk);
  return desk.icons.some((o) => o !== icon && Math.abs(o.pos.x - x) < sx / 2 && Math.abs(o.pos.y - y) < sy / 2);
}

// Nearest grid position to `pos` (client) that no other icon sits on, inside `bounds`
// (client rect the picture has to stay in).
function freeCell(desk, icon, pos, bounds, rings = GRID_SEARCH_RINGS) {
  const { sx, sy, gx, gy } = grid(desk);
  const cx = Math.round((pos.x - gx) / sx), cy = Math.round((pos.y - gy) / sy);
  const inside = (x, y) => x >= bounds.x && y >= bounds.y && x + sx <= bounds.x + bounds.width && y + sy <= bounds.y + bounds.height;
  let best = null, bestD = Infinity;
  for (let ring = 0; ring <= rings && !best; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = gx + (cx + dx) * sx, y = gy + (cy + dy) * sy;
        if (!inside(x, y) || taken(desk, icon, x, y)) continue;
        const d = Math.hypot(x - pos.x, y - pos.y);
        if (d < bestD) { bestD = d; best = { x, y }; }
      }
    }
  }
  return best;
}

// What the renderer needs: playable icons (screen rects of their pictures) and the layout.
function state() {
  const desk = read();
  if (!desk) return null;
  return {
    autoArrange: desk.autoArrange,
    icons: desk.playable.map((i) => ({ name: i.name, rect: i.screen })),
  };
}

// Move icon `name` so its picture's top-left is at screen point p. final: it's being put
// down (snap to a free grid cell inside `area`, a screen rect: the monitor's work area).
// Returns the screen rect of the picture where it ended up, or null.
function move(name, p, final, area, home) {
  const desk = read();
  if (!desk || desk.autoArrange) return null;
  const icon = desk.playable.find((i) => i.name === name);
  if (!icon) return null;
  // Remember where everything lived (all icons: Explorer may push others around).
  if (home) {
    if (!Object.keys(home).length) for (const i of desk.icons) home[i.name] = { ...i.pos };
    else if (!home[name]) home[name] = { ...icon.pos }; // an icon that's new since
  }
  let pos = posFor(desk, icon, p);
  const off = { x: icon.icon.x - icon.pos.x, y: icon.icon.y - icon.pos.y };
  const rectAt = (q) => ({ x: q.x + off.x + desk.origin.x, y: q.y + off.y + desk.origin.y, width: icon.icon.width, height: icon.icon.height });
  const b = { x: area.x - desk.origin.x, y: area.y - desk.origin.y, width: area.width, height: area.height };
  if (!final && desk.snapToGrid) {
    // On its way: hop to the free cell under it (or right beside it); none free: wait a beat.
    pos = freeCell(desk, icon, pos, b, MOVING_SEARCH_RINGS);
    if (!pos) return rectAt(icon.pos);
  }
  if (final) {
    if (desk.snapToGrid) pos = freeCell(desk, icon, pos, b) || pos;
    else pos = { x: Math.min(Math.max(pos.x, b.x), b.x + b.width - icon.icon.width), y: Math.min(Math.max(pos.y, b.y), b.y + b.height - icon.icon.height) };
  }
  if (pos.x === icon.pos.x && pos.y === icon.pos.y) return rectAt(pos);
  if (!iconList.setPosition(icon.index, pos)) return null;
  return rectAt(pos);
}

// Every moved icon back to where it was. Returns how many went back.
function restore(home) {
  const desk = read();
  if (!desk || !home) return 0;
  let n = 0;
  for (const [name, pos] of Object.entries(home)) {
    const icon = find(desk, name);
    if (icon && iconList.setPosition(icon.index, pos)) n++;
  }
  return n;
}

module.exports = { state, move, restore };
