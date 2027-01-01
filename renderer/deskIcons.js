// deskIcons.js — the desktop icons as the cats see them (renderer side): which ones are
// there and in reach, and moving one smoothly (a slide after a swat, or carried along in
// a cat's paw). The real moves happen in main (desktop/desktopIcons.js) through
// window.kitty; brain.js (the "icons" goal) does the choreography.

const ICONS_INFO_EVERY = 15;     // s between looks at the desktop while mischief is on
const ICON_MOVE_EVERY = 45;      // ms between moves while an icon slides or is carried
const ICON_SLIDE_TIME = 0.3;     // s an icon slides after a swat

class DeskIcons {
  constructor(api, world) {
    this.api = api;
    this.world = world;
    this.info = null;          // { canMove, autoArrange, icons: [{ name, x, y, width, height }] }
    this.infoIn = 2;
    this.loading = false;
    this.carry = null;         // { name, cat, side, rect, timer, pending }
    this.playing = new Set();  // icon names a cat is busy with
  }

  async refresh() {
    if (!this.api || !this.api.iconsGet || this.loading) return this.info;
    this.loading = true;
    try {
      const r = await this.api.iconsGet();
      this.info = r && r.ok ? r : null;
    } catch (e) { this.info = null; } finally { this.loading = false; }
    this.infoIn = ICONS_INFO_EVERY;
    return this.info;
  }

  get canMove() { return !!(this.info && this.info.canMove); }

  // Icons a cat can see: no window over their middle, and no other cat playing with them.
  reachable() {
    if (!this.info) return [];
    return this.info.icons.filter((r) => {
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      if (this.playing.has(r.name)) return false;
      return !this.world.windows.some((w) => cx > w.x && cx < w.x + w.width && cy > w.y && cy < w.y + w.height);
    });
  }

  update(dt, mischiefOn) {
    if (!mischiefOn) return;
    this.infoIn -= dt;
    if (this.infoIn <= 0) this.refresh();
  }

  // One move; final = put down (main snaps it to a free grid cell). Resolves to the new
  // rect (overlay coords) or null.
  async moveTo(name, x, y, final) {
    if (!this.canMove) return null;
    try {
      const r = await this.api.iconsMove({ name, x, y, final: !!final });
      return r && r.ok ? { name, x: r.x, y: r.y, width: r.width, height: r.height } : null;
    } catch (e) { return null; }
  }

  // Slide from rect to top-left `to` over ICON_SLIDE_TIME, then put it down.
  async slide(rect, to) {
    const steps = Math.max(2, Math.round(ICON_SLIDE_TIME * 1000 / ICON_MOVE_EVERY));
    for (let i = 1; i < steps; i++) {
      const p = i / steps, e = 1 - (1 - p) * (1 - p); // ease out
      await this.moveTo(rect.name, lerp(rect.x, to.x, e), lerp(rect.y, to.y, e), false);
      await wait(ICON_MOVE_EVERY);
    }
    return (await this.moveTo(rect.name, to.x, to.y, true)) || rect;
  }

  // Where a carried icon's middle goes: at the reaching paw on the wall, else beside
  // its head (in its mouth, more or less).
  pawSpot(cat, side) {
    const k = cat.scale;
    if (cat.state === 'wallClimb') return { x: cat.x + side * 24 * k, y: cat.y - 64 * k };
    return { x: cat.x + cat.facing * 34 * k, y: cat.y - 34 * k };
  }

  // The icon follows the cat's paw until stopCarry().
  startCarry(rect, cat, side) {
    this.stopCarry();
    const c = { name: rect.name, rect, cat, side, pending: false, timer: null };
    c.timer = setInterval(async () => {
      if (c.pending) return; // the last move hasn't landed yet: skip a beat
      c.pending = true;
      const p = this.pawSpot(cat, c.side);
      const r = await this.moveTo(c.name, p.x - rect.width / 2, p.y - rect.height / 2, false);
      if (r) c.rect = r;
      c.pending = false;
    }, ICON_MOVE_EVERY);
    this.carry = c;
  }

  // Stops following the paw; resolves (to where the icon is) once a move that was still
  // on its way has landed, so the next move can't be overtaken by it.
  async stopCarry() {
    const c = this.carry;
    if (!c) return null;
    clearInterval(c.timer);
    this.carry = null;
    for (let i = 0; i < 20 && c.pending; i++) await wait(25);
    return c.rect;
  }
}
