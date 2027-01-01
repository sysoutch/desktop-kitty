// household.js — all the cats on the desktop. Each cat has its own mind (brain.js),
// food and water meters (needs.js) and mischief; they share the bowls (Pantry) and the
// cursor chase. Cats that play together grow a bond; a strong bond between two grown
// cats (both fed, some time since the last litter) brings a kitten, which follows its
// parents around and grows up over time. The household is saved through main.

const MAX_CATS = 6;                 // grown-ups plus kittens
const MAX_KITTENS = 3;
const BOND_FOR_KITTEN = 4;          // play sessions (grooming counts 1.5)
const KITTEN_COOLDOWN_MIN = 15;     // minutes between litters
const KITTEN_FED_ENOUGH = 0.4;      // both parents' food and water above this
const KITTEN_GROW_HOURS = 1;        // kitten to grown-up
const KITTEN_SCALE = 0.55;
const HOUSEHOLD_SAVE_EVERY = 30;    // s
const BOWL_PAIR_GAP = 160;          // px between the food and the water bowl
const FIGHT_CLOUD_TIME = 2.6;       // s
const CLIMB_STATES = ['climb', 'wallClimb']; // up a screen edge, window side or the screen
const CLOUD_POP_APART = 34;         // px from the cloud's middle

class Pantry {
  constructor() { this.bowls = []; this.t = 0; }

  // Put a bowl of `kind` on the floor near `cat` (or refill the one that is there).
  give(kind, cat) {
    const existing = this.bowls.find((b) => b.kind === kind);
    if (existing) {
      existing.amount = 1;
      existing.emptyFor = 0;
      existing.born = this.t;
      return;
    }
    const other = this.bowls.find((b) => b.kind !== kind);
    const range = cat.map.floorRange(cat.x);
    let x = clamp(cat.x + cat.facing * BOWL_GAP, range.x0 + 40, range.x1 - 40);
    // The two bowls stand far enough apart for two cats to eat at once without
    // standing on top of each other.
    if (other && Math.abs(other.x - x) < BOWL_PAIR_GAP) {
      let side = x >= other.x ? 1 : -1;
      if (other.x + side * BOWL_PAIR_GAP > range.x1 - 30 || other.x + side * BOWL_PAIR_GAP < range.x0 + 30) side = -side;
      x = other.x + side * BOWL_PAIR_GAP;
    }
    x = clamp(x, range.x0 + 30, range.x1 - 30);
    const ground = cat.floorGround(x);
    this.bowls.push({ kind, x, y: ground.y, ground, amount: 1, emptyFor: 0, born: this.t, eater: null });
  }

  update(dt) {
    this.t += dt;
    for (const b of this.bowls) if (b.amount <= 0 && !b.eater) b.emptyFor += dt;
    this.bowls = this.bowls.filter((b) => b.emptyFor < BOWL_EMPTY_STAYS);
  }

  draw(ctx, drawBowl) { for (const b of this.bowls) drawBowl(ctx, b); }
}

class Household {
  constructor({ map, world, scratches, api }) {
    this.map = map;
    this.world = world;
    this.scratches = scratches;
    this.api = api;
    this.members = [];       // { cat, mischief, needs, brain }
    this.pantry = new Pantry();
    this.bin = new BinSnacks(api, world); // Recycle Bin raids (binSnacks.js)
    this.icons = new DeskIcons(api, world); // desktop icon games (deskIcons.js)
    this.bonds = {};         // "idA|idB" -> bond points
    this.lastKitten = 0;     // ms timestamp
    this.clouds = [];        // fight clouds { x, y, t, cats: [a, b] }
    this.saveIn = HOUSEHOLD_SAVE_EVERY;
    this.mischiefState = null;
    this.loaded = false;
    this.paused = false;     // tray "Pause": everyone naps, no goals, mischief or hunger
  }

  get cats() { return this.members.map((m) => m.cat); }
  memberOf(cat) { return this.members.find((m) => m.cat === cat) || null; }
  kittens() { return this.members.filter((m) => m.cat.kitten); }

  // opts: { id, coat, kitten, born, parents, hunger, thirst, at, x, near }
  add(opts = {}) {
    if (this.members.length >= MAX_CATS) return null;
    const cat = new Cat(this.map, this.world, opts);
    cat.scratches = this.scratches;
    cat.household = this;
    const mischief = new Mischief(cat, this.api);
    if (this.mischiefState) mischief.setState(this.mischiefState);
    const needs = new Needs(cat, this.pantry);
    needs.load(opts.hunger != null ? opts : null);
    const brain = new Brain(cat, { world: this.world, map: this.map, mischief, needs, household: this });
    const m = { cat, mischief, needs, brain };
    this.members.push(m);
    this.updateGrowth(m);
    // Start on the floor: next to `near` (a parent / the other cat) or where asked.
    cat.setDefaultGround();
    const near = opts.near;
    // Without a spot: spread out around the start point instead of all on one pixel.
    const spread = this.members.length > 1 ? cat.x + rand(-260, 260) : null;
    const x = opts.x != null ? opts.x : near ? near.x + rand(-60, 60) : spread;
    if (x != null) {
      cat.ground = cat.floorGround(x);
      cat.x = clamp(x, cat.ground.x0 + 20, cat.ground.x1 - 20);
      cat.y = cat.ground.y;
      if (near && near.ground.id != null) {
        // Next to it up on its window, if there is room there.
        const g = this.world.surfaceFor(near.ground.id, x);
        if (g) { cat.ground = g; cat.x = clamp(x, g.x0 + 16, g.x1 - 16); cat.y = g.y; }
      }
    }
    return m;
  }

  remove(cat) {
    if (this.members.length <= 1) return false;
    const m = this.memberOf(cat);
    if (!m) return false;
    cat.spawnAt('poof', cat.x, cat.y - 30 * cat.scale);
    // Leave a last poof behind: the particles live on the cat, so copy one to a friend.
    const friend = this.members.find((o) => o !== m);
    if (friend) friend.cat.spawnAt('poof', cat.x, cat.y - 30 * cat.scale);
    cat.failAct('gone');
    this.members = this.members.filter((o) => o !== m);
    for (const k of Object.keys(this.bonds)) if (k.includes(cat.id)) delete this.bonds[k];
    this.save();
    return true;
  }

  // A new grown-up cat with a coat nobody has yet.
  adopt(near) {
    const used = new Set(this.cats.map((c) => c.pal.name));
    const coat = COATS.find((c) => !used.has(c.name)) || COATS[Math.floor(Math.random() * COATS.length)];
    const m = this.add({ coat, near, hunger: 0.8, thirst: 0.8 });
    if (m && this.paused) m.cat.setState('sleep');
    if (m) { m.cat.spawnAt('poof', m.cat.x, m.cat.y - 30); this.save(); }
    return m;
  }

  // Tray "Pause": stop whatever each cat is doing; free cats curl up for a nap.
  setPaused(on) {
    this.paused = !!on;
    for (const m of this.members) {
      m.cat.abortTab('paused');
      m.cat.failAct('paused');
      m.cat.stopChase();
      m.needs.ask = null;
      if (this.paused) {
        // Up on a wall or screen edge: let go and drop down; it naps once it lands.
        if (CLIMB_STATES.includes(m.cat.state)) { m.cat.climb = null; m.cat.letGoOfWall(); }
        else if (m.cat.isFree()) m.cat.setState('sleep');
      }
      else {
        if (m.cat.state === 'sleep') m.cat.goIdle();
        m.brain.rest = rand(2, 6); // stretch a moment before picking a goal
      }
    }
  }

  setMischief(state) {
    this.mischiefState = state;
    for (const m of this.members) m.mischief.setState(state);
  }

  // ---------- bonds and kittens ----------
  bondKey(a, b) { return [a.id, b.id].sort().join('|'); }
  bond(a, b) { return this.bonds[this.bondKey(a, b)] || 0; }
  addBond(a, b, pts) { this.bonds[this.bondKey(a, b)] = this.bond(a, b) + pts; }

  // After a cuddle: maybe a kitten.
  maybeKitten(a, b) {
    if (a.kitten || b.kitten) return null;
    if (this.kittens().length >= MAX_KITTENS || this.members.length >= MAX_CATS) return null;
    if (this.bond(a, b) < BOND_FOR_KITTEN) return null;
    if (Date.now() - this.lastKitten < KITTEN_COOLDOWN_MIN * 60000) return null;
    const fed = (c) => { const n = this.memberOf(c).needs; return n.hunger > KITTEN_FED_ENOUGH && n.thirst > KITTEN_FED_ENOUGH; };
    if (!fed(a) || !fed(b)) return null;
    return this.birth(a, b);
  }

  birth(a, b) {
    const x = (a.x + b.x) / 2;
    const m = this.add({
      kitten: true, coat: mixCoats(a.pal, b.pal), parents: [a.id, b.id],
      near: a, x, hunger: 0.9, thirst: 0.9,
    });
    if (!m) return null;
    this.bonds[this.bondKey(a, b)] = 0;
    this.lastKitten = Date.now();
    m.cat.spawnAt('poof', m.cat.x, m.cat.y - 14);
    for (let i = 0; i < 5; i++) { a.spawnParticle('heart'); b.spawnParticle('heart'); }
    this.save();
    return m;
  }

  // Kittens grow from KITTEN_SCALE to full size; grown ones stop being kittens.
  updateGrowth(m) {
    const c = m.cat;
    if (!c.kitten) { c.scale = 1; return; }
    const p = clamp((Date.now() - c.born) / (KITTEN_GROW_HOURS * 3600000), 0, 1);
    c.scale = lerp(KITTEN_SCALE, 1, p);
    if (p >= 1) { c.kitten = false; this.save(); }
  }

  // ---------- fight cloud (wrestling) ----------
  // Both cats vanish into a rolling dust cloud with paws, tails and stars poking out.
  fightCloud(a, b) {
    return new Promise((resolve) => {
      const x = (a.x + b.x) / 2, y = Math.min(a.y, b.y);
      a.hidden = b.hidden = true;
      this.clouds.push({ x, y, t: 0, cats: [a, b], scale: (a.scale + b.scale) / 2, resolve });
    });
  }

  updateClouds(dt) {
    for (const c of this.clouds) {
      c.t += dt;
      if (c.t >= FIGHT_CLOUD_TIME) {
        // Pop out of the cloud on either side of it, not on top of each other.
        c.cats.forEach((cat, i) => {
          const g = cat.ground;
          cat.x = clamp(c.x + (i ? 1 : -1) * CLOUD_POP_APART * cat.scale, g.x0 + 16, g.x1 - 16);
          cat.hidden = false;
          cat.spawnAt('dust', cat.x, cat.y);
        });
        c.resolve();
      }
    }
    this.clouds = this.clouds.filter((c) => c.t < FIGHT_CLOUD_TIME);
  }

  drawCloud(ctx, c) {
    const s = c.scale;
    const [a, b] = c.cats;
    ctx.save();
    ctx.translate(c.x + Math.sin(c.t * 23) * 3 * s, c.y - 30 * s + Math.sin(c.t * 17) * 2 * s);
    // Limbs and tails flailing out of the cloud.
    const limbs = 7;
    for (let i = 0; i < limbs; i++) {
      const ang = c.t * (i % 2 ? 5 : -4) + i * (TAU / limbs);
      const len = (30 + Math.sin(c.t * 13 + i) * 8) * s;
      const coat = i % 2 ? a.pal : b.pal;
      ctx.strokeStyle = coat.fur;
      ctx.lineWidth = (i === 3 ? 7 : 6) * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 14 * s, Math.sin(ang) * 10 * s);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len * 0.75);
      ctx.stroke();
      ctx.fillStyle = i === 3 ? coat.furDark : coat.furLight;
      ctx.beginPath();
      ctx.arc(Math.cos(ang) * len, Math.sin(ang) * len * 0.75, 4 * s, 0, TAU);
      ctx.fill();
    }
    // The cloud: overlapping puffs that churn.
    ctx.fillStyle = COLORS.dust;
    for (let i = 0; i < 9; i++) {
      const ang = i * (TAU / 9) + c.t * 3;
      const r = (14 + Math.sin(c.t * 9 + i * 2) * 3) * s;
      ctx.beginPath();
      ctx.arc(Math.cos(ang) * 20 * s, Math.sin(ang) * 13 * s, r, 0, TAU);
      ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 0, 22 * s, 0, TAU); ctx.fill();
    // Stars and a "!" now and then.
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 3; i++) {
      const ang = c.t * 6 + i * 2.1;
      const px = Math.cos(ang) * 34 * s, py = Math.sin(ang) * 22 * s - 6 * s;
      this.star(ctx, px, py, 5 * s);
    }
    ctx.restore();
  }

  star(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.45 : r;
      const a = -Math.PI / 2 + i * Math.PI / 5;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  // ---------- loop ----------
  update(dt) {
    this.pantry.update(dt);
    this.bin.update(dt, !this.paused && this.members.some((m) => m.needs.hunger < ASK_BELOW));
    this.icons.update(dt, !this.paused && this.mischiefState && this.mischiefState.level !== 'off');
    this.updateClouds(dt);
    for (const m of this.members) {
      m.cat.update(dt);
      if (this.paused) {
        // Napping: clicks still get a reaction, then it curls up again. No hunger either.
        if (m.cat.isFree() || m.cat.state === 'sit') m.cat.setState('sleep');
        continue;
      }
      m.mischief.update(dt);
      m.needs.update(dt);
      m.brain.update(dt);
    }
    this.growIn = (this.growIn || 0) - dt;
    if (this.growIn <= 0) { this.growIn = 5; for (const m of this.members) this.updateGrowth(m); }
    this.saveIn -= dt;
    if (this.saveIn <= 0) { this.saveIn = HOUSEHOLD_SAVE_EVERY; this.save(); }
  }

  draw(ctx) {
    // Cats further up the screen first, so lower ones overlap them.
    const order = [...this.members].sort((a, b) => a.cat.y - b.cat.y);
    for (const m of order) if (!m.cat.hidden) m.cat.draw(ctx);
    for (const c of this.clouds) this.drawCloud(ctx, c);
    const any = this.members[0];
    if (any) this.pantry.draw(ctx, (c, b) => any.needs.drawBowl(c, b));
    this.bin.draw(ctx);
    for (const m of this.members) if (!m.cat.hidden) m.needs.draw(ctx);
  }

  // Topmost cat under the mouse.
  catAt(mx, my) {
    const order = [...this.members].sort((a, b) => b.cat.y - a.cat.y);
    const m = order.find((o) => !o.cat.hidden && o.cat.hitTest(mx, my));
    return m ? m.cat : null;
  }

  onDisplaysChanged() { for (const c of this.cats) c.onDisplaysChanged(); }
  onWorldChanged() { for (const c of this.cats) c.onWorldChanged(); }

  // ---------- saving ----------
  snapshot() {
    return {
      cats: this.members.map(({ cat, needs }) => ({
        id: cat.id, coat: cat.pal, kitten: cat.kitten, born: cat.born, parents: cat.parents,
        hunger: needs.hunger, thirst: needs.thirst, at: Date.now(),
      })),
      bonds: this.bonds,
      lastKitten: this.lastKitten,
    };
  }

  save() {
    if (this.loaded && this.api && this.api.saveHousehold) this.api.saveHousehold(this.snapshot());
  }

  // saved = snapshot() from last time, or null (first start: one ginger cat).
  // legacyNeeds = the single cat's meters saved by an older version.
  load(saved, legacyNeeds) {
    for (const m of [...this.members]) m.cat.failAct('reload');
    this.members = [];
    if (saved && saved.cats && saved.cats.length) {
      for (const c of saved.cats) this.add(c);
      this.bonds = saved.bonds || {};
      this.lastKitten = saved.lastKitten || 0;
    } else {
      this.add({ coat: COATS[0], ...(legacyNeeds || {}) });
    }
    this.loaded = true;
    this.save();
  }
}
