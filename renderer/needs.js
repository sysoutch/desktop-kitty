// needs.js — one cat's food and water. Both meters drain over time (also while the app
// is closed, at half speed) and are saved with the household (household.js). "Feed" / "Give water" in the menu put a
// bowl on the floor; the cat goes over and eats or drinks it. Low meters make it ask
// (thought bubble with a bowl or a drop); empty ones make it angry: angry face, hisses
// instead of purring, scratches the screen and plays its mischief much more often
// (never beyond the mischief level chosen in the menu).

const HUNGER_HOURS = 3;          // full to empty
const THIRST_HOURS = 2;
const OFFLINE_DRAIN = 0.5;       // share of that speed while the app is closed
const ASK_BELOW = 0.35;          // starts asking
const ANGRY_BELOW = 0.12;        // gets angry
const FULL_ENOUGH = 0.95;        // won't bother with a bowl above this
const EAT_RATE = 0.22;           // meter (and bowl) per second while eating
const ASK_EVERY = [25, 45];      // s between requests
const ASK_EVERY_ANGRY = [10, 18];
const ASK_SHOW = 3.5;            // s a thought bubble stays
const ASK_MEOW_CHANCE = 0.5;     // a request comes with a meow
const BOWL_EMPTY_STAYS = 90;     // s an empty bowl stays before it is cleared away
const BOWL_GAP = 70;             // px from the cat where a new bowl is put down
const MEAL_RETRY = 4;            // s before trying again after an interrupted meal

const BOWL_LOOK = {
  food: { bowl: '#c8553d', rim: '#e27a5f', inside: '#7a3b2b' },
  water: { bowl: '#3d7cc8', rim: '#6aa3e6', inside: '#2a5590' },
};

const NEEDY_BELOW = 0.45;

class Needs {
  // pantry = the household's shared bowls (household.js)
  constructor(cat, pantry) {
    this.cat = cat;
    this.pantry = pantry;
    this.hunger = 0.8;   // 1 = full
    this.thirst = 0.8;
    this.busy = false;   // a meal is in progress
    this.retryIn = 0;
    this.askIn = rand(...ASK_EVERY) * 0.4;
    this.ask = null;     // { kind, t } while a thought bubble shows
    this.t = 0;
  }

  get bowls() { return this.pantry.bowls; }

  // Saved values: { hunger, thirst, at } (at = ms timestamp), or null for a new cat.
  load(saved) {
    if (!saved) return;
    const hours = Math.max(0, (Date.now() - (saved.at || Date.now())) / 3600000) * OFFLINE_DRAIN;
    this.hunger = clamp((saved.hunger ?? 0.8) - hours / HUNGER_HOURS, 0, 1);
    this.thirst = clamp((saved.thirst ?? 0.8) - hours / THIRST_HOURS, 0, 1);
  }

  get lowest() { return Math.min(this.hunger, this.thirst); }
  get angry() { return this.lowest < ANGRY_BELOW; }
  get asking() { return this.lowest < ASK_BELOW; }
  neededKind() { return this.hunger <= this.thirst ? 'food' : 'water'; }
  level(kind) { return kind === 'food' ? this.hunger : this.thirst; }

  // Menu: put a bowl down near this cat (the whole household shares it).
  give(kind) { this.pantry.give(kind, this.cat); }

  update(dt) {
    this.t += dt;
    this.hunger = Math.max(0, this.hunger - dt / (HUNGER_HOURS * 3600));
    this.thirst = Math.max(0, this.thirst - dt / (THIRST_HOURS * 3600));
    const cat = this.cat;
    cat.angry = this.angry;
    cat.needy = this.lowest < NEEDY_BELOW; // a bit hungry/thirsty: sadder reactions

    // Asking for food / water.
    if (this.ask) {
      this.ask.t += dt;
      if (this.ask.t > ASK_SHOW) this.ask = null;
    }
    if (this.asking && !this.busy) {
      this.askIn -= dt;
      if (this.askIn <= 0) {
        this.askIn = rand(...(this.angry ? ASK_EVERY_ANGRY : ASK_EVERY));
        this.ask = { kind: this.neededKind(), t: 0 };
        if (Math.random() < ASK_MEOW_CHANCE) cat.meow();
      }
    }

    // Something to eat or drink, and it wants it: go for it.
    if (this.retryIn > 0) this.retryIn -= dt;
    if (!this.busy && this.retryIn <= 0 && (cat.isFree() || cat.state === 'sleep' || cat.state === 'yell')) {
      const bowl = this.bowls
        .filter((b) => b.amount > 0 && !b.eater && this.level(b.kind) < FULL_ENOUGH)
        .sort((a, b) => this.level(a.kind) - this.level(b.kind))[0];
      if (bowl) this.meal(bowl);
    }
  }

  async meal(bowl) {
    this.busy = true;
    this.ask = null;
    bowl.eater = this.cat; // one cat at a bowl at a time
    try {
      await this.cat.goEat(bowl, (dt) => {
        // One tick of eating: meter up, bowl down. Returns false when done.
        const take = Math.min(EAT_RATE * dt, bowl.amount, 1 - this.level(bowl.kind));
        bowl.amount -= take;
        if (bowl.kind === 'food') this.hunger += take; else this.thirst += take;
        return bowl.amount > 0.001 && this.level(bowl.kind) < 0.999;
      });
    } catch (e) {
      this.retryIn = MEAL_RETRY; // picked up or called away: try again in a bit
    } finally {
      this.busy = false;
      if (bowl.eater === this.cat) bowl.eater = null;
    }
  }

  // ---------- drawing ----------
  // Bubbles and the anger mark float above the cat. Bowls are drawn once for the whole
  // household, in front of the cats (their heads dip into them), with drawBowl.
  draw(ctx) {
    const cat = this.cat;
    if (cat.angry && cat.state !== 'sleep') this.drawAngerMark(ctx);
    if (this.ask && cat.state !== 'drag') this.drawThought(ctx);
  }

  drawBowl(ctx, b) {
    const s = 1; // bowls are grown-up size, also for kittens
    const look = BOWL_LOOK[b.kind];
    const t = this.pantry.t;
    const fadeIn = clamp((t - b.born) / 0.25, 0, 1);
    const fadeOut = clamp((BOWL_EMPTY_STAYS - b.emptyFor) / 4, 0, 1);
    const w = 17 * s, h = 10 * s, rimH = 4.5 * s;
    ctx.save();
    ctx.globalAlpha = Math.min(fadeIn, fadeOut);
    ctx.translate(b.x, b.y - (1 - fadeIn) * 14 * s); // drops into place
    // Shadow, body (a wide trapezoid), rim.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 1.05, 2.6 * s, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = look.bowl;
    ctx.beginPath();
    ctx.moveTo(-w, -h);
    ctx.lineTo(w, -h);
    ctx.quadraticCurveTo(w * 0.85, 0, w * 0.62, 0);
    ctx.lineTo(-w * 0.62, 0);
    ctx.quadraticCurveTo(-w * 0.85, 0, -w, -h);
    ctx.fill();
    ctx.fillStyle = look.rim;
    ctx.beginPath(); ctx.ellipse(0, -h, w, rimH, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = look.inside;
    ctx.beginPath(); ctx.ellipse(0, -h, w * 0.82, rimH * 0.66, 0, 0, TAU); ctx.fill();
    // Contents.
    if (b.amount > 0) {
      if (b.kind === 'water') {
        const k = 0.45 + 0.55 * b.amount;
        ctx.fillStyle = '#8fd0ff';
        ctx.beginPath(); ctx.ellipse(0, -h + 0.5 * s, w * 0.78 * k, rimH * 0.58 * k, 0, 0, TAU); ctx.fill();
        // Ripples while it laps.
        if (b.eater && b.eater.state === 'eat') {
          const r = (t * 1.6) % 1;
          ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - r)})`;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.ellipse(0, -h + 0.5 * s, w * 0.7 * k * r, rimH * 0.5 * k * r, 0, 0, TAU); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath(); ctx.ellipse(-w * 0.3, -h - 0.3 * s, 3 * s, 0.9 * s, 0, 0, TAU); ctx.fill();
      } else {
        // A heap of kibble that shrinks as it gets eaten.
        const n = Math.ceil(b.amount * 9);
        const spots = [[-9, 0], [-3, -1], [3, 0], [9, -0.5], [-6, -3], [0, -4], [6, -3.2], [-2.5, -6], [3, -6.5]];
        for (let i = 0; i < n; i++) {
          const [px, py] = spots[i];
          ctx.fillStyle = i % 2 ? '#8a5a2b' : '#a86d36';
          ctx.beginPath(); ctx.ellipse(px * s, -h + py * s * 0.8, 2.8 * s, 2.2 * s, i, 0, TAU); ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // Head position, roughly, for whatever pose the cat is in.
  headPos() {
    const c = this.cat, s = c.scale;
    if (c.state === 'sit') return { x: c.x + c.facing * 11 * s, y: c.y - 40 * s };
    if (c.state === 'sleep') return { x: c.x + c.facing * 20 * s, y: c.y - 18 * s };
    if (c.state === 'wallClimb' || c.state === 'scratch') return { x: c.x, y: c.y - 49 * s };
    if (c.state === 'eat') return { x: c.x + c.facing * 28 * s, y: c.y - 17 * s };
    return { x: c.x + c.facing * 21 * s, y: c.y - 37 * s };
  }

  // The classic cartoon anger mark: four bent strokes, pulsing, above the head.
  drawAngerMark(ctx) {
    const c = this.cat, s = c.scale;
    const h = this.headPos();
    // Behind the ears (the thought bubble takes the space in front).
    const x = h.x - c.facing * 17 * s, y = h.y - 16 * s;
    const k = (1 + Math.sin(this.t * 7) * 0.12) * s;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    ctx.strokeStyle = '#e0352b';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(2, -6.5);
      ctx.quadraticCurveTo(2, -2, 6.5, -2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // A thought cloud with a bowl (hungry) or a drop (thirsty) in it.
  drawThought(ctx) {
    const c = this.cat, s = c.scale;
    const h = this.headPos();
    const a = this.ask;
    const alpha = clamp(Math.min(a.t / 0.25, (ASK_SHOW - a.t) / 0.4), 0, 1);
    const dir = c.facing;
    const bx = h.x + dir * 30 * s, by = h.y - 40 * s;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1.5;
    // Little trail of bubbles up from the head.
    for (const [t, r] of [[0.25, 2.2], [0.55, 3.4]]) {
      ctx.beginPath();
      ctx.arc(lerp(h.x + dir * 8 * s, bx, t), lerp(h.y - 14 * s, by + 12 * s, t), r * s, 0, TAU);
      ctx.fill(); ctx.stroke();
    }
    // Cloud.
    ctx.beginPath();
    for (const [ox, oy, r] of [[-9, 2, 9], [0, -4, 11], [10, 1, 9], [2, 6, 9]]) {
      ctx.moveTo(bx + (ox + r) * s, by + oy * s);
      ctx.arc(bx + ox * s, by + oy * s, r * s, 0, TAU);
    }
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (const [ox, oy, r] of [[-9, 2, 8], [0, -4, 10], [10, 1, 8], [2, 6, 8]]) {
      ctx.moveTo(bx + (ox + r) * s, by + oy * s);
      ctx.arc(bx + ox * s, by + oy * s, r * s, 0, TAU);
    }
    ctx.fill();
    // Icon.
    ctx.translate(bx + 1 * s, by + 1 * s);
    ctx.scale(s, s);
    if (a.kind === 'water') {
      ctx.fillStyle = '#3d8ee0';
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.bezierCurveTo(5, -3, 7, 1, 7, 3);
      ctx.arc(0, 3, 7, 0, Math.PI);
      ctx.bezierCurveTo(-7, 1, -5, -3, 0, -9);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(-2.5, 2, 1.5, 2.6, 0.4, 0, TAU); ctx.fill();
    } else {
      const look = BOWL_LOOK.food;
      ctx.fillStyle = '#a86d36';
      for (const [px, py] of [[-4, -3], [0, -5], [4, -3], [-1.5, -2], [2, -1.5]]) {
        ctx.beginPath(); ctx.arc(px, py, 2.3, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = look.bowl;
      ctx.beginPath();
      ctx.moveTo(-9, -1); ctx.lineTo(9, -1);
      ctx.quadraticCurveTo(8, 6, 5, 6); ctx.lineTo(-5, 6);
      ctx.quadraticCurveTo(-8, 6, -9, -1);
      ctx.fill();
      ctx.fillStyle = look.rim;
      ctx.fillRect(-9, -2, 18, 2.2);
    }
    ctx.restore();
  }
}
