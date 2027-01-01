// perchWorld.js — the desktop as the cat sees it: every window's top edge is a ledge,
// but only the parts not covered by windows in front of it (z-order) can be stood on.
// Coordinates are overlay-local.

const MAXIMIZED_MIN_Y = 64;   // a ledge is never higher than this below its monitor's top
const MIN_SPAN = 44;          // uncovered ledge pieces narrower than this are no perch
const WANDER_RANGE_X = 900;   // how far the cat looks for another window to hop to
const WANDER_RANGE_Y = 520;
const WANDER_MIN_SPAN = 90;

class PerchWorld {
  constructor(map) {
    this.map = map;
    this.windows = [];     // topmost first: { id, x, y, width, height }
    this.foreground = null;
  }

  set(data) {
    this.windows = (data && data.windows) || [];
    this.foreground = (data && data.foreground) || null;
  }

  indexOf(id) { return this.windows.findIndex((w) => w.id === id); }
  get(id) { return this.windows.find((w) => w.id === id) || null; }

  // Where the cat stands on window w (maximized windows: a little below the screen top
  // so the cat stays fully visible).
  ledgeY(w) {
    const d = this.map.displayAt(w.x + w.width / 2, Math.max(w.y, 0) + 1);
    return Math.max(w.y, d.y + MAXIMIZED_MIN_Y);
  }

  // Uncovered pieces [x0, x1] of the ledge of the window at stack index i.
  exposedSpans(i) {
    const w = this.windows[i];
    const y = this.ledgeY(w);
    let spans = [[Math.max(w.x, 0), Math.min(w.x + w.width, this.map.W)]];
    for (let j = 0; j < i && spans.length; j++) {
      const o = this.windows[j];
      if (!(o.y < y && o.y + o.height > y)) continue;
      const a = o.x, b = o.x + o.width;
      const next = [];
      for (const [s0, s1] of spans) {
        if (b <= s0 || a >= s1) { next.push([s0, s1]); continue; }
        if (a > s0) next.push([s0, a]);
        if (b < s1) next.push([b, s1]);
      }
      spans = next;
    }
    return spans.filter(([s0, s1]) => s1 - s0 >= MIN_SPAN);
  }

  makeGround(w, span) {
    const y = this.ledgeY(w);
    return {
      y,
      x0: span[0],
      x1: span[1],
      bottom: Math.min(w.y + w.height, this.map.floorAt(w.x + w.width / 2)),
      id: w.id,
      rect: { x: w.x, y: w.y, width: w.width, height: w.height },
    };
  }

  // The ground on window `id` under x, or null if the window is gone or that spot is
  // covered by another window now.
  surfaceFor(id, x, tolerance = 6) {
    const i = this.indexOf(id);
    if (i < 0) return null;
    for (const span of this.exposedSpans(i)) {
      if (x >= span[0] - tolerance && x <= span[1] + tolerance) return this.makeGround(this.windows[i], span);
    }
    return null;
  }

  // Best uncovered ledge on window `id`: the piece nearest to x.
  bestSurfaceOn(id, x) {
    const i = this.indexOf(id);
    if (i < 0) return null;
    let best = null, bestD = Infinity;
    for (const span of this.exposedSpans(i)) {
      const d = x < span[0] ? span[0] - x : (x > span[1] ? x - span[1] : 0);
      if (d < bestD) { bestD = d; best = span; }
    }
    return best ? this.makeGround(this.windows[i], best) : null;
  }

  // A falling cat at x crossing from y0 down to y1 lands on the first uncovered ledge
  // it passes (or null: keep falling).
  landingBetween(x, y0, y1) {
    let best = null;
    for (let i = 0; i < this.windows.length; i++) {
      const w = this.windows[i];
      const ly = this.ledgeY(w);
      if (ly < y0 - 1 || ly > y1) continue;
      if (best && ly >= best.y) continue;
      for (const span of this.exposedSpans(i)) {
        if (x >= span[0] && x <= span[1]) { best = this.makeGround(w, span); break; }
      }
    }
    return best;
  }

  // Is the point hidden behind a window that is in front of window `id`?
  pointCovered(id, px, py) {
    const i = this.indexOf(id);
    for (let j = 0; j < (i < 0 ? this.windows.length : i); j++) {
      const o = this.windows[j];
      if (px >= o.x && px < o.x + o.width && py >= o.y && py < o.y + o.height) return true;
    }
    return false;
  }

  // Every uncovered ledge piece at least minSpan wide: { ground, w } (goals pick from these).
  allSurfaces(minSpan = WANDER_MIN_SPAN) {
    const out = [];
    for (let i = 0; i < this.windows.length; i++) {
      const w = this.windows[i];
      for (const span of this.exposedSpans(i)) {
        if (span[1] - span[0] >= minSpan) out.push({ ground: this.makeGround(w, span), w });
      }
    }
    return out;
  }

  // Another window ledge within jumping range, for the cat to wander to.
  randomNearbySurface(x, y, exceptId) {
    const options = [];
    for (let i = 0; i < this.windows.length; i++) {
      const w = this.windows[i];
      if (w.id === exceptId) continue;
      const ly = this.ledgeY(w);
      if (Math.abs(ly - y) > WANDER_RANGE_Y) continue;
      for (const span of this.exposedSpans(i)) {
        if (span[1] - span[0] < WANDER_MIN_SPAN) continue;
        const nearX = clamp(x, span[0] + 30, span[1] - 30);
        if (Math.abs(nearX - x) > WANDER_RANGE_X) continue;
        options.push({ w, span, x: nearX });
      }
    }
    if (!options.length) return null;
    const o = options[Math.floor(Math.random() * options.length)];
    return { ground: this.makeGround(o.w, o.span), x: o.x };
  }
}
