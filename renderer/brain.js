// brain.js — what the cat wants to do next. Instead of rolling dice every few seconds,
// it picks a goal (explore that window up there, find a nap spot, patrol its ledge,
// sharpen its claws, hunt some tabs, beg for food...), works toward it step by step
// (walk, hop, or climb the screen until it is level with a window and leap across),
// with small detours on the way, finishes it, rests a moment and picks the next one.
// Food, a cursor chase, being picked up etc. interrupt a goal; the brain then simply
// starts over with a new one.

const GOAL_REST = [1.5, 5];        // s of calm between goals
const GOAL_RETRY = [2, 4];         // after an interrupted goal
const HOP_UP_MAX = 210;            // px it can jump up onto a ledge
const HOP_SIDE_MAX = 520;          // ...and across
const CLIMB_BESIDE_GAP = 55;       // climbs this far beside a window before leaping over
const DETOUR_CHANCE = 0.3;         // per leg of a trip: stop to look around, scratch, ...
const ENERGY_HOURS = 0.6;          // awake this long: wants a nap
const MISCHIEF_COOLDOWN = [40, 90];
const ANGRY_MISCHIEF_COOLDOWN = [10, 22];
// Recycle Bin raids (binSnacks.js): hungry, no food down, and the bin icon in reach.
const RAID_HUNGRY = 3;
const RAID_ANGRY = 6;
const RAID_EMPTY_BIN = 0.4;        // it still checks now and then, and is disappointed
const RAID_AIM = { x: 0.62, y: 0.42 }; // where in the icon's box the paw goes (the bin picture)
const RAID_HANG = { x: 48, y: 44 };    // where the cat hangs, from that spot (px at full size)
const RAID_REACH_TIME = 1.4;           // s of pawing around in the bin
const RAID_CLIMB_TRIES = 3;            // climbs before a slippery screen wins
const LAND_WAIT = 6;                   // s to wait for a drop to finish
// Desktop icon games (deskIcons.js), part of the mischief level ("Playful" moves them).
const ICON_PLAY = 1.2;
const ICON_COOLDOWN = [60, 150];       // s between icon games
const ICON_COOLDOWN_ANGRY = [25, 50];
const ICON_GAMES = { bat: 0.45, carry: 0.35, swap: 0.2 };
const ICON_AIM = { x: 0.5, y: 0.45 };  // paw at the middle of the picture
const ICON_SWATS = [1, 3];
const ICON_SWAT_TIME = 0.5;            // s of pawing before a swat lands
const ICON_GRAB_TIME = 0.7;
const ICON_BAT_DIST = [90, 170];       // px a swat knocks an icon

// Base weights; goalWeights() adjusts them for mood, needs and what is possible.
const GOALS = {
  explore: 3,      // go to another window (often one it has to climb to)
  patrol: 1.6,     // walk its ledge end to end, peek over the edges
  nap: 0.6,        // find a spot and sleep (much more when tired)
  scratch: 0.7,    // sharpen its claws on the screen
  watch: 1,        // sit and watch the cursor
  mischief: 1.4,   // go play with tabs / window buttons (if allowed)
  icons: 0,        // bat, carry or swap desktop icons (when some are in sight)
  climbEdge: 0.5,  // climb a screen edge or window side for fun
  beg: 0,          // hungry or thirsty and no bowl: follow you around and meow
  raid: 0,         // hungry and no food: climb to the desktop Recycle Bin and eat a file
  play: 0,         // play with another cat (only with company)
  follow: 0,       // kittens: stay close to a parent
};
const PLAY_WITH_COMPANY = 2.4;
const KITTEN_GOALS = { explore: 0.8, patrol: 1, nap: 1, scratch: 0.3, watch: 1.2, climbEdge: 0.2, play: 3, follow: 3, mischief: 0 };
const PARTNER_WAIT = 8;            // s to wait near a busy playmate before giving up
const TAG_ROUNDS = [2, 4];
const GROOM_HEARTS = [3, 5];
const GROOM_GAP = 52;              // px between two grooming cats (nose to nose)

const GOAL_LABELS = {
  explore: 'exploring another window',
  patrol: 'patrolling its ledge',
  nap: 'looking for a nap spot',
  scratch: 'sharpening its claws',
  watch: 'watching your cursor',
  mischief: 'up to mischief',
  icons: 'playing with your desktop icons',
  climbEdge: 'climbing for fun',
  beg: 'begging for food',
  raid: 'raiding the Recycle Bin',
  play: 'playing with a friend',
  follow: 'following a parent',
};

function pickOne(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

class Brain {
  constructor(cat, { world, map, mischief, needs, household }) {
    this.cat = cat;
    this.household = household || null;
    this.heldBy = null;        // another cat's brain is playing with this cat
    this.world = world;
    this.map = map;
    this.mischief = mischief;
    this.needs = needs;
    this.goal = null;          // name of the running goal
    this.rest = rand(...GOAL_REST);
    this.energy = 1;
    this.lastGoal = null;
    this.mischiefIn = rand(...MISCHIEF_COOLDOWN) * 0.5;
    this.iconsIn = rand(...ICON_COOLDOWN) * 0.4;
    this.onGoal = null;        // callback(label) when the goal changes (menu status)
    this.wanted = null;        // a goal asked for from the menu, started as soon as it can
    cat.brain = this;
    mischief.brainDriven = true; // its auto-play now comes from the "mischief" goal
  }

  get label() {
    if (this.heldBy) return 'playing with a friend';
    return this.goal ? GOAL_LABELS[this.goal] : 'taking a break';
  }

  setGoal(name) {
    this.goal = name;
    if (this.onGoal) this.onGoal(this.label);
  }

  update(dt) {
    const cat = this.cat;
    if (cat.state === 'sleep') this.energy = Math.min(1, this.energy + dt / 90);
    else this.energy = Math.max(0, this.energy - dt / (ENERGY_HOURS * 3600));
    if (this.mischiefIn > 0) this.mischiefIn -= dt * (cat.angry ? 4 : 1);
    if (this.iconsIn > 0) this.iconsIn -= dt;
    if (this.goal || this.heldBy) return;
    // Only start something when nothing else has the cat.
    const calm = cat.state === 'idle' || cat.state === 'sit' || cat.state === 'walk';
    if (!calm || cat.chase || this.needs.busy || this.mischief.busy) return;
    this.rest -= dt;
    if (this.rest > 0) return;
    const next = this.wanted || this.pickGoal();
    this.wanted = null;
    this.run(next);
  }

  // Menu trick: drop whatever it is doing and do `name` next.
  doNext(name) {
    this.wanted = name;
    this.rest = 0;
    this.cat.failAct('asked'); // ends the running goal at its current step
    if (this.cat.state === 'sleep') this.cat.goIdle(0.2, 0.4);
  }

  goalWeights() {
    const cat = this.cat;
    const w = cat.kitten ? { ...GOALS, ...KITTEN_GOALS } : { ...GOALS };
    const onWindow = cat.ground.id != null;
    if (this.others().length && !cat.kitten) w.play = PLAY_WITH_COMPANY;
    if (cat.kitten && !this.parentsHere().length) w.follow = 0;
    if (!this.others().length) w.play = 0;
    if (!onWindow) w.patrol *= 0.3;                    // the floor is boring
    w.nap += (1 - this.energy) * 6;
    if (cat.angry) { w.scratch *= 4; w.mischief *= 3; w.nap *= 0.2; }
    const m = this.mischief;
    if (!m.on || !m.autoPlay || this.mischiefIn > 0) w.mischief = 0;
    const desk = this.household && this.household.icons;
    if (m.on && m.autoPlay && this.iconsIn <= 0 && desk && desk.reachable().length) w.icons = ICON_PLAY * (cat.angry ? 2 : 1);
    if (this.needs.asking && !this.needs.bowls.some((b) => b.amount > 0)) w.beg = cat.angry ? 5 : 2.5;
    const bin = this.household && this.household.bin;
    const noFood = !this.needs.bowls.some((b) => b.kind === 'food' && b.amount > 0);
    if (bin && !bin.raider && noFood && this.needs.hunger < ASK_BELOW && bin.reachableIcon()) {
      w.raid = bin.info.count > 0 ? (cat.angry ? RAID_ANGRY : RAID_HUNGRY) : RAID_EMPTY_BIN;
    }
    if (!this.world.allSurfaces().length) w.explore = 0;
    if (this.lastGoal) w[this.lastGoal] *= 0.3;         // rarely the same thing twice
    return w;
  }

  pickGoal() {
    const w = this.goalWeights();
    const total = Object.values(w).reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (const [k, v] of Object.entries(w)) if ((r -= v) <= 0) return k;
    return 'patrol';
  }

  async run(name) {
    this.setGoal(name);
    let ok = true;
    try {
      await this[name]();
    } catch (e) {
      ok = false; // interrupted: fine, pick something else soon
    }
    this.lastGoal = name;
    this.setGoal(null);
    this.rest = rand(...(ok ? GOAL_REST : GOAL_RETRY));
    if (this.cat.state === 'idle') this.cat.nextActionIn = this.rest;
  }

  // ---------- goals ----------
  async explore() {
    const target = this.pickWindowTarget();
    if (!target) return this.patrol();
    await this.goTo(target.ground, target.x);
    // Arrived: have a look around, maybe sit down for a bit.
    this.faceAway();
    await this.cat.sitFor(rand(2, 5));
  }

  async patrol() {
    const cat = this.cat, g = cat.ground;
    const ends = [g.x0 + 20, g.x1 - 20];
    if (Math.random() < 0.5) ends.reverse();
    for (const x of ends) {
      await this.stroll(x);
      // Peek over the edge.
      cat.facing = x < (g.x0 + g.x1) / 2 ? -1 : 1;
      await cat.idleFor(rand(0.8, 1.8));
    }
  }

  async nap() {
    const cat = this.cat;
    // Somewhere up high and cozy: a window ledge (not maximized) beats the floor.
    if (cat.ground.id == null || Math.random() < 0.5) {
      const target = this.pickWindowTarget(true);
      if (target) await this.goTo(target.ground, target.x);
    }
    await cat.sitFor(rand(1, 2.5));
    await cat.napFor(rand(25, 70));
    this.energy = 1;
  }

  async scratch() {
    const cat = this.cat, g = cat.ground;
    await this.stroll(clamp(cat.x + rand(-160, 160), g.x0 + 30, g.x1 - 30));
    await cat.scratchFor();
  }

  async watch() {
    const cat = this.cat;
    const sec = rand(4, 8);
    const end = performance.now() + sec * 1000;
    while (performance.now() < end) {
      if (cat.cursor) cat.facing = cat.cursor.x >= cat.x ? 1 : -1;
      await cat.sitFor(0.5);
    }
  }

  async mischief() {
    const cat = this.cat;
    this.mischiefIn = rand(...(cat.angry ? ANGRY_MISCHIEF_COOLDOWN : MISCHIEF_COOLDOWN));
    // Needs a window to play on: the one it is on, or one it goes to.
    if (cat.ground.id == null) {
      const target = this.pickWindowTarget();
      if (!target) return;
      await this.goTo(target.ground, target.x);
    }
    await this.mischief.play(Math.random() < 0.3 ? 'window' : 'tab', false);
  }

  async climbEdge() {
    const cat = this.cat;
    // Walk over to the nearest screen edge first (climbNow itself just hops there).
    const d = this.map.displayAt(cat.x, cat.y - 4);
    const y = cat.y - 20;
    const edges = [];
    if (this.map.wallAt(-1, cat.x, y) != null) edges.push(d.x + 60);
    if (this.map.wallAt(1, cat.x, y) != null) edges.push(d.x + d.width - 60);
    if (edges.length) {
      edges.sort((a, b) => Math.abs(a - cat.x) - Math.abs(b - cat.x));
      await this.stroll(clamp(edges[0], cat.ground.x0 + 16, cat.ground.x1 - 16));
    }
    cat.climbNow();
    await this.untilFree(25);
  }

  async beg() {
    const cat = this.cat;
    // Go to where you are (below the cursor), sit in front of you and meow.
    if (cat.cursor) {
      const floorish = cat.ground;
      const x = clamp(cat.cursor.x + (cat.x < cat.cursor.x ? -90 : 90), floorish.x0 + 20, floorish.x1 - 20);
      await this.stroll(x);
      cat.facing = cat.cursor.x >= cat.x ? 1 : -1;
    }
    for (let i = 0; i < 2; i++) {
      cat.meow();
      await this.untilFree(3);
      await cat.sitFor(rand(1.5, 3));
    }
  }

  // Climb up to the Recycle Bin icon, paw a file out, drop down with it and munch it.
  // Eating it for real (a setting in main) deletes that file from the bin for good.
  async raid() {
    const cat = this.cat;
    const bin = this.household && this.household.bin;
    if (!bin || bin.raider) return;
    await bin.refresh();
    const icon = bin.reachableIcon();
    if (!icon) { cat.moodFace = { kind: 'curious', t: 0 }; return; } // can't see it: covered or hidden
    bin.raider = cat;
    // Busy getting food: no meowing for a bowl on the way (a meow would stop the climb).
    this.needs.busy = true;
    try {
      const { aim } = await this.climbBeside(icon, RAID_AIM);
      // Paw around in there; main picks the item meanwhile (and deletes it, if real).
      const eating = this.household.api.binEat();
      await cat.reachInto(aim.x, aim.y, RAID_REACH_TIME);
      const res = await eating;
      cat.stopReaching();
      if (res && res.ok) {
        const snack = bin.pull(cat, aim, res.name);
        bin.say(cat, `${res.real ? 'nom' : 'nom (pretend)'}: ${BinSnacks.shortName(res.name)}`);
        await wait(450); // into its paw
        cat.letGoOfWall();
        await this.landed();
        bin.putDown(snack);
        const fill = bin.fillFor(res.size);
        await cat.goEat(snack, (dt) => bin.chew(snack, dt, this.needs, fill));
      } else {
        // Nothing in there (or it couldn't take it): let go, land, sulk.
        cat.letGoOfWall();
        await this.landed();
        bin.say(cat, 'the bin is empty…', true);
        cat.moodFace = { kind: 'sad', t: 0 };
        await cat.sitFor(rand(1.5, 2.5));
      }
    } finally {
      this.needs.busy = false;
      if (bin.raider === cat) bin.raider = null;
      cat.stopReaching();
      for (const s of bin.snacks.filter((o) => o.cat === cat)) bin.remove(s);
      bin.refresh();
    }
  }

  // Where to hang beside a desktop icon (rect, overlay coords) to paw at it: aim = the spot
  // in the icon the paw goes for (aimFrac of its box), side = which side of it the cat is.
  spotBeside(rect, aimFrac = RAID_AIM) {
    const k = this.cat.scale;
    const aim = { x: rect.x + rect.width * aimFrac.x, y: rect.y + rect.height * aimFrac.y };
    const d = this.map.displayAt(aim.x, aim.y);
    // Right of it, unless it's at the right edge of its monitor.
    const side = aim.x + (RAID_HANG.x + 40) * k > d.workX + d.workWidth ? -1 : 1;
    return { aim, d, side, hang: { x: aim.x + side * RAID_HANG.x * k, y: aim.y + RAID_HANG.y * k } };
  }

  // Go up the screen to hang beside a desktop icon. Slipped off on the way? Dust off and
  // try again (a few times).
  async climbBeside(rect, aimFrac) {
    const cat = this.cat;
    const spot = this.spotBeside(rect, aimFrac);
    if (this.map.displayAt(cat.x, cat.y - 4) !== spot.d) await this.toDisplay(spot.d, spot.hang.x);
    for (let tries = 1; ; tries++) {
      await this.stroll(clamp(spot.hang.x, cat.ground.x0 + 16, cat.ground.x1 - 16));
      try {
        await cat.climbTo(spot.hang.x, spot.hang.y);
        await this.hang(rand(0.3, 0.6));
        return spot;
      } catch (e) {
        if (cat.state !== 'fall' || tries >= RAID_CLIMB_TRIES) throw e;
        await this.landed();
        await cat.idleFor(rand(0.8, 1.6));
      }
    }
  }

  // ---------- desktop icons (deskIcons.js; the moves happen in main) ----------
  // Climb to an icon and bat it aside, carry it off, or swap it with another one.
  async icons() {
    const cat = this.cat;
    const desk = this.household && this.household.icons;
    this.iconsIn = rand(...(cat.angry ? ICON_COOLDOWN_ANGRY : ICON_COOLDOWN));
    if (!desk) return;
    await desk.refresh();
    const list = desk.reachable();
    if (!list.length) { cat.moodFace = { kind: 'curious', t: 0 }; return; }
    // Rather one nearby (same monitor, not far away).
    list.sort((a, b) => Math.hypot(a.x - cat.x, a.y - cat.y) - Math.hypot(b.x - cat.x, b.y - cat.y));
    const icon = pickOne(list.slice(0, 3));
    let kind = desk.canMove ? weighted(ICON_GAMES) : 'bat'; // "pretend": only pawing
    const partner = list.find((o) => o !== icon && this.map.displayAt(o.x, o.y) === this.map.displayAt(icon.x, icon.y));
    if (kind === 'swap' && !partner) kind = 'carry';
    desk.playing.add(icon.name);
    if (kind === 'swap') desk.playing.add(partner.name);
    try {
      const spot = await this.climbBeside(icon, ICON_AIM);
      if (kind === 'bat') await this.batIcon(icon, spot);
      else if (kind === 'carry') await this.carryIcon(icon, spot);
      else await this.swapIcons(icon, partner, spot);
    } finally {
      // Interrupted while carrying one (slipped, picked up, paused)? Put it down there.
      const dropped = await desk.stopCarry();
      if (dropped) await desk.moveTo(dropped.name, dropped.x, dropped.y, true);
      cat.stopReaching();
      desk.playing.delete(icon.name);
      if (partner) desk.playing.delete(partner.name);
      desk.refresh();
    }
  }

  // A few swats, each knocking it a bit further; the cat climbs after it between swats.
  async batIcon(icon, spot) {
    const cat = this.cat, desk = this.household.icons;
    let rect = icon;
    const swats = Math.round(rand(...ICON_SWATS));
    for (let i = 0; i < swats; i++) {
      const aim = { x: rect.x + rect.width * ICON_AIM.x, y: rect.y + rect.height * ICON_AIM.y };
      await cat.reachInto(aim.x, aim.y, ICON_SWAT_TIME);
      cat.spawnAt('tap', aim.x, aim.y);
      if (!desk.canMove) continue;
      rect = await desk.slide(rect, this.batTarget(rect, spot.d));
      if (i < swats - 1) {
        const next = this.spotBeside(rect, ICON_AIM);
        await cat.climbOnWallTo(next.hang.x, next.hang.y);
      }
    }
    cat.stopReaching();
    await wait(300);
    cat.letGoOfWall();
    await this.landed();
    cat.smugTime = 1.5;
  }

  // Away from the cat if there's room that way, else up or down its column. Always stays
  // on its own monitor.
  batTarget(rect, d) {
    const cat = this.cat;
    const dist = rand(...ICON_BAT_DIST);
    const dir = rect.x + rect.width / 2 < cat.x ? -1 : 1;
    const room = dir < 0 ? rect.x - d.workX : d.workX + d.workWidth - (rect.x + rect.width);
    let to;
    if (room >= dist * 0.7) to = { x: rect.x + dir * dist, y: rect.y + rand(-30, 30) };
    else {
      const down = d.workY + d.workHeight - (rect.y + rect.height) > rect.y - d.workY;
      to = { x: rect.x + rand(-20, 20), y: rect.y + (down ? 1 : -1) * dist };
    }
    return this.onDisplay(rect, to, d);
  }

  // Top-left `to` pulled inside monitor d's work area for an icon the size of rect.
  onDisplay(rect, to, d) {
    return {
      x: clamp(to.x, d.workX, d.workX + d.workWidth - rect.width),
      y: clamp(to.y, d.workY, d.workY + d.workHeight - rect.height),
    };
  }

  // Grab it, let go of the screen and drop down with it, put it down where it landed.
  async carryIcon(icon, spot) {
    const cat = this.cat, desk = this.household.icons, k = cat.scale;
    const aim = spot.aim;
    await cat.reachInto(aim.x, aim.y, ICON_GRAB_TIME);
    cat.stopReaching();
    desk.startCarry(icon, cat, spot.side); // in the outer paw, away from the other icons
    await wait(250);
    cat.letGoOfWall();
    await this.landed();
    await wait(150);
    const rect = (await desk.stopCarry()) || icon;
    const to = this.onDisplay(rect, { x: cat.x + cat.facing * 40 * k - rect.width / 2, y: cat.ground.y - rect.height - 8 }, spot.d);
    await desk.moveTo(icon.name, to.x, to.y, true);
    cat.smugTime = 2;
    cat.spawnParticle('heart');
    await cat.sitFor(rand(1.5, 3));
  }

  // Reorder: carry one icon over to another, knock that one into the first one's old
  // spot and put the first one down in its place.
  async swapIcons(a, b, spot) {
    const cat = this.cat, desk = this.household.icons;
    const homeA = { x: a.x, y: a.y };
    await cat.reachInto(spot.aim.x, spot.aim.y, ICON_GRAB_TIME);
    cat.stopReaching();
    const there = this.spotBeside(b, ICON_AIM);
    desk.startCarry(a, cat, there.side);   // outer paw; the inner one swats b
    await cat.climbOnWallTo(there.hang.x, there.hang.y);
    await desk.stopCarry();          // holds it still while the other paw swats
    await cat.reachInto(there.aim.x, there.aim.y, ICON_SWAT_TIME);
    cat.spawnAt('tap', there.aim.x, there.aim.y);
    await desk.slide(b, homeA);      // b into a's old spot (free now)...
    await desk.moveTo(a.name, b.x, b.y, true); // ...and a where b was
    cat.stopReaching();
    await wait(300);
    cat.letGoOfWall();
    await this.landed();
    cat.smugTime = 2;
  }

  // Wait for a drop (off the wall) to end on something solid.
  landed() {
    const cat = this.cat;
    return new Promise((resolve) => {
      const end = performance.now() + LAND_WAIT * 1000;
      const check = () => {
        if (!['fall', 'hop', 'wallClimb'].includes(cat.state) || performance.now() > end) resolve();
        else setTimeout(check, 100);
      };
      setTimeout(check, 100);
    });
  }

  // ---------- company ----------
  others() { return this.household ? this.household.cats.filter((c) => c !== this.cat) : []; }
  parentsHere() {
    const p = this.cat.parents || [];
    return this.others().filter((c) => p.includes(c.id));
  }

  // A cat that is free to play right now: resting between goals and calm.
  canPlay(other) {
    const m = this.household.memberOf(other);
    if (!m || m.brain.goal || m.brain.heldBy || m.needs.busy || m.mischief.busy || other.chase) return false;
    return ['idle', 'sit', 'walk', 'sleep'].includes(other.state);
  }

  // Kitten: trot after a parent and sit near it.
  async follow() {
    const cat = this.cat;
    const parent = this.parentsHere()[Math.floor(Math.random() * this.parentsHere().length)];
    if (!parent) return;
    const side = cat.x < parent.x ? -1 : 1;
    await this.goTo(parent.ground, parent.x + side * rand(35, 70));
    cat.facing = parent.x >= cat.x ? 1 : -1;
    await cat.sitFor(rand(3, 7));
  }

  // Go to another cat and play: tag, a wrestling cloud, or grooming.
  async play() {
    const cat = this.cat;
    const others = this.others();
    if (!others.length) return;
    // Kittens prefer their parents, parents their kittens, else anyone.
    const pick = others[Math.floor(Math.random() * others.length)];
    await this.goTo(pick.ground, pick.x + (cat.x < pick.x ? -70 : 70));
    // Wait a little for it to be free, then recruit it.
    const end = performance.now() + PARTNER_WAIT * 1000;
    while (!this.canPlay(pick)) {
      if (performance.now() > end) return;
      await cat.sitFor(0.6);
    }
    const partner = this.household.memberOf(pick).brain;
    partner.heldBy = this;
    if (partner.onGoal) partner.onGoal(partner.label);
    try {
      if (pick.state === 'sleep') await pick.idleFor(0.4);
      const game = cat.kitten || pick.kitten ? pickOne(['tag', 'wrestle', 'tag']) : pickOne(['tag', 'wrestle', 'groom']);
      await this[game](cat, pick);
      this.household.addBond(cat, pick, game === 'groom' ? 1.5 : 1);
      if (game === 'groom') this.household.maybeKitten(cat, pick);
    } finally {
      partner.heldBy = null;
      partner.rest = rand(...GOAL_REST);
      if (partner.onGoal) partner.onGoal(partner.label);
    }
  }

  // Tag: one runs off along the ledge, the other races after it; then they swap.
  async tag(a, b) {
    let runner = b, chaser = a;
    const rounds = Math.floor(rand(...TAG_ROUNDS));
    for (let i = 0; i < rounds; i++) {
      const g = runner.ground;
      let dir = Math.random() < 0.5 ? -1 : 1;
      const room = dir > 0 ? g.x1 - 20 - runner.x : runner.x - (g.x0 + 20);
      if (room < 140) dir = -dir;
      const target = clamp(runner.x + dir * rand(200, 380), g.x0 + 20, g.x1 - 20);
      const run = runner.walkTo(target, 215);
      await wait(350);
      const follow = chaser.ground.id === runner.ground.id
        ? chaser.walkTo(target - dir * 55, 230)
        : chaser.hopTo(runner.ground, target - dir * 55);
      await Promise.all([run, follow]);
      runner.facing = -dir;
      chaser.facing = dir;
      await Promise.all([runner.idleFor(0.5), chaser.idleFor(0.5)]);
      [runner, chaser] = [chaser, runner];
    }
    await Promise.all([a.sitFor(rand(1.5, 3)), b.sitFor(rand(1.5, 3))]);
  }

  // Wrestle: pounce, then a rolling dust cloud of paws and tails; both pop out dizzy.
  async wrestle(a, b) {
    const side = a.x < b.x ? 1 : -1;
    await a.walkTo(b.x - side * 24, 200);
    await this.household.fightCloud(a, b);
    a.facing = a.x < b.x ? 1 : -1; b.facing = -a.facing; // face each other after popping out
    (Math.random() < 0.5 ? a : b).dizzyTime = DIZZY_TIME;
    await Promise.all([a.sitFor(rand(1.5, 3)), b.sitFor(rand(1.5, 3))]);
  }

  // Groom: sit close, face each other, hearts.
  async groom(a, b) {
    const side = a.x < b.x ? 1 : -1;
    await a.walkTo(b.x - side * GROOM_GAP * (a.scale + b.scale) / 2, 90);
    a.facing = side; b.facing = -side;
    const n = Math.floor(rand(...GROOM_HEARTS));
    for (let i = 0; i < n; i++) {
      await Promise.all([a.sitFor(1.1), b.sitFor(1.1)]);
      (i % 2 ? a : b).spawnParticle('heart');
    }
    a.smugTime = b.smugTime = 1.5;
  }

  // ---------- getting around ----------
  // Walk, hop, climb — whatever it takes to stand on `T` at x = tx.
  async goTo(T, tx) {
    const cat = this.cat;
    for (let leg = 0; leg < 8; leg++) {
      const g = cat.ground;
      const landX = clamp(tx, T.x0 + 24, T.x1 - 24);
      if (this.samePerch(g, T)) { await this.stroll(landX); return; }
      const dT = this.map.displayAt(landX, T.y + 4);
      const dC = this.map.displayAt(cat.x, cat.y - 4);
      if (dT !== dC) { await this.toDisplay(dT, landX); continue; }

      // Closest spot on its own perch to the target, and how far the jump would be.
      const fromX = clamp(landX, g.x0 + 16, g.x1 - 16);
      const up = g.y - T.y;
      const across = Math.abs(landX - fromX);
      if (up <= HOP_UP_MAX && across <= HOP_SIDE_MAX) {
        await this.stroll(fromX);
        await this.maybeDetour();
        await cat.hopTo(T, clamp(landX, fromX - HOP_SIDE_MAX, fromX + HOP_SIDE_MAX));
        continue;
      }
      if (up <= HOP_UP_MAX) {
        // Level or below but far away: get down to the floor first.
        await cat.hopTo(cat.floorGround(cat.x), cat.x + Math.sign(landX - cat.x) * 60);
        continue;
      }
      // Too high to jump: climb up beside it, then leap across.
      await this.climbAndLeap(T, landX, dC);
      return;
    }
  }

  async climbAndLeap(T, landX, d) {
    const cat = this.cat;
    const w = this.world.get(T.id);
    const maximized = w && w.maximized;
    const sides = [];
    const left = T.x0 - CLIMB_BESIDE_GAP, right = T.x1 + CLIMB_BESIDE_GAP;
    if (!maximized && left > d.workX + 40) sides.push({ x: left, land: T.x0 + 36 });
    if (!maximized && right < d.workX + d.workWidth - 40) sides.push({ x: right, land: T.x1 - 36 });
    sides.sort((a, b) => Math.abs(a.x - cat.x) - Math.abs(b.x - cat.x));
    const g = cat.ground;
    if (sides.length) {
      // Walk along its perch to below the spot first, so the climb goes mostly up...
      const s = sides[0];
      await this.stroll(clamp(s.x, g.x0 + 16, g.x1 - 16));
      await this.maybeDetour();
      // ...up the screen beside the window until its feet are level with the ledge...
      await cat.climbTo(s.x, T.y + 6);
      await this.hang(rand(0.3, 1));
      // ...and leap over onto it.
      await cat.hopTo(T, s.land);
    } else {
      // No room beside it: climb its face until just under the top, then hop up.
      const x = clamp(cat.x, T.x0 + 40, T.x1 - 40);
      await this.stroll(clamp(x, g.x0 + 16, g.x1 - 16));
      await cat.climbTo(x, T.y + 80);
      await cat.hopTo(T, x);
    }
    await this.stroll(landX);
  }

  // Walk along the floor to another monitor (hop down first if up on a window).
  async toDisplay(d, x) {
    const cat = this.cat;
    if (cat.ground.id != null) await cat.hopTo(cat.floorGround(cat.x), cat.x);
    for (let i = 0; i < 4 && this.map.displayAt(cat.x, cat.y - 4) !== d; i++) {
      const g = cat.ground;
      const dir = x > cat.x ? 1 : -1;
      await this.stroll(dir > 0 ? g.x1 - 18 : g.x0 + 18);
      // Across the gap onto the next monitor's floor.
      const nx = dir > 0 ? g.x1 + 40 : g.x0 - 40;
      await cat.hopTo(cat.floorGround(nx), nx);
    }
  }

  // Walk to x on this perch, sometimes stopping halfway to look around.
  async stroll(x) {
    const cat = this.cat;
    if (Math.abs(x - cat.x) > 260 && Math.random() < DETOUR_CHANCE) {
      await cat.walkTo((cat.x + x) / 2);
      await this.maybeDetour(true);
    }
    await cat.walkTo(x);
  }

  // Little things on the way: look around, sit a moment, scratch, meow.
  async maybeDetour(force = false) {
    if (!force && Math.random() > DETOUR_CHANCE) return;
    const cat = this.cat;
    const r = Math.random();
    if (r < 0.45) { cat.facing = -cat.facing; await cat.idleFor(rand(0.6, 1.5)); cat.facing = -cat.facing; }
    else if (r < 0.8) await cat.sitFor(rand(1, 2.5));
    else if (r < 0.92) await cat.scratchFor();
    else { cat.meow(); await this.untilFree(3); }
  }

  // ---------- helpers ----------
  // A window ledge to go to: not the one it is on, rather not a maximized one.
  pickWindowTarget(cozy = false) {
    const cat = this.cat;
    const options = this.world.allSurfaces().filter((o) => !this.samePerch(o.ground, cat.ground));
    if (!options.length) return null;
    const weights = options.map((o) => {
      let wt = o.w.maximized ? 0.35 : 2;
      if (o.w.id === this.world.foreground) wt *= cozy ? 0.3 : 1.2; // naps away from your work
      // Prefer the same monitor a bit (fewer long treks).
      if (this.map.displayAt(o.ground.x0, o.ground.y + 2) === this.map.displayAt(cat.x, cat.y - 2)) wt *= 1.6;
      return wt;
    });
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    let pick = options[0];
    for (let i = 0; i < options.length; i++) if ((r -= weights[i]) <= 0) { pick = options[i]; break; }
    const g = pick.ground;
    return { ground: g, x: rand(g.x0 + 30, g.x1 - 30) };
  }

  samePerch(a, b) { return a && b && a.id === b.id && Math.abs(a.y - b.y) < 3 && a.x0 < b.x1 && b.x0 < a.x1; }

  faceAway() { this.cat.facing = Math.random() < 0.5 ? -1 : 1; }

  // Hang on the wall a moment (throws if it slipped off meanwhile).
  async hang(sec) {
    await wait(sec * 1000);
    if (this.cat.state !== 'wallClimb') throw new Error('fell off');
  }

  // Wait until the cat is free again (after a trick that runs on its own).
  untilFree(maxSec) {
    const cat = this.cat;
    return new Promise((resolve) => {
      const end = performance.now() + maxSec * 1000;
      const check = () => {
        if ((cat.isFree() && cat.state !== 'trek') || performance.now() > end) resolve();
        else setTimeout(check, 150);
      };
      setTimeout(check, 200);
    });
  }
}
