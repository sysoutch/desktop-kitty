// chase.js — the cat chasing your mouse cursor. With "Chase the cursor" on (menu) it
// keeps chasing; otherwise it now and then joins in for a few seconds when the cursor
// zips around close to it. The cursor comes from main (global position, every monitor).

const CURSOR_POLL_MS = 50;
const SPONTANEOUS_SPEED = 900;     // px/s: a fast-moving cursor catches its eye
const SPONTANEOUS_RANGE = 450;     // ...when it is this close
const SPONTANEOUS_CHANCE = 0.3;    // chance to give chase when that happens
const SPONTANEOUS_TIME = [5, 9];   // seconds a spontaneous chase lasts
const SPONTANEOUS_COOLDOWN = [60, 150];
const CHECK_COOLDOWN = 1.5;        // after deciding not to chase, wait before asking again

class CursorChase {
  // household = household.js (every cat joins in); the cursor is polled once for all.
  constructor(household, api) {
    this.household = household;
    this.api = api;
    this.mode = false;
    this.cooldowns = new Map(); // cat -> seconds until it may give chase by itself
    this.pollIn = 0;
    this.prev = null;
    this.speed = 0;
    this.pending = false;
    this.cursor = null;
  }

  setMode(on) {
    this.mode = !!on;
    if (!this.mode) for (const cat of this.household.cats) cat.stopChase();
  }

  update(dt) {
    if (!this.api || !this.api.getCursor) return;
    this.pollIn -= dt * 1000;
    if (this.pollIn <= 0 && !this.pending) {
      this.pollIn = CURSOR_POLL_MS;
      this.pending = true;
      this.api.getCursor().then((p) => {
        this.pending = false;
        if (!p) return;
        const now = performance.now();
        if (this.prev) {
          const t = Math.max((now - this.prev.t) / 1000, 0.001);
          const v = Math.hypot(p.x - this.prev.x, p.y - this.prev.y) / t;
          this.speed = this.speed * 0.6 + v * 0.4;
        }
        this.prev = { x: p.x, y: p.y, t: now };
        this.cursor = { x: p.x, y: p.y };
      }, () => { this.pending = false; });
    }
    if (!this.cursor) return;
    for (const cat of this.household.cats) {
      cat.cursor = this.cursor;
      this.updateCat(cat, dt);
    }
  }

  updateCat(cat, dt) {
    if (this.mode) {
      // cat.chase stays set through the hops and climbs a chase is made of.
      if (!cat.chase && (cat.isFree() || cat.state === 'sleep')) cat.startChase(Infinity);
      return;
    }
    let cd = this.cooldowns.has(cat) ? this.cooldowns.get(cat) : rand(...SPONTANEOUS_COOLDOWN) * 0.3;
    if (cd > 0) { this.cooldowns.set(cat, cd - dt); return; }
    if (!cat.isFree()) return;
    const d = Math.hypot(cat.cursor.x - cat.x, cat.cursor.y - (cat.y - 30));
    if (this.speed > SPONTANEOUS_SPEED && d < SPONTANEOUS_RANGE) {
      // Kittens can't resist a zipping cursor.
      const chance = SPONTANEOUS_CHANCE * (cat.kitten ? 2 : 1);
      if (Math.random() < chance && cat.startChase(rand(...SPONTANEOUS_TIME))) cd = rand(...SPONTANEOUS_COOLDOWN);
      else cd = CHECK_COOLDOWN;
    }
    this.cooldowns.set(cat, cd);
  }
}
