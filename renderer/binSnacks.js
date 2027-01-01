// binSnacks.js — props for the Recycle Bin raid: the crumpled paper a hungry cat pulls
// out of the desktop Recycle Bin, carries down and munches, the "nom: <file name>" label
// above it, and the paper bits it scatters. It also remembers what main last said about
// the bin (mode, how full it is, where its icon is). brain.js (the "raid" goal) drives
// it; household.js updates and draws it.

const BIN_INFO_EVERY = 10;       // s between bin checks while some cat is hungry
const SNACK_FLY_TIME = 0.35;     // s from the bin icon into the paw
const SNACK_R = 7.5;             // px, radius of the paper ball (grown-up size)
const SNACK_CHEW_TIME = 3.2;     // s to munch one
const SNACK_FILL = [0.12, 0.4];  // hunger one snack fills: bigger files are more filling
const SNACK_FILL_BYTES = [1e3, 1e9]; // ...from a 1 KB note to a 1 GB video (log scale)
const LABEL_SHOW = 4.5;          // s the label stays
const LABEL_NAME_CHARS = 26;     // longer file names are shortened in the middle
const BIT_EVERY = 0.22;          // s between paper bits while chewing
const PAPER = { fill: '#f3efe4', shade: '#d9d2c1', line: '#8d877a' };

class BinSnacks {
  constructor(api, world) {
    this.api = api;
    this.world = world;
    this.info = null;        // { mode, count, icon } from main
    this.infoIn = 0;
    this.loading = false;
    this.raider = null;      // the cat at the bin right now (one at a time)
    this.snacks = [];        // { phase: fly|held|ground, x, y, from, cat, t, amount, name }
    this.labels = [];        // { cat, text, t, sad }
    this.bits = [];          // paper bits { x, y, vx, vy, a, va, t, life }
  }

  // ---------- what's in the bin ----------
  async refresh() {
    if (!this.api || !this.api.binInfo || this.loading) return this.info;
    this.loading = true;
    try { this.info = await this.api.binInfo(); } catch (e) { this.info = null; } finally { this.loading = false; }
    this.infoIn = BIN_INFO_EVERY;
    return this.info;
  }

  get on() { return !!(this.info && this.info.mode && this.info.mode !== 'off'); }

  // The icon, if a cat can get at it: raids on, icons showing, and no window over it.
  reachableIcon() {
    const info = this.info;
    if (!this.on || !info.icon) return null;
    const r = info.icon;
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const covered = this.world.windows.some((w) => cx > w.x && cx < w.x + w.width && cy > w.y && cy < w.y + w.height);
    return covered ? null : r;
  }

  // How much a file fills a cat up (log of its size).
  fillFor(bytes) {
    const [b0, b1] = SNACK_FILL_BYTES;
    const p = clamp((Math.log10(Math.max(bytes || 0, 1)) - Math.log10(b0)) / (Math.log10(b1) - Math.log10(b0)), 0, 1);
    return lerp(SNACK_FILL[0], SNACK_FILL[1], p);
  }

  // ---------- the snack ----------
  // Out of the bin (from = icon spot) into the cat's paw.
  pull(cat, from, name) {
    const s = { phase: 'fly', x: from.x, y: from.y, from, cat, t: 0, amount: 1, name, ground: null };
    this.snacks.push(s);
    return s;
  }

  // Landed with it: put it down right in front of the cat's nose, ready to eat.
  putDown(s) {
    const cat = s.cat;
    s.phase = 'ground';
    s.ground = cat.ground;
    s.x = cat.x + cat.facing * 28 * cat.scale;
    s.y = cat.ground.y;
    s.kind = 'paper'; // goEat treats it like a bowl of food
  }

  remove(s) { this.snacks = this.snacks.filter((o) => o !== s); }

  // One tick of munching: returns false when it's gone.
  chew(s, dt, needs, fill) {
    const take = Math.min(dt / SNACK_CHEW_TIME, s.amount);
    s.amount -= take;
    needs.hunger = Math.min(1, needs.hunger + fill * take);
    s.bitIn = (s.bitIn || 0) - dt;
    if (s.bitIn <= 0) { s.bitIn = BIT_EVERY; this.crumbs(s.x, s.y - 6, 2); }
    return s.amount > 0.001;
  }

  crumbs(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.bits.push({ x, y, vx: rand(-55, 55), vy: rand(-90, -30), a: rand(0, TAU), va: rand(-8, 8), t: 0, life: rand(0.7, 1.2), w: rand(2, 4) });
    }
  }

  say(cat, text, sad = false) {
    this.labels = this.labels.filter((l) => l.cat !== cat);
    this.labels.push({ cat, text, t: 0, sad });
  }

  // "a-very-long-file-name-here.docx" -> "a-very-long-fi…here.docx": keeps the end, where
  // the extension is.
  static shortName(name) {
    if (name.length <= LABEL_NAME_CHARS) return name;
    const tail = Math.min(12, Math.floor(LABEL_NAME_CHARS / 2));
    return name.slice(0, LABEL_NAME_CHARS - tail - 1) + '\u2026' + name.slice(-tail);
  }

  // Where a carried snack sits: up at the reaching paw on the wall, else in its mouth.
  heldSpot(s) {
    const c = s.cat, k = c.scale;
    if (c.state === 'wallClimb' && c.wall) {
      const side = c.wall.reachAim && c.wall.reachAim.x < 0 ? -1 : 1;
      return { x: c.x + side * 20 * k, y: c.y - 60 * k };
    }
    return { x: c.x + c.facing * 30 * k, y: c.y - 30 * k };
  }

  // ---------- loop ----------
  update(dt, anyHungry) {
    if (anyHungry) {
      this.infoIn -= dt;
      if (this.infoIn <= 0) this.refresh();
    }
    for (const s of this.snacks) {
      s.t += dt;
      if (s.phase === 'fly') {
        const to = this.heldSpot(s);
        const p = clamp(s.t / SNACK_FLY_TIME, 0, 1);
        s.x = lerp(s.from.x, to.x, p);
        s.y = lerp(s.from.y, to.y, p) - Math.sin(p * Math.PI) * 26; // a little arc
        if (p >= 1) s.phase = 'held';
      } else if (s.phase === 'held') {
        const to = this.heldSpot(s);
        s.x = to.x; s.y = to.y;
      }
    }
    for (const b of this.bits) {
      b.t += dt; b.vy += 260 * dt; b.vx *= 0.98;
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
    }
    this.bits = this.bits.filter((b) => b.t < b.life);
    for (const l of this.labels) l.t += dt;
    this.labels = this.labels.filter((l) => l.t < LABEL_SHOW && !l.cat.hidden);
  }

  draw(ctx) {
    for (const s of this.snacks) this.drawSnack(ctx, s);
    for (const b of this.bits) {
      ctx.save();
      ctx.globalAlpha = clamp((b.life - b.t) / 0.3, 0, 1);
      ctx.translate(b.x, b.y);
      ctx.rotate(b.a);
      ctx.fillStyle = PAPER.fill;
      ctx.fillRect(-b.w / 2, -b.w / 3, b.w, b.w * 0.66);
      ctx.restore();
    }
    for (const l of this.labels) this.drawLabel(ctx, l);
  }

  // A crumpled paper ball that gets smaller as it is eaten.
  drawSnack(ctx, s) {
    const k = s.cat.scale;
    const r = SNACK_R * Math.max(k, 0.75) * (0.35 + 0.65 * s.amount);
    ctx.save();
    ctx.translate(s.x, s.y - (s.phase === 'ground' ? r * 0.9 : 0));
    ctx.rotate(s.phase === 'fly' ? s.t * 14 : 0.3);
    if (s.phase === 'ground') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath(); ctx.ellipse(0, r * 0.9, r * 1.1, r * 0.28, -0.3, 0, TAU); ctx.fill();
    }
    // Lumpy outline: a circle with a few dents.
    ctx.beginPath();
    const N = 9;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU;
      const rr = r * (i % 3 === 0 ? 0.82 : i % 2 ? 1.05 : 0.95);
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = PAPER.fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = PAPER.line;
    ctx.stroke();
    // Shade on the lower half and a few crease lines.
    ctx.fillStyle = PAPER.shade;
    ctx.beginPath(); ctx.ellipse(r * 0.15, r * 0.35, r * 0.7, r * 0.45, 0.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = PAPER.line;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.2); ctx.lineTo(-r * 0.1, r * 0.1); ctx.lineTo(r * 0.5, -r * 0.35);
    ctx.moveTo(-r * 0.2, -r * 0.7); ctx.lineTo(0, -r * 0.2);
    ctx.moveTo(r * 0.1, r * 0.55); ctx.lineTo(r * 0.55, r * 0.2);
    ctx.stroke();
    ctx.restore();
  }

  // A small rounded tag above the cat's head: "nom: file.txt" (or "empty..." when sad).
  drawLabel(ctx, l) {
    const c = l.cat, k = c.scale;
    const fade = Math.min(clamp(l.t / 0.2, 0, 1), clamp((LABEL_SHOW - l.t) / 0.5, 0, 1));
    // Above the head; never off the top of the screen (the cat may be way up there).
    const y = Math.max(c.y - 96 * k - Math.min(l.t, 0.4) * 10, 30);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    const w = ctx.measureText(l.text).width + 18, h = 22;
    const x = clamp(c.x - w / 2, 4, c.W - w - 4);
    ctx.fillStyle = l.sad ? 'rgba(60,64,72,0.92)' : 'rgba(34,30,26,0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y - h, w, h, 11);
    ctx.fill();
    // Little pointer down to the cat.
    const px = clamp(c.x, x + 12, x + w - 12);
    ctx.beginPath(); ctx.moveTo(px - 5, y); ctx.lineTo(px + 5, y); ctx.lineTo(px, y + 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = l.sad ? '#c9ced8' : '#fff6e6';
    ctx.textBaseline = 'middle';
    ctx.fillText(l.text, x + 9, y - h / 2 + 0.5);
    ctx.restore();
  }
}
