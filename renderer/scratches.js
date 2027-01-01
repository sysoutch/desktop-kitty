// scratches.js — claw marks the cat leaves "in" the screen. Drawn on the overlay below
// the cat (the overlay is click-through, so they never get in the way), they stay for a
// while and then fade out. A cap keeps a busy cat from covering the desktop.

const SCRATCH_DRAW_TIME = 0.14;   // s: a mark is carved in over this long
const SCRATCH_LIFE = 50;          // s fully visible
const SCRATCH_FADE = 12;          // s to fade out afterwards
const SCRATCH_MAX = 70;           // oldest marks go first beyond this
const SCRATCH_CLAWS = 3;          // parallel lines per mark
const SCRATCH_SPACING = 4.2;      // px between claw lines (at scale 1)
const SCRATCH_WIDTH = 2.1;        // px at the thickest point

class Scratches {
  constructor() {
    this.marks = [];
  }

  // A claw swipe from (x, y) going `len` px in direction `angle` (radians, 0 = right,
  // PI/2 = down). scale = the cat's size. Lines are slightly uneven, like real claws.
  // Returns the mark, so a dragging claw can keep lengthening it with grow().
  add(x, y, angle, len, scale = 1) {
    const claws = [];
    for (let i = 0; i < SCRATCH_CLAWS; i++) {
      const off = (i - (SCRATCH_CLAWS - 1) / 2) * SCRATCH_SPACING * scale + rand(-0.6, 0.6);
      claws.push({
        off,
        start: rand(0, 0.12),                 // claws don't all touch down at once
        ratio: rand(0.78, 1.05),
        bend: rand(-0.08, 0.08),              // a slight curve
        width: SCRATCH_WIDTH * scale * rand(0.8, 1.15),
      });
    }
    const mark = { x, y, angle, claws, len, age: 0, live: false };
    this.marks.push(mark);
    if (this.marks.length > SCRATCH_MAX) this.marks.splice(0, this.marks.length - SCRATCH_MAX);
    return mark;
  }

  // Claws still dragging: the mark follows the paw instead of being carved in at once.
  grow(mark, len) {
    if (!mark) return;
    mark.len = len;
    mark.live = true;
    mark.age = Math.min(mark.age, SCRATCH_DRAW_TIME); // stays fresh while it grows
  }

  clear() { this.marks.length = 0; }

  update(dt) {
    for (const m of this.marks) m.age += dt;
    const gone = SCRATCH_LIFE + SCRATCH_FADE;
    if (this.marks.length && this.marks[0].age > gone) this.marks = this.marks.filter((m) => m.age <= gone);
  }

  draw(ctx) {
    for (const m of this.marks) {
      const fade = m.age < SCRATCH_LIFE ? 1 : 1 - (m.age - SCRATCH_LIFE) / SCRATCH_FADE;
      if (fade <= 0) continue;
      const carved = m.live ? 1 : clamp(m.age / SCRATCH_DRAW_TIME, 0, 1);
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      for (const c of m.claws) {
        const p = m.live ? 1 : clamp((carved - c.start) / (1 - c.start), 0, 1);
        if (p <= 0) continue;
        const l = m.len * c.ratio * p;
        // Groove (dark) with a bright edge beside it, so it reads on light and dark
        // backgrounds alike, like a scratch in glass.
        this.sliver(ctx, c.off, l, c.bend, c.width, `rgba(25, 20, 18, ${0.5 * fade})`);
        this.sliver(ctx, c.off - c.width * 0.55, l * 0.96, c.bend, c.width * 0.55, `rgba(255, 255, 255, ${0.55 * fade})`);
      }
      ctx.restore();
    }
  }

  // A tapered line along +x (pointed ends, widest a third of the way in), offset
  // sideways by `off` and bowed by `bend`.
  sliver(ctx, off, len, bend, width, color) {
    const bow = bend * Math.min(len, 40); // long drag tracks stay nearly straight
    const wMid = width / 2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, off);
    ctx.quadraticCurveTo(len * 0.35, off - wMid + bow, len, off + bow * 0.5);
    ctx.quadraticCurveTo(len * 0.35, off + wMid + bow, 0, off);
    ctx.fill();
  }
}
