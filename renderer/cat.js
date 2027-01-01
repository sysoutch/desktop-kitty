// cat.js — the kitty's behaviour: state machine, movement, climbing and tab play.
// Procedurally drawn on canvas, no external art; the drawing lives in catArt.js.

// Movement
const WALK_SPEED = 70;
const TROT_SPEED = 125;          // walking over to a tab
const EDGE_MARGIN = 18;          // how close to a perch end the cat walks
const PERCH_INSET = 24;          // where it lands on a new perch, measured from the ends
const WANDER_CHANCE = 0.14;      // per idle decision: hop over to another window

// Climbing
const CLIMB_SPEED_UP = 55;
const CLIMB_SPEED_DOWN = 80;
const CLIMB_ENTER_TIME = 0.3;    // swinging from the perch onto the wall
const CLIMB_HANG = 50;           // window sides: hind paws this far below the ledge at the top
const CLIMB_SCREEN_TOP = 70;     // screen edges: stay this far below the monitor's top
const CLIMB_MIN_DROP = 90;       // window sides shorter than this are not worth climbing
const WALL_INSET = 2;            // screen edges: paws this far inside the edge
const CLIMB_PAUSE_CHANCE = 0.35; // per second, chance to stop and look around

// Climbing on the screen surface itself (seen from behind)
const WALL_CLIMB_SPEED = 48;
const WALL_CLIMB_TIME = [7, 13];  // seconds before it lets go and drops
const WALL_CLIMB_LEAP = 130;      // leaps this high onto the screen to start
const WALL_CLIMB_MARGIN = 60;     // keeps this far inside the monitor's work area
const WALL_CLIMB_CHANCE = 0.07;   // per idle decision
const WALL_CLIMB_HOP_LEG = [70, 220]; // distance to the next spot it climbs to
const GOAL_CLIMB_SPEED = 95;      // climbing somewhere on purpose is quicker
const GOAL_HOLD = [3, 6];         // s it hangs on at a reached spot if nothing follows
const TREK_SPEED = 95;

// Losing its grip on the screen: slides down slowly, claws dragging
const WALL_SLIP_RATE = 0.08;        // chance per second while climbing the screen
const WALL_SLIP_TIME = [0.9, 2.2];  // seconds of sliding
const WALL_SLIP_SPEED = 28;         // px/s at the start...
const WALL_SLIP_ACCEL = 45;         // ...speeding up by this much per second
const WALL_SLIP_LETGO = 0.3;        // chance it gives up and drops at the end
// Paws (local units) that drag a scratch track: front pair, then hind pair.
const SLIP_PAWS = [[-22, -60], [22, -60], [-18, -1], [18, -1]];

// Sharpening its claws on the screen (stands up facing it, leaves scratch marks)
const SCRATCH_CHANCE = 0.06;      // per idle decision
const SCRATCH_TIME = [2.2, 3.8];  // seconds
const SCRATCH_STROKE = 0.3;       // seconds per paw stroke
const SCRATCH_REACH = 10;         // paw travel up/down per stroke (local units)
const WALL_SWIPE_MARK = [0.45, 1.0]; // s between marks while swiping at the cursor on the screen

// Falling
const GRAVITY = 1500;
const TUMBLE_AFTER = 0.22;       // falls shorter than this stay a plain drop
const TUMBLE_SPIN = 9;           // rad/s while tumbling
const RIGHTING_DIST = 90;        // twists upright over the last this many px
const DUST_FALL = 110;           // dust puff on landing after a drop this long
const DIZZY_FALL = 480;          // dizzy stars after a drop this long
const DIZZY_TIME = 1.8;

// Chasing the cursor
const CHASE_RUN_SPEED = 290;
// The cat never sits on the cursor (it would cover it and catch the clicks): it stalks
// to a spot this far to the side, pounces short of it and backs off again.
const CHASE_KEEP_AWAY = 110;     // px between the cat's middle and the cursor (x)
const CHASE_POUNCE_SHORT = 80;   // a pounce lands this far short of the cursor
const CHASE_HEAD_CLEAR = 45;     // leaps and climbs keep the head this far below it
const CHASE_POUNCE_DIST = CHASE_KEEP_AWAY + 35; // pounce when the cursor is this close (x)
const CHASE_REACH_UP = 230;      // cursor this far above the perch is still "here"
const CHASE_HOP_COOLDOWN = 0.7;
const CHASE_WIGGLE = 0.45;       // butt wiggle before a pounce
// Reaching up at the cursor with one or both paws when it hovers just above.
const CHASE_REACH_X = CHASE_KEEP_AWAY + 30; // cursor within this far sideways...
const CHASE_REACH_ABOVE = [12, 150]; // ...and this far above the feet
const CHASE_REACH_RATE = 2.2;    // per second in that zone: chance to stop and reach
const CHASE_REACH_TIME = [0.8, 1.8];
const CHASE_REACH_REST = [0.9, 2.4]; // pause before it reaches again
// Out of jumping range (no ledge under it): climb the screen surface after it.
const CHASE_CLIMB_ABOVE = 240;   // cursor this far above the perch
const CHASE_CLIMB_START_X = CHASE_POUNCE_DIST + 20; // ...and roughly overhead (must cover the
                                 // pounce range, or it stands there leaping up forever)
const CHASE_CLIMB_SPEED = 125;
const CHASE_CLIMB_TOP = 75;      // feet stay this far below the monitor's work-area top
const CHASE_CLIMB_HEAD = 70 + CHASE_HEAD_CLEAR; // climbs until the cursor is this far above its feet
const CHASE_CLIMB_SIDE = 45;     // ...and this far to the side of it
const CHASE_CLIMB_DROP = 70;     // cursor this far below its feet: let go and drop after it
const CHASE_PAW_RANGE = 130;     // on the wall: swipes at the cursor when it is this close

// Reacting to the cursor coming at it (only while it moves toward the cat)
const GREET_RANGE = 140;          // px (times scale) around the head
const GREET_APPROACH = 140;       // px/s the cursor must close in at
const GREET_COOLDOWN = [5, 11];   // s between reactions
const GREET_SHOW = 1.6;           // s a mood face / bubble stays
// How likely each reaction is; greetWeights() shifts these by mood.
const GREET_WEIGHTS = { none: 0.35, happy: 0.25, curious: 0.2, annoyed: 0.12, sad: 0.08 };

// Tab play (paw timings in seconds)
const BAT_TIME = 0.36;
const HARD_BAT_TIME = 0.55;
const BAT_HIT_AT = 0.58;         // fraction of a bat when the paw lands
const ARRIVE_EPS = 2;
const TAB_HOP_DIST = 240;        // farther than this: hop over instead of trotting

// States in which the cat is free to start something new.
// 'trek' = walking somewhere on purpose (a goal step); other things may still take over.
const FREE_STATES = ['idle', 'walk', 'sit', 'trek'];
const MEAL_STATES = ['toBowl', 'eat'];
const ANGRY_SCRATCH_BOOST = 4;   // an angry (hungry/thirsty) cat scratches this much more
const TAB_STATES = ['tabWalk', 'tabIdle', 'tabBat', 'tabHold'];

class Cat {
  // opts (all optional): { id, coat, kitten, born, name } — see household.js.
  constructor(map, world, opts = {}) {
    this.map = map || new ScreenMap();
    this.world = world || new PerchWorld(this.map);
    this.id = opts.id || 'cat-' + Math.random().toString(36).slice(2, 8);
    this.pal = opts.coat || COATS[0];   // fur colours used by catArt.js
    this.kitten = !!opts.kitten;        // small, grows up over time (household.js)
    this.born = opts.born || Date.now();
    this.parents = opts.parents || null;
    this.x = 300;
    this.y = 300;      // ground line (feet)
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;   // 1 = right, -1 = left
    this.state = 'idle';
    this.stateTime = 0;
    this.scale = 1.0;

    this.ground = { y: 400, x0: 0, x1: 800, bottom: 400, id: null, rect: null };

    this.t = 0;
    this.blinkTimer = rand(1.5, 4);
    this.blinking = 0;
    this.tailPhase = rand(0, TAU);
    this.breathePhase = rand(0, TAU);
    this.walkPhase = 0;

    this.nextActionIn = rand(1.5, 4);
    this.zzzTimer = 0;

    this.hop = null;
    this.particles = [];

    this.dragging = false;
    this.dragTargetX = 0;
    this.dragTargetY = 0;
    this.stateBeforeDrag = 'idle';

    this.reactTime = 0;
    this.stateBeforeReact = 'idle';

    this.squash = 0;
    this.smugTime = 0;

    this.mouseX = -10000;
    this.mouseY = -10000;
    this.greetCooldown = rand(...GREET_COOLDOWN) * 0.3;
    this.moodFace = null;     // { kind: 'curious' | 'sad', t } from tryGreet
    this.prevCursorD = null;
    this.yellTime = 0;

    this.climb = null;
    this.climbPhase = 0;
    this.wall = null;  // screen-surface climb, see startWallClimb()

    this.fall = null;  // tumble state while falling
    this.dizzyTime = 0;
    this.chase = null; // cursor chase, see startChase()
    this.act = null;   // running goal step (see runAct); brain.js strings steps into goals
    this.brain = null; // set by app.js: goals instead of dice rolls when idle
    this.cursor = null; // last known cursor { x, y } (set by chase.js)

    this.tab = null;   // active tab play, see tabGo()
    this.paw = null;   // world position of the reaching paw during tab play
  }

  get W() { return this.map.W; }
  get H() { return this.map.H; }

  isFree() { return !this.hidden && FREE_STATES.includes(this.state); }
  inTabPlay() { return TAB_STATES.includes(this.state); }

  // ---------- ground / window handling ----------
  floorGround(x) {
    const r = this.map.floorRange(x);
    const y = this.map.floorAt(x);
    return { y, x0: r.x0, x1: r.x1, bottom: y, id: null, rect: null };
  }

  // Start on the floor in the middle of the primary monitor (or the canvas).
  setDefaultGround() {
    if (this.ground.id != null || !this.isFree() && this.state !== 'sleep') return;
    const d = this.map.displays.find((m) => m.primary) || this.map.displayAt(this.W * 0.5);
    this.x = d.workX + d.workWidth * 0.5;
    this.ground = this.floorGround(this.x);
    this.y = this.ground.y;
  }

  // Monitors changed: keep a floor perch on the monitor the cat stands on.
  onDisplaysChanged() {
    if (this.ground.id != null) return;
    const g = this.floorGround(this.x);
    this.ground = g;
    if (this.isFree() || this.state === 'sleep' || this.state === 'yell') {
      this.y = g.y;
      this.x = clamp(this.x, g.x0 + 16, g.x1 - 16);
    }
  }

  // The window stack changed (something moved, opened, closed or got focus). The cat
  // stays on its own window: it rides along when that window moves, and only drops to
  // the next ledge below when its spot gets covered or the window disappears.
  onWorldChanged() {
    if (this.state === 'drag' || this.state === 'fall' || this.state === 'wallClimb') return;
    const g = this.ground;
    if (g.id == null) { this.onDisplaysChanged(); return; }
    // While hopping, the cat is headed for its landing spot; check that one.
    const atX = this.state === 'hop' && this.hop ? this.hop.x1 : this.x;
    const surf = this.world.surfaceFor(g.id, atX);
    if (!surf) { this.dropFromPerch(); return; }
    this.applyGround(surf);
  }

  // Lost the ledge: fall onto whatever is below.
  dropFromPerch() {
    this.abortTab('perch lost');
    this.climb = null;
    this.hop = null;
    this.vx = 0;
    this.vy = 0;
    this.setState('fall');
  }

  // Same window, new geometry (moved, resized, partly covered).
  applyGround(ground) {
    const g = this.ground;
    const oldRect = g.rect, newRect = ground.rect;
    const moved = !oldRect || !newRect || oldRect.x !== newRect.x || oldRect.y !== newRect.y ||
      oldRect.width !== newRect.width || oldRect.height !== newRect.height;
    const dx = oldRect && newRect ? newRect.x - oldRect.x : 0;
    const dy = ground.y - g.y;
    this.ground = ground;
    if (!moved && ground.x0 === g.x0 && ground.x1 === g.x1) return;

    // Tab positions are only valid for the window exactly where it was.
    if (moved && this.tab) this.abortTab('window moved');

    if (this.state === 'climb') {
      const c = this.climb;
      if (c && c.kind === 'window' && moved) {
        // Ride along with the window's side.
        c.x += dx; c.yMin += dy; c.yMax = ground.bottom; c.exitX += dx; c.exitY = ground.y;
        this.x += dx; this.y += dy;
        if (c.enter) { c.enter.x0 += dx; c.enter.y0 += dy; }
        c.startY += dy;
      }
      return;
    }
    if (this.state === 'hop' && this.hop) {
      this.hop.x1 = clamp(this.hop.x1 + dx, ground.x0 + 16, ground.x1 - 16);
      this.hop.y1 = ground.y;
      return;
    }
    // Ride along: keep the same spot on the window.
    this.x = clamp(this.x + dx, ground.x0 + 16, ground.x1 - 16);
    if (!this.inTabPlay() && this.state !== 'react') this.y = ground.y;
  }

  // Hop to another window's ledge (wandering, or "come to my window").
  hopToSurface(ground, x) {
    this.abortTab('moving');
    this.climb = null;
    this.wall = null;
    this.ground = ground;
    this.startHop(clamp(x, ground.x0 + PERCH_INSET, ground.x1 - PERCH_INSET), ground.y);
  }

  // onDone (optional) runs on landing instead of going idle.
  startHop(targetX, targetY, onDone) {
    const dist = Math.abs(targetX - this.x) + Math.abs(targetY - this.y);
    const dur = clamp(0.35 + dist / 900, 0.35, 0.9);
    this.hop = {
      x0: this.x, y0: this.y,
      x1: targetX, y1: targetY,
      t: 0, dur,
      arc: clamp(40 + Math.abs(targetY - this.y) * 0.3 + Math.abs(targetX - this.x) * 0.08, 40, 150),
      onDone: onDone || null,
    };
    if (Math.abs(targetX - this.x) > 1) this.facing = targetX >= this.x ? 1 : -1;
    this.setState('hop');
  }

  setState(s) {
    if (this.state === s) return;
    // A goal step only lives in its own states: anything else means it was interrupted.
    if (this.act && !this.act.states.includes(s)) this.failAct('interrupted');
    this.state = s;
    this.stateTime = 0;
    if (s === 'walk') this.walkPhase = 0;
    if (s === 'sleep') this.zzzTimer = 0;
    if (s === 'fall') this.fall = { t: 0, y0: this.y, spin: 0, angle: 0, righting: false };
    // A meal survives the hop to its bowl; anything else (picked up, ...) calls it off.
    if (this.meal && !MEAL_STATES.includes(s) && !(s === 'hop' && this.meal.hopping)) {
      const m = this.meal;
      this.meal = null;
      m.reject(new Error('interrupted'));
    }
    // A chase survives the hops and climbs (and the drop after a climb) that are part of it.
    if (s !== 'chase') {
      const c = this.chase;
      const keep = c && ((s === 'hop' && c.hopping) || ((s === 'wallClimb' || s === 'fall') && c.climbing));
      if (!keep) this.chase = null;
    }
  }

  goIdle(minWait = 1, maxWait = 3) {
    this.setState('idle');
    this.nextActionIn = rand(minWait, maxWait);
  }

  // ---------- interactions ----------
  hitTest(mx, my) {
    const s = this.scale;
    if (this.state === 'wallClimb' || this.state === 'scratch') {
      return Math.abs(mx - this.x) <= 26 * s && my >= this.y - 76 * s && my <= this.y + 30 * s;
    }
    if (this.state === 'climb' && this.climb) {
      // The climbing body sits beside the wall, away from it.
      const cx = this.x - this.climb.wallSide * 13 * s;
      return Math.abs(mx - cx) <= 24 * s && my >= this.y - 72 * s && my <= this.y + 26 * s;
    }
    const w = 95 * s;
    const h = 100 * s;
    return mx >= this.x - w / 2 && mx <= this.x + w / 2 && my >= this.y - h && my <= this.y + 8;
  }

  // Point under the cat where its menu opens.
  menuAnchor() {
    if (this.state === 'wallClimb') return { x: this.x, y: this.y + 30 * this.scale };
    if (this.state === 'scratch') return { x: this.x, y: this.y + 8 };
    if (this.state === 'climb') return { x: this.x - (this.climb ? this.climb.wallSide * 13 : 0) * this.scale, y: this.y + 26 * this.scale };
    return { x: this.x, y: this.y };
  }

  beginDrag(mx, my) {
    this.abortTab('picked up');
    this.climb = null;
    this.wall = null;
    this.stateBeforeDrag = this.state;
    this.setState('drag');
    this.dragging = true;
    this.dragTargetX = this.x;
    this.dragTargetY = this.y;
    this.particles.length = 0;
  }

  updateDrag(mx, my) {
    this.dragTargetX = mx;
    this.dragTargetY = my;
  }

  cancelDrag() {
    this.dragging = false;
    const prev = this.stateBeforeDrag;
    if (prev === 'climb' || prev === 'wallClimb' || prev === 'hop' || TAB_STATES.includes(prev)) {
      // What it was doing is gone (abortTab / climb reset); drop back onto the perch.
      this.vy = 0;
      this.setState('fall');
      return;
    }
    this.y = this.ground.y;
    this.setState(prev === 'sleep' ? 'idle' : prev);
    this.nextActionIn = rand(1, 3);
  }

  endDrag(mx, my) {
    this.dragging = false;
    this.vy = 0;
    this.vx = 0;
    this.setState('fall');
  }

  react() {
    if (this.state === 'drag' || this.state === 'fall' || this.state === 'hop') return;
    if (this.angry && this.isFree()) {
      // Hungry or thirsty: no cuddles, just a hiss.
      this.yellTime = 0;
      this.setState('yell');
      return;
    }
    if (this.state === 'climb' || this.state === 'wallClimb' || this.state === 'chase' || this.inTabPlay()) {
      // Busy: just show it liked that.
      for (let i = 0; i < 3; i++) this.spawnParticle('heart');
      return;
    }
    this.stateBeforeReact = this.state === 'sleep' ? 'idle' : this.state;
    this.setState('react');
    this.reactTime = 0;
    for (let i = 0; i < 5; i++) this.spawnParticle('heart');
    this.vy = -170;
  }

  // The cat yells when the mouse cursor wanders too close.
  // The cursor came at the cat: react now and then, and not always the same way.
  // Only a cursor moving toward it counts; a still one or one moving away is ignored.
  tryGreet(dt) {
    const c = this.cursor;
    // Measure once per new cursor sample (polled every CURSOR_POLL_MS), not per frame.
    if (!c || c === this.lastCursorSample) return;
    this.lastCursorSample = c;
    const s = this.scale;
    const now = this.t;
    const d = Math.hypot(c.x - this.x, c.y - (this.y - 40 * s));
    const prev = this.prevCursorD, prevT = this.prevCursorT;
    this.prevCursorD = d;
    this.prevCursorT = now;
    if (prev == null || now <= prevT || this.greetCooldown > 0 || !this.isFree()) return;
    const closing = (prev - d) / (now - prevT);
    if (d > GREET_RANGE * s || closing < GREET_APPROACH) return;
    this.greetCooldown = rand(...GREET_COOLDOWN);
    const kind = weighted(this.greetWeights());
    if (kind === 'none') return;
    if (this.state !== 'trek') this.facing = c.x >= this.x ? 1 : -1;
    if (kind === 'annoyed') {
      this.yellTime = 0;
      this.setState('yell');
      return;
    }
    this.moodFace = { kind, t: 0 };
    if (kind === 'happy') { this.smugTime = GREET_SHOW; this.spawnParticle('heart'); }
  }

  greetWeights() {
    const w = { ...GREET_WEIGHTS };
    if (this.angry) { w.annoyed = 0.6; w.happy = 0.05; }
    else if (this.needy) w.sad = 0.35;
    if (this.kitten) { w.happy *= 1.6; w.curious *= 1.6; w.annoyed *= 0.4; }
    if (this.state === 'sleep') w.none = 0.8;
    return w;
  }

  updYell(dt) {
    this.yellTime += dt;
    this.y = this.ground.y;
    this.x = clamp(this.x, this.ground.x0 + 16, this.ground.x1 - 16);
    if (this.yellTime > 0.9) {
      this.greetCooldown = Math.max(this.greetCooldown, rand(...GREET_COOLDOWN));
      this.goIdle();
    }
  }

  toggleSleep() {
    if (this.state === 'sleep') this.goIdle();
    else if (this.isFree() || this.state === 'yell') this.setState('sleep');
  }

  // Menu "Come to my window": hop onto the focused window (the cat no longer goes there
  // by itself).
  comeHere() {
    if (this.state === 'drag' || this.state === 'fall') return;
    const fg = this.world.foreground;
    const w = fg ? this.world.get(fg) : null;
    const g = w ? this.world.bestSurfaceOn(fg, this.x) : null;
    if (!g) return;
    this.hopToSurface(g, this.x);
  }

  spawnParticle(type) {
    this.particles.push({
      type,
      x: this.x + rand(-14, 14) * this.scale,
      y: this.y - rand(55, 85) * this.scale,
      vx: rand(-16, 16),
      vy: type === 'zzz' ? rand(-26, -14) : rand(-48, -26),
      life: 0,
      maxLife: type === 'zzz' ? rand(1.6, 2.4) : rand(0.8, 1.4),
      size: type === 'heart' ? rand(8, 13) : rand(11, 17),
      drift: rand(0, TAU),
    });
  }

  // Effects that stay where they happen (paw taps, the dust of a closed tab).
  spawnAt(type, x, y) {
    if (type === 'tap') {
      this.particles.push({ type, x, y, vx: 0, vy: 0, life: 0, maxLife: 0.38, size: 14, drift: 0, fixed: true });
      return;
    }
    if (type === 'dust') {
      for (let i = 0; i < 7; i++) {
        const side = i % 2 ? 1 : -1;
        this.particles.push({
          type: 'poof', x: x + side * rand(4, 14), y: y - rand(0, 4), vx: side * rand(50, 120), vy: -rand(10, 40),
          life: 0, maxLife: rand(0.35, 0.6), size: rand(3, 6), drift: 0, fixed: true,
        });
      }
      return;
    }
    if (type === 'poof') {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + rand(-0.2, 0.2);
        const sp = rand(40, 95);
        this.particles.push({
          type, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - 10,
          life: 0, maxLife: rand(0.45, 0.75), size: rand(5, 9), drift: 0, fixed: true,
        });
      }
    }
  }

  // ---------- update ----------
  update(dt) {
    this.t += dt;
    this.stateTime += dt;
    this.breathePhase += dt * 2.2;
    const lively = this.state === 'walk' || this.state === 'tabWalk' || this.state === 'tabIdle';
    this.tailPhase += dt * (lively ? 6 : 2.4);

    if (this.blinking > 0) {
      this.blinking -= dt;
    } else {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) { this.blinking = 0.12; this.blinkTimer = rand(1.6, 4.5); }
    }

    if (this.squash > 0) this.squash = Math.max(0, this.squash - dt * 4);
    if (this.smugTime > 0) this.smugTime -= dt;
    if (this.dizzyTime > 0) this.dizzyTime -= dt;

    if (this.greetCooldown > 0) this.greetCooldown -= dt;
    if (this.moodFace && (this.moodFace.t += dt) > GREET_SHOW) this.moodFace = null;
    this.tryGreet(dt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.fixed) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.92; p.vy *= 0.92;
      } else {
        p.x += p.vx * dt + Math.sin(this.t * 3 + p.drift) * 12 * dt;
        p.y += p.vy * dt;
      }
      if (p.life >= p.maxLife) this.particles.splice(i, 1);
    }

    switch (this.state) {
      case 'idle': this.updIdle(dt); break;
      case 'walk': this.updWalk(dt); break;
      case 'sit': this.updSit(dt); break;
      case 'sleep': this.updSleep(dt); break;
      case 'hop': this.updHop(dt); break;
      case 'fall': this.updFall(dt); break;
      case 'drag': this.updDrag(dt); break;
      case 'react': this.updReact(dt); break;
      case 'climb': this.updClimb(dt); break;
      case 'wallClimb': this.updWallClimb(dt); break;
      case 'scratch': this.updScratch(dt); break;
      case 'toBowl': this.updToBowl(dt); break;
      case 'trek': this.updTrek(dt); break;
      case 'eat': this.updEat(dt); break;
      case 'chase': this.updChase(dt); break;
      case 'yell': this.updYell(dt); break;
      case 'tabWalk': this.updTabWalk(dt); break;
      case 'tabIdle': this.updTabIdle(dt); break;
      case 'tabBat': this.updTabBat(dt); break;
      case 'tabHold': this.updTabHold(dt); break;
    }
    if (this.act && this.act.timeout != null && this.t - this.act.t0 >= this.act.timeout) this.finishAct();
  }

  updIdle(dt) {
    this.y = this.ground.y;
    this.x = clamp(this.x, this.ground.x0 + 16, this.ground.x1 - 16);
    if (this.brain) return; // brain.js picks the next goal
    this.nextActionIn -= dt;
    if (this.nextActionIn <= 0) {
      const r = Math.random();
      if (r < WANDER_CHANCE) {
        const next = this.world.randomNearbySurface(this.x, this.y, this.ground.id);
        if (next) { this.hopToSurface(next.ground, next.x); return; }
      }
      if (r > 1 - WALL_CLIMB_CHANCE) { this.climbScreenNow(); return; }
      const scratch = SCRATCH_CHANCE * (this.angry ? ANGRY_SCRATCH_BOOST : 1);
      if (r > 1 - WALL_CLIMB_CHANCE - scratch) { this.scratchScreenNow(); return; }
      if (r < 0.5) { this.setState('walk'); this.facing = Math.random() < 0.5 ? -1 : 1; }
      else if (r < 0.8) { this.setState('sit'); }
      else { this.nextActionIn = rand(1.5, 4); }
    }
  }

  updWalk(dt) {
    this.y = this.ground.y;
    this.x += this.facing * WALK_SPEED * dt;
    this.walkPhase += dt * 10;
    if (this.x <= this.ground.x0 + EDGE_MARGIN) {
      this.x = this.ground.x0 + EDGE_MARGIN;
      if (this.maybeStartClimb(-1)) return;
      this.facing = 1;
    }
    if (this.x >= this.ground.x1 - EDGE_MARGIN) {
      this.x = this.ground.x1 - EDGE_MARGIN;
      if (this.maybeStartClimb(1)) return;
      this.facing = -1;
    }
    if (this.stateTime > rand(2, 5)) {
      if (Math.random() < 0.5) this.setState('idle');
      this.nextActionIn = rand(1, 3);
    }
  }

  updSit(dt) {
    this.y = this.ground.y;
    this.x = clamp(this.x, this.ground.x0 + 16, this.ground.x1 - 16);
    if (!this.act && !this.brain && this.stateTime > rand(3, 7)) {
      this.setState(Math.random() < 0.5 ? 'sleep' : 'idle');
      this.nextActionIn = rand(1.5, 4);
    }
  }

  updSleep(dt) {
    this.y = this.ground.y;
    this.zzzTimer -= dt;
    if (this.zzzTimer <= 0) { this.spawnParticle('zzz'); this.zzzTimer = rand(0.8, 1.6); }
    if (!this.act && !this.brain && this.stateTime > rand(8, 16)) this.goIdle();
  }

  updHop(dt) {
    const h = this.hop;
    if (!h) { this.goIdle(); return; }
    h.t += dt;
    const p = clamp(h.t / h.dur, 0, 1);
    const e = easeInOut(p);
    this.x = lerp(h.x0, h.x1, e);
    const baseY = lerp(h.y0, h.y1, e);
    this.y = baseY - Math.sin(p * Math.PI) * h.arc;
    if (p >= 1) {
      this.x = h.x1; this.y = h.y1;
      this.hop = null;
      this.squash = 1;
      if (h.onDone) h.onDone();
      else this.goIdle();
    }
  }

  // Falls until it crosses an uncovered window ledge, or reaches the floor.
  updFall(dt) {
    const y0 = this.y;
    this.vy += GRAVITY * dt;
    this.y += this.vy * dt;
    this.x += this.vx * dt;
    this.x = clamp(this.x, 8, this.W - 8);
    let land = this.world.landingBetween(this.x, y0, this.y);
    const floorY = this.map.floorAt(this.x);
    if (!land && this.y >= floorY) land = this.floorGround(this.x);
    this.updTumble(dt, floorY);
    if (land) {
      const drop = this.y - (this.fall ? this.fall.y0 : this.y);
      this.ground = land;
      this.y = land.y;
      this.vy = 0;
      this.squash = 1;
      this.x = clamp(this.x, land.x0 + 16, land.x1 - 16);
      if (drop > DUST_FALL) this.spawnAt('dust', this.x, this.y);
      if (drop > DIZZY_FALL) this.dizzyTime = DIZZY_TIME;
      this.fall = null;
      if (this.chase && this.chase.climbing && this.dizzyTime <= 0) {
        // Dropped off the wall after the cursor: land and keep chasing.
        this.chase.climbing = false;
        this.chase.climbCooldown = 1.2;
        this.setState('chase');
        return;
      }
      this.goIdle(this.dizzyTime > 0 ? 2 : 1, this.dizzyTime > 0 ? 3.5 : 3);
    }
    if (this.y > this.H + 200) { this.ground = this.floorGround(this.x); this.y = this.ground.y; this.vy = 0; this.goIdle(); }
  }

  // Tumbling: spins while it falls, then twists upright for the landing (cats always
  // land on their feet... eventually).
  updTumble(dt, floorY) {
    const f = this.fall;
    if (!f) return;
    f.t += dt;
    if (f.t < TUMBLE_AFTER) return;
    // Distance to whatever it will land on next.
    const next = this.world.landingBetween(this.x, this.y, floorY);
    const remaining = (next ? next.y : floorY) - this.y;
    // Faster falls start twisting earlier so the flip never looks like a snap.
    if (!f.righting && remaining < RIGHTING_DIST + this.vy * 0.2) {
      f.righting = true;
      f.from = Math.atan2(Math.sin(f.angle), Math.cos(f.angle)); // wrap to -PI..PI
      f.dist = Math.max(remaining, 1);
    }
    if (f.righting) {
      f.angle = f.from * clamp(remaining / f.dist, 0, 1);
    } else {
      f.angle += TUMBLE_SPIN * dt * (this.facing || 1);
    }
  }

  updDrag(dt) {
    const k = clamp(dt * 16, 0, 1);
    this.x = lerp(this.x, this.dragTargetX, k);
    this.y = lerp(this.y, this.dragTargetY, k);
  }

  updReact(dt) {
    this.reactTime += dt;
    const gravity = 1300;
    this.vy += gravity * dt;
    this.y += this.vy * dt;
    if (this.y >= this.ground.y) {
      this.y = this.ground.y;
      this.vy = this.vy > 60 ? -this.vy * 0.35 : 0;
    }
    if (this.reactTime > 0.7) {
      this.y = this.ground.y;
      this.setState(this.stateBeforeReact);
      this.nextActionIn = rand(1, 3);
    }
  }

  // ---------- climbing ----------
  // At a walking boundary: sometimes grab the vertical edge instead of turning.
  // Window sides are climbed from the outside, screen edges from the inside.
  maybeStartClimb(side) {
    const g = this.ground;
    const screenWall = this.map.wallAt(side, this.x, this.y - 20);
    const edgeX = side < 0 ? g.x0 : g.x1;
    const atScreenWall = screenWall != null && Math.abs(edgeX - screenWall) <= 3;

    // Only at the window's real side, not where another window covers the ledge.
    const realSide = g.rect && Math.abs(edgeX - (side < 0 ? g.rect.x : g.rect.x + g.rect.width)) <= 1;
    if (g.id != null && realSide && !atScreenWall && (g.bottom - g.y) > CLIMB_MIN_DROP && Math.random() < 0.55) {
      this.startClimb({
        kind: 'window',
        x: edgeX,
        wallSide: -side,          // the cat hangs outside the window, the wall at its back side
        yMin: g.y + CLIMB_HANG,
        yMax: g.bottom,
        exitX: edgeX - side * PERCH_INSET,
        exitY: g.y,
      });
      return true;
    }
    if (atScreenWall && Math.random() < 0.7) {
      this.startClimb(this.screenWallClimb(side, screenWall));
      return true;
    }
    return false;
  }

  screenWallClimb(side, wallX) {
    const r = this.map.wallRange(wallX - side * 4, CLIMB_SCREEN_TOP);
    return {
      kind: 'screen',
      x: wallX - side * WALL_INSET,
      wallSide: side,
      yMin: r.yMin,
      yMax: r.yMax,
      exitX: null, // decided when leaving: back onto whatever the perch is then
      exitY: null,
    };
  }

  startClimb(spec) {
    const c = {
      ...spec,
      dir: 1,
      t: 0,
      dur: rand(4, 8),
      ending: false,
      pause: 0,
      enter: { t: 0, x0: this.x, y0: this.y },
    };
    // Window sides start at the top hanging from the ledge; screen edges where the cat is.
    c.startY = c.kind === 'window' ? c.yMin : clamp(this.y, c.yMin, c.yMax);
    c.dir = c.startY >= c.yMax - 4 ? -1 : 1;
    this.climb = c;
    this.climbPhase = 0;
    this.squash = 0;
    this.setState('climb');
  }

  updClimb(dt) {
    const c = this.climb;
    if (!c) { this.goIdle(); return; }

    if (c.enter) {
      // Swing from where the cat stood onto the wall.
      c.enter.t += dt;
      const p = clamp(c.enter.t / CLIMB_ENTER_TIME, 0, 1);
      const e = easeOut(p);
      this.x = lerp(c.enter.x0, c.x, e);
      this.y = lerp(c.enter.y0, c.startY, e) - Math.sin(p * Math.PI) * 10;
      this.climbPhase += dt * 10;
      if (p >= 1) { c.enter = null; this.x = c.x; this.y = c.startY; }
      return;
    }

    c.t += dt;
    this.x = c.x;

    if (!c.ending && c.t > c.dur) {
      c.ending = true;
      if (c.kind === 'window') {
        c.targetY = c.yMin; // back up to the ledge, then step onto the window top
      } else {
        // Leave the wall near the perch so the hop back is short.
        c.targetY = clamp(this.ground.y, c.yMin, c.yMax);
      }
      c.pause = 0;
    }

    if (c.slip) { this.updEdgeSlip(dt); return; }
    if (c.pause > 0) {
      c.pause -= dt;
      return;
    }
    if (!c.ending && this.y < c.yMax - 80 && Math.random() < WALL_SLIP_RATE * dt) {
      this.startEdgeSlip();
      return;
    }
    if (!c.ending && Math.random() < CLIMB_PAUSE_CHANCE * dt) {
      c.pause = rand(0.6, 1.3);
      return;
    }

    if (c.ending) {
      const d = c.targetY - this.y;
      if (Math.abs(d) <= 2) { this.leaveClimb(); return; }
      c.dir = d > 0 ? 1 : -1;
    }

    const speed = c.dir < 0 ? CLIMB_SPEED_UP : CLIMB_SPEED_DOWN;
    this.climbPhase += dt * (c.dir < 0 ? 9 : 12);
    this.y += c.dir * speed * dt;
    if (this.y <= c.yMin) { this.y = c.yMin; c.dir = 1; }
    if (this.y >= c.yMax) { this.y = c.yMax; c.dir = -1; }
  }

  // Lost its grip on the edge: slide down it with the claws scraping along.
  startEdgeSlip() {
    const c = this.climb;
    if (!c || c.enter || c.slip) return;
    const wx = c.x - c.wallSide * 3 * this.scale; // where the paws touch the edge
    c.pause = 0;
    c.slip = {
      t: 0, dur: rand(...WALL_SLIP_TIME), v: WALL_SLIP_SPEED, y0: this.y,
      marks: [-56, -4].map((py) => this.scratches
        ? this.scratches.add(wx, this.y + py * this.scale, Math.PI / 2, 2, this.scale * 0.8) : null),
    };
  }

  updEdgeSlip(dt) {
    const c = this.climb;
    const sl = c.slip;
    sl.t += dt;
    sl.v += WALL_SLIP_ACCEL * dt;
    this.y = Math.min(this.y + sl.v * this.scale * dt, c.yMax);
    for (const m of sl.marks) if (this.scratches) this.scratches.grow(m, this.y - sl.y0 + 2);
    if (sl.t < sl.dur && this.y < c.yMax) return;
    c.slip = null;
    if (this.y < c.yMax && Math.random() < WALL_SLIP_LETGO) {
      // Gives up and drops off the edge.
      this.climb = null;
      this.vx = 0;
      this.vy = 0;
      this.setState('fall');
      return;
    }
    c.pause = rand(0.5, 1.1);
    c.dir = -1; // and back up it goes
  }

  leaveClimb() {
    const c = this.climb;
    this.climb = null;
    const g = this.ground;
    if (c && c.kind === 'window' && c.exitX != null) {
      this.startHop(clamp(c.exitX, g.x0 + 16, g.x1 - 16), g.y);
    } else {
      this.startHop(clamp(this.x, g.x0 + PERCH_INSET, g.x1 - PERCH_INSET), g.y);
    }
    if (c) this.facing = c.wallSide * (c.kind === 'window' ? 1 : -1);
  }

  // Menu "Climb!": run to the nearest outer screen edge of this monitor and climb it.
  climbNow() {
    if (!(this.isFree() || this.state === 'sleep')) return;
    this.abortTab('climbing');
    const y = this.y - 20;
    const left = this.map.wallAt(-1, this.x, y);
    const right = this.map.wallAt(1, this.x, y);
    let side;
    if (left != null && right != null) side = (this.x - left) < (right - this.x) ? -1 : 1;
    else if (left != null) side = -1;
    else if (right != null) side = 1;
    else return;
    const wallX = side < 0 ? left : right;
    const spec = this.screenWallClimb(side, wallX);
    const floor = this.map.floorAt(wallX - side * 4);
    this.startHop(wallX - side * PERCH_INSET, floor, () => this.startClimb(spec));
  }

  // ---------- climbing the screen surface ----------
  // Menu "Climb the screen!" (and now and then by itself): leap onto the screen and
  // climb around on it, seen from behind, then let go and drop onto whatever is below.
  climbScreenNow() {
    if (!(this.isFree() || this.state === 'sleep')) return;
    this.abortTab('climbing');
    const d = this.map.displayAt(this.x, this.y - 20);
    const top = d.workY + WALL_CLIMB_MARGIN + 70;
    const startY = clamp(this.y - WALL_CLIMB_LEAP, top, d.workY + d.workHeight - 20);
    const startX = clamp(this.x + rand(-40, 40), d.workX + WALL_CLIMB_MARGIN, d.workX + d.workWidth - WALL_CLIMB_MARGIN);
    this.startHop(startX, startY, () => this.startWallClimb(d));
  }

  // chasing = climbing after the cursor (see updChaseClimb) instead of wandering.
  startWallClimb(d, chasing = false) {
    this.wall = {
      d,
      chasing,
      reachAim: null, // cursor in local units while swiping at it
      t: 0,
      dur: rand(...WALL_CLIMB_TIME),
      target: null,
      pause: 0,
      vx: 0, vy: 0,
      look: 0,     // -1..1, glancing over a shoulder
    };
    this.squash = 0;
    this.climbPhase = 0;
    this.setState('wallClimb');
    if (!chasing) this.pickWallTarget();
  }

  // Next spot to climb to: mostly up and sideways, sometimes down.
  pickWallTarget() {
    const w = this.wall;
    const d = w.d;
    const leg = rand(...WALL_CLIMB_HOP_LEG);
    const a = rand(-Math.PI * 0.95, -Math.PI * 0.05) + (Math.random() < 0.25 ? Math.PI : 0);
    w.target = {
      x: clamp(this.x + Math.cos(a) * leg, d.workX + WALL_CLIMB_MARGIN, d.workX + d.workWidth - WALL_CLIMB_MARGIN),
      y: clamp(this.y + Math.sin(a) * leg, d.workY + WALL_CLIMB_MARGIN + 70, d.workY + d.workHeight - 30),
    };
  }

  // Now and then it can't hold on and starts to slide down the glass.
  maybeSlip(dt) {
    const w = this.wall;
    if (!w || w.slip || w.pause > 0 || Math.random() >= WALL_SLIP_RATE * dt) return false;
    const bottom = w.d.workY + w.d.workHeight - 30;
    if (this.y > bottom - 80) return false; // too close to the bottom to bother
    this.startWallSlip();
    return true;
  }

  startWallSlip() {
    const w = this.wall;
    w.vx = w.vy = 0;
    w.reachAim = null;
    w.slip = {
      t: 0,
      dur: rand(...WALL_SLIP_TIME),
      v: WALL_SLIP_SPEED,
      y0: this.y,
      // One growing claw track per paw.
      marks: SLIP_PAWS.map(([px, py]) => {
        const m = this.scratches ? this.scratches.add(this.x + px * this.scale, this.y + py * this.scale, Math.PI / 2 + rand(-0.03, 0.03), 2, this.scale) : null;
        return m;
      }),
    };
  }

  // Sliding down with its claws out. Returns true while it is busy slipping.
  updWallSlip(dt) {
    const w = this.wall;
    const sl = w && w.slip;
    if (!sl) return false;
    sl.t += dt;
    sl.v += WALL_SLIP_ACCEL * dt;
    const bottom = w.d.workY + w.d.workHeight - 30;
    this.y = Math.min(this.y + sl.v * this.scale * dt, bottom);
    for (const m of sl.marks) if (this.scratches) this.scratches.grow(m, this.y - sl.y0 + 2);
    if (sl.t < sl.dur && this.y < bottom) return true;
    // Caught itself, or gave up.
    w.slip = null;
    if (this.y >= bottom || Math.random() < WALL_SLIP_LETGO) { this.letGoOfWall(); return true; }
    w.pause = rand(0.5, 1.1); // catches its breath, then climbs on
    if (!w.chasing) this.pickWallTarget();
    return true;
  }

  // Let go of the screen and drop onto whatever is below.
  letGoOfWall() {
    // Claws drag down the glass as it lets go.
    for (const side of [-1, 1]) {
      this.scratchMark(this.x + side * 22 * this.scale, this.y - 57 * this.scale, Math.PI / 2 + rand(-0.12, 0.12), rand(35, 65) * this.scale);
    }
    this.wall = null;
    this.vx = 0;
    this.vy = -60;
    this.setState('fall');
  }

  updWallClimb(dt) {
    const w = this.wall;
    if (!w) { this.goIdle(); return; }
    if (this.updWallSlip(dt)) return;
    if (w.chasing) { this.updChaseClimb(dt); this.maybeSlip(dt); return; }
    w.t += dt;
    if (w.t > w.dur) {
      // Let go: drop onto the first ledge below (or the floor).
      this.wall = null;
      this.vx = 0;
      this.vy = -60;
      this.setState('fall');
      return;
    }
    if (w.pause > 0) {
      w.pause -= dt;
      w.vx = w.vy = 0;
      if (w.binReach) {
        // Paw in the Recycle Bin (reachInto): aim the reaching paw at it, look at it.
        w.reachAim = { x: (w.binReach.x - this.x) / this.scale, y: (w.binReach.y - this.y) / this.scale };
        w.look = clamp(w.reachAim.x / 40, -1, 1);
        return;
      }
      w.look = Math.sin(w.pause * 2.4);
      return;
    }
    w.look *= 0.9;
    if (w.goal) w.target = w.goal;
    const dx = w.target.x - this.x, dy = w.target.y - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 3) {
      if (w.goal) {
        // Made it: hang on and look around; the goal's next step (a leap) follows, or
        // after a while it goes back to climbing around and lets go.
        w.goal = null;
        w.pause = rand(...GOAL_HOLD);
        w.dur = w.t + w.pause + rand(2, 5);
        this.finishAct();
        return;
      }
      if (Math.random() < 0.45) w.pause = rand(0.8, 1.8);
      this.pickWallTarget();
      return;
    }
    if (this.maybeSlip(dt)) return;
    const speed = w.goal ? GOAL_CLIMB_SPEED : WALL_CLIMB_SPEED * (dy < 0 ? 0.85 : 1.1);
    w.vx = dx / dist * speed;
    w.vy = dy / dist * speed;
    this.x += w.vx * dt;
    this.y += w.vy * dt;
    this.climbPhase += dt * 10;
  }

  // ---------- goal steps (brain.js strings these into goals) ----------
  // Each returns a Promise that resolves when the step is done and rejects when
  // something else takes over (picked up, food, a chase, ...).
  runAct(states, start, timeout = null) {
    // Paused from the tray: goals stop at their next step (the cat naps instead).
    if (this.household && this.household.paused) return Promise.reject(new Error('paused'));
    return new Promise((resolve, reject) => {
      if (this.act) this.failAct('replaced');
      // Timed steps count from now, not from when the state began (a cat that is
      // already sitting still sits the full time).
      this.act = { states, resolve, reject, timeout, t0: this.t };
      start();
    });
  }

  finishAct() {
    const a = this.act;
    if (!a) return;
    this.act = null;
    a.resolve();
  }

  failAct(reason) {
    const a = this.act;
    if (!a) return;
    this.act = null;
    a.reject(new Error(reason));
  }

  // Walk along the current perch to x.
  walkTo(x, speed = TREK_SPEED) {
    const tx = clamp(x, this.ground.x0 + 16, this.ground.x1 - 16);
    if (Math.abs(tx - this.x) <= ARRIVE_EPS) return Promise.resolve();
    return this.runAct(['trek'], () => {
      this.trek = { x: tx, speed };
      this.setState('trek');
    });
  }

  updTrek(dt) {
    const tk = this.trek;
    this.y = this.ground.y;
    if (!tk) { this.goIdle(); return; }
    const tx = clamp(tk.x, this.ground.x0 + 16, this.ground.x1 - 16);
    const d = tx - this.x;
    if (Math.abs(d) <= ARRIVE_EPS) {
      this.x = tx;
      this.trek = null;
      this.finishAct();
      this.goIdle(0.5, 1);
      return;
    }
    this.facing = d > 0 ? 1 : -1;
    this.walkPhase += dt * 10 * (tk.speed / WALK_SPEED);
    this.x += Math.sign(d) * Math.min(Math.abs(d), tk.speed * dt);
  }

  // Hop onto `ground` at x (from a perch, or off the wall).
  hopTo(ground, x) {
    return this.runAct(['hop'], () => {
      this.wall = null;
      this.climb = null;
      this.ground = ground;
      this.startHop(clamp(x, ground.x0 + 16, ground.x1 - 16), ground.y, () => {
        this.finishAct();
        this.goIdle(0.4, 0.8);
      });
    });
  }

  sitFor(sec) { return this.runAct(['sit'], () => this.setState('sit'), sec); }
  idleFor(sec) { return this.runAct(['idle'], () => this.setState('idle'), sec); }
  napFor(sec) { return this.runAct(['sleep'], () => this.setState('sleep'), sec); }

  scratchFor() {
    return this.runAct(['scratch'], () => {
      this.scratchScreenNow();
      if (this.state !== 'scratch') this.finishAct();
    });
  }

  // Leap onto the screen here and climb to (x, y), then hang on there.
  climbTo(x, y) {
    return this.runAct(['hop', 'wallClimb'], () => {
      const d = this.map.displayAt(this.x, this.y - 20);
      const startY = clamp(this.y - WALL_CLIMB_LEAP, d.workY + WALL_CLIMB_MARGIN + 70, d.workY + d.workHeight - 20);
      const startX = clamp(this.x + Math.sign(x - this.x) * 30, d.workX + WALL_CLIMB_MARGIN, d.workX + d.workWidth - WALL_CLIMB_MARGIN);
      const goal = {
        x: clamp(x, d.workX + 30, d.workX + d.workWidth - 30),
        y: clamp(y, d.workY + 70, d.workY + d.workHeight - 30),
      };
      this.abortTab('climbing');
      this.startHop(startX, startY, () => {
        this.startWallClimb(d);
        this.wall.goal = goal;
        this.wall.dur = Infinity;
      });
    });
  }

  // Hanging on the screen: paw at (x, y) for `sec` seconds (the Recycle Bin icon, brain.js
  // "raid"). Stays on the wall afterwards; the goal decides when to let go.
  reachInto(x, y, sec) {
    if (this.state !== 'wallClimb' || !this.wall) return Promise.reject(new Error('not on the wall'));
    return this.runAct(['wallClimb'], () => {
      const w = this.wall;
      w.binReach = { x, y };
      w.pause = sec + 0.2;
      w.dur = Infinity;
    }, sec);
  }

  // Already hanging on the screen: climb over to (x, y) and hang on there.
  climbOnWallTo(x, y) {
    if (this.state !== 'wallClimb' || !this.wall) return Promise.reject(new Error('not on the wall'));
    return this.runAct(['wallClimb'], () => {
      const w = this.wall, d = w.d;
      w.binReach = null;
      w.reachAim = null;
      w.pause = 0;
      w.dur = Infinity;
      w.goal = {
        x: clamp(x, d.workX + 30, d.workX + d.workWidth - 30),
        y: clamp(y, d.workY + 70, d.workY + d.workHeight - 30),
      };
    });
  }

  stopReaching() {
    const w = this.wall;
    if (!w) return;
    w.binReach = null;
    w.reachAim = null;
  }

  // ---------- eating and drinking (needs.js decides when) ----------
  // Go to the bowl and eat/drink; tick(dt) returns false when done. Resolves when it
  // finishes, rejects when interrupted.
  goEat(bowl, tick) {
    return new Promise((resolve, reject) => {
      if (this.state === 'sleep' || this.state === 'yell') this.goIdle();
      this.abortTab('hungry');
      const side = bowl.x >= this.x ? 1 : -1;
      // Head (about 28 units in front of the feet) right over the bowl.
      const standX = bowl.x - side * 28 * this.scale;
      this.meal = { bowl, tick, resolve, reject, standX, side, t: 0, hopping: false };
      const far = Math.abs(standX - this.x) > TAB_HOP_DIST;
      if (this.ground !== bowl.ground && (this.ground.id != null || Math.abs(this.y - bowl.y) > 4 || far)) {
        this.meal.hopping = true;
        this.ground = bowl.ground;
        this.startHop(standX, bowl.y, () => {
          if (!this.meal) { this.goIdle(); return; }
          this.meal.hopping = false;
          this.setState('toBowl');
        });
      } else {
        this.ground = bowl.ground;
        this.setState('toBowl');
      }
    });
  }

  updToBowl(dt) {
    const m = this.meal;
    if (!m) { this.goIdle(); return; }
    this.y = this.ground.y;
    const d = m.standX - this.x;
    if (Math.abs(d) <= ARRIVE_EPS) {
      this.x = m.standX;
      this.facing = m.side;
      this.setState('eat');
      return;
    }
    this.facing = d > 0 ? 1 : -1;
    this.walkPhase += dt * 14;
    this.x += Math.sign(d) * Math.min(Math.abs(d), TROT_SPEED * dt);
  }

  updEat(dt) {
    const m = this.meal;
    if (!m) { this.goIdle(); return; }
    this.y = this.ground.y;
    m.t += dt;
    if (m.tick(dt)) return;
    // Done: lick lips, look pleased, little hearts.
    this.meal = null;
    this.smugTime = 2;
    for (let i = 0; i < 3; i++) this.spawnParticle('heart');
    this.goIdle(2, 4);
    m.resolve();
  }

  // A meow (asking for something); only when it is free to stop for it.
  meow() {
    if (!this.isFree()) return;
    this.facing = this.mouseX != null ? (this.mouseX >= this.x ? 1 : -1) : this.facing;
    this.yellTime = 0;
    this.setState('yell');
  }

  // ---------- scratching the screen ----------
  // Leaves a claw mark on the overlay (see scratches.js); x, y = where the claws start.
  scratchMark(x, y, angle, len) {
    if (this.scratches) this.scratches.add(x, y, angle, len, this.scale);
  }

  // Menu "Scratch the screen!" (and now and then by itself): stand up against the screen
  // and sharpen its claws on it, one paw after the other.
  scratchScreenNow() {
    if (!(this.isFree() || this.state === 'sleep')) return;
    this.abortTab('scratching');
    this.y = this.ground.y;
    this.scratching = {
      t: 0, dur: rand(...SCRATCH_TIME),
      // What drawBackClimb needs: paws stroking straight down, hind feet planted.
      vx: 0, vy: 1, pause: 0, look: 0, reachAim: null,
      stepAmp: SCRATCH_REACH, hindStill: true,
      strokes: 0,
    };
    this.climbPhase = -Math.PI / 2; // left paw up, right paw down: the left strokes first
    this.setState('scratch');
  }

  updScratch(dt) {
    const s = this.scratching;
    if (!s) { this.goIdle(); return; }
    this.y = this.ground.y;
    s.t += dt;
    if (s.t > s.dur) {
      this.scratching = null;
      this.finishAct();
      this.smugTime = 1.5;
      this.goIdle(1, 2.5);
      return;
    }
    // A glance back over the shoulder now and then (did anyone see that?).
    s.look = Math.sin(s.t * 1.3) > 0.85 ? Math.sign(Math.sin(s.t * 0.7)) : s.look * 0.9;
    this.climbPhase += dt * Math.PI / SCRATCH_STROKE;
    // Each half turn one paw finishes a downward stroke: carve its mark.
    const done = Math.floor((this.climbPhase + Math.PI / 2) / Math.PI);
    if (done > s.strokes) {
      s.strokes = done;
      const side = done % 2 ? -1 : 1; // paws take turns
      const x = this.x + (side * 22 + rand(-7, 7)) * this.scale;
      const top = this.y - (57 + SCRATCH_REACH + 4 + rand(-6, 8)) * this.scale;
      this.scratchMark(x, top, Math.PI / 2 + side * rand(0.05, 0.25), (SCRATCH_REACH * 2 + rand(8, 16)) * this.scale);
    }
  }

  // ---------- chasing the cursor ----------
  // dur in seconds (Infinity = until stopChase()). The cursor comes from chase.js.
  startChase(dur) {
    if (!(this.isFree() || this.state === 'sleep')) return false;
    this.setState('chase');
    this.chase = {
      t: 0, dur, hopCooldown: 0, wiggle: 0,
      hopping: false,   // mid-hop that belongs to the chase
      climbing: false,  // on the screen after the cursor (or dropping off it)
      climbCooldown: 0,
      reach: null,      // { t, dur, paws: 1 | 2 } while reaching up at it
      reachCooldown: rand(...CHASE_REACH_REST) * 0.5,
    };
    return true;
  }

  stopChase() {
    if (this.state === 'chase') this.goIdle(1.5, 3);
    if (this.chase) this.chase = null;
  }

  updChase(dt) {
    const c = this.chase;
    const cur = this.cursor;
    if (!c || !cur) { this.goIdle(); return; }
    c.t += dt;
    if (c.t > c.dur) { this.chase = null; this.setState('sit'); return; }
    if (c.hopCooldown > 0) c.hopCooldown -= dt;
    if (c.climbCooldown > 0) c.climbCooldown -= dt;
    if (c.reachCooldown > 0) c.reachCooldown -= dt;
    const g = this.ground;
    this.y = g.y;
    const above = g.y - cur.y;

    if (c.reach) {
      // Up on its hind legs, pawing at the cursor until it gets bored or the cursor leaves.
      c.reach.t += dt;
      this.facing = cur.x >= this.x ? 1 : -1;
      const gone = Math.abs(cur.x - this.x) > CHASE_REACH_X * 1.6 || above < -20 || above > CHASE_REACH_ABOVE[1] + 60;
      if (c.reach.t > c.reach.dur || gone) {
        c.reach = null;
        c.reachCooldown = rand(...CHASE_REACH_REST);
      }
      return;
    }

    const onThisPerch = cur.x >= g.x0 && cur.x <= g.x1 && cur.y >= g.y - CHASE_REACH_UP && cur.y <= g.y + 40;
    if (!onThisPerch) {
      // Cursor is elsewhere: hop to the ledge right under it (or the floor).
      if (c.hopCooldown > 0) return;
      const floorY = this.map.floorAt(cur.x);
      let target = this.world.landingBetween(cur.x, cur.y, floorY);
      if (!target) target = this.floorGround(cur.x);
      if (target.id === g.id && target.y === g.y && target.x0 === g.x0) {
        // Same perch, cursor just out of reach (above): run under it.
      } else {
        c.hopCooldown = CHASE_HOP_COOLDOWN;
        c.hopping = true;
        this.ground = target;
        const side = cur.x >= this.x ? 1 : -1; // land on the near side of it, not on it
        const landX = cur.x - side * CHASE_KEEP_AWAY * this.scale;
        this.startHop(clamp(landX, target.x0 + 16, target.x1 - 16), target.y, () => {
          if (this.chase) { this.chase.hopping = false; this.setState('chase'); }
          else this.goIdle();
        });
        return;
      }
    }

    const dx = cur.x - this.x;
    const tooClose = Math.abs(dx) < (CHASE_KEEP_AWAY - 14) * this.scale; // backs off first
    if (above > CHASE_CLIMB_ABOVE && Math.abs(dx) < CHASE_CLIMB_START_X && c.climbCooldown <= 0 && c.hopCooldown <= 0) {
      // Too high to jump for and nothing to stand on under it: climb up after it.
      this.startChaseClimb();
      return;
    }
    if (!tooClose && Math.abs(dx) < CHASE_REACH_X * this.scale && above > CHASE_REACH_ABOVE[0] && above < CHASE_REACH_ABOVE[1] &&
        c.reachCooldown <= 0 && Math.random() < CHASE_REACH_RATE * dt) {
      // Just above its head: rear up and reach for it with one paw, or both.
      c.reach = { t: 0, dur: rand(...CHASE_REACH_TIME), paws: Math.random() < 0.5 ? 1 : 2 };
      c.wiggle = 0;
      this.facing = dx >= 0 ? 1 : -1;
      return;
    }
    if (!tooClose && Math.abs(dx) < CHASE_POUNCE_DIST * this.scale && cur.y > g.y - 140) {
      // At the stand-off spot: wiggle, then pounce at it (landing short of it).
      c.wiggle += dt;
      this.facing = dx >= 0 ? 1 : -1;
      if (c.wiggle >= CHASE_WIGGLE && c.hopCooldown <= 0) {
        c.wiggle = 0;
        c.hopCooldown = CHASE_HOP_COOLDOWN;
        c.hopping = true;
        const tx = clamp(cur.x - this.facing * CHASE_POUNCE_SHORT * this.scale, g.x0 + 16, g.x1 - 16);
        this.startHop(tx, g.y, () => {
          this.spawnAt('tap', tx + this.facing * 40 * this.scale, g.y - 6);
          if (this.chase) { this.chase.hopping = false; this.setState('chase'); }
          else this.goIdle();
        });
        if (this.hop) this.hop.arc = 55;
      }
      return;
    }
    if (!tooClose && Math.abs(dx) < CHASE_POUNCE_DIST * this.scale && c.hopCooldown <= 0) {
      // Below it but it hovers too high: leap straight up at it.
      c.hopCooldown = CHASE_HOP_COOLDOWN * 1.6;
      c.hopping = true;
      this.startHop(this.x, g.y, () => {
        if (this.chase) { this.chase.hopping = false; this.setState('chase'); }
        else this.goIdle();
      });
      // Peak with the head still a little below the cursor (head top is ~70 px up).
      if (this.hop) { this.hop.arc = clamp(g.y - cur.y - (70 + CHASE_HEAD_CLEAR) * this.scale, 30, 170); this.hop.dur = 0.55; }
      return;
    }
    // Run to the stand-off spot on its side of the cursor (backing off if it got too
    // close), always facing it.
    c.wiggle = 0;
    this.facing = dx >= 0 ? 1 : -1;
    const spot = clamp(cur.x - this.facing * CHASE_KEEP_AWAY * this.scale, g.x0 + 16, g.x1 - 16);
    const toSpot = spot - this.x;
    if (Math.abs(toSpot) > 2) {
      const speed = Math.sign(toSpot) === this.facing ? CHASE_RUN_SPEED : CHASE_RUN_SPEED * 0.45;
      this.walkPhase += dt * (Math.sign(toSpot) === this.facing ? 20 : -12);
      this.x += Math.sign(toSpot) * Math.min(Math.abs(toSpot), speed * dt);
    }
    this.x = clamp(this.x, g.x0 + 16, g.x1 - 16);
  }

  // Leap onto the screen under the cursor and climb after it.
  startChaseClimb() {
    const c = this.chase;
    const d = this.map.displayAt(this.x, this.y - 20);
    const startY = clamp(this.y - WALL_CLIMB_LEAP, d.workY + CHASE_CLIMB_TOP, d.workY + d.workHeight - 20);
    const startX = clamp(this.x + this.facing * 12, d.workX + WALL_CLIMB_MARGIN, d.workX + d.workWidth - WALL_CLIMB_MARGIN);
    c.hopping = true;
    c.climbing = true;
    this.startHop(startX, startY, () => {
      if (!this.chase) { this.letGoOfWall(); return; } // chase was called off mid-leap
      this.chase.hopping = false;
      this.startWallClimb(d, true);
    });
  }

  // On the screen after the cursor: climb until its paws are level with it, then swipe
  // at it; drop off when the cursor goes below, leaves the monitor, or the chase ends.
  updChaseClimb(dt) {
    const w = this.wall;
    const c = this.chase;
    const cur = this.cursor;
    if (!c || !cur) { this.letGoOfWall(); return; }
    c.t += dt;
    if (c.t > c.dur) { this.chase = null; this.letGoOfWall(); return; }
    const d = w.d;
    const offScreen = cur.x < d.x || cur.x >= d.x + d.width || cur.y < d.y || cur.y >= d.y + d.height;
    if (offScreen || cur.y > this.y + CHASE_CLIMB_DROP) { this.letGoOfWall(); return; }

    const side = cur.x >= this.x ? 1 : -1;
    const tx = clamp(cur.x - side * CHASE_CLIMB_SIDE * this.scale, d.workX + WALL_CLIMB_MARGIN, d.workX + d.workWidth - WALL_CLIMB_MARGIN);
    const ty = clamp(cur.y + CHASE_CLIMB_HEAD * this.scale, d.workY + CHASE_CLIMB_TOP, d.workY + d.workHeight - 30);
    const dx = tx - this.x, dy = ty - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 6) {
      const step = Math.min(dist, CHASE_CLIMB_SPEED * dt);
      w.vx = dx / dist * CHASE_CLIMB_SPEED;
      w.vy = dy / dist * CHASE_CLIMB_SPEED;
      this.x += dx / dist * step;
      this.y += dy / dist * step;
      this.climbPhase += dt * 14;
    } else {
      w.vx = w.vy = 0;
    }
    // Close enough: look round at it and swipe with a front paw.
    const shoulderY = this.y - 50 * this.scale;
    const near = Math.hypot(cur.x - this.x, cur.y - shoulderY) < CHASE_PAW_RANGE * this.scale;
    w.reachAim = near ? { x: (cur.x - this.x) / this.scale, y: (cur.y - this.y) / this.scale } : null;
    if (near) {
      // Swiping at it leaves claw marks where the paw hits the glass.
      w.markIn = (w.markIn || 0) - dt;
      if (w.markIn <= 0) {
        w.markIn = rand(...WALL_SWIPE_MARK);
        const side = w.reachAim.x >= 0 ? 1 : -1;
        const sx = side * 9, sy = -38;
        const ax = w.reachAim.x - sx, ay = w.reachAim.y - sy;
        const len = Math.hypot(ax, ay) || 1;
        const ext = Math.max(8, Math.min(len - 18, 44));
        const px = this.x + (sx + ax / len * ext) * this.scale;
        const py = this.y + (sy + ay / len * ext) * this.scale;
        this.scratchMark(px, py - 8 * this.scale, Math.PI / 2 - side * rand(0.3, 0.6), rand(22, 34) * this.scale);
      }
    }
    w.look = near ? clamp((cur.x - this.x) / 30, -1, 1) : w.look * 0.9;
  }

  // ---------- tab play ----------
  // The choreography (which tab, what to do) lives in tabMischief.js; these are the
  // cat's moves. Each returns a Promise that rejects if the play gets interrupted.
  //
  // plan = { pose: 'swat' | 'dangle', standX, perchY, facing, target: { x, y } }
  tabGo(plan) {
    if (!this.isFree() && !this.inTabPlay()) return Promise.reject(new Error('busy'));
    return new Promise((resolve, reject) => {
      this.tab = { plan, resolve, reject, bat: null, holdFrom: null };
      this.paw = null;
      const standX = clamp(plan.standX, this.ground.x0 + 16, this.ground.x1 - 16);
      if (Math.abs(plan.perchY - this.y) > 4 || Math.abs(standX - this.x) > TAB_HOP_DIST) {
        this.startHop(standX, plan.perchY, () => this.setState('tabWalk'));
      } else {
        this.setState('tabWalk');
      }
    });
  }

  updTabWalk(dt) {
    const tb = this.tab;
    if (!tb) { this.goIdle(); return; }
    const plan = tb.plan;
    this.y = plan.perchY;
    const standX = clamp(plan.standX, this.ground.x0 + 16, this.ground.x1 - 16);
    const d = standX - this.x;
    if (Math.abs(d) <= ARRIVE_EPS) {
      this.x = standX;
      this.facing = plan.facing;
      this.paw = this.pawRest();
      this.setState('tabIdle');
      this.settleTab();
      return;
    }
    this.facing = d > 0 ? 1 : -1;
    this.walkPhase += dt * 14;
    this.x += Math.sign(d) * Math.min(Math.abs(d), TROT_SPEED * dt);
  }

  // Resolve the step's promise (but keep the play running for the next move).
  settleTab() {
    const tb = this.tab;
    if (!tb || !tb.resolve) return;
    const r = tb.resolve;
    tb.resolve = null;
    tb.reject = null;
    r();
  }

  // Stand ready, eyes on the tab; the paw drifts back to rest.
  updTabIdle(dt) {
    if (!this.tab) { this.goIdle(); return; }
    this.y = this.tab.plan.perchY;
    if (this.paw) {
      const rest = this.pawRest();
      const k = clamp(dt * 6, 0, 1);
      this.paw.x = lerp(this.paw.x, rest.x, k);
      this.paw.y = lerp(this.paw.y, rest.y, k);
    }
  }

  // Bat the tab `count` times; resolves when the last swipe lands.
  // onHit(i) runs at every landing.
  tabBat(count, hard, onHit) {
    if (!this.tab) return Promise.reject(new Error('no tab'));
    return new Promise((resolve, reject) => {
      const tb = this.tab;
      tb.resolve = resolve;
      tb.reject = reject;
      tb.bat = { n: count, i: 0, t: 0, hard: !!hard, hit: false, onHit, from: this.paw || this.pawRest() };
      this.setState('tabBat');
    });
  }

  updTabBat(dt) {
    const tb = this.tab;
    if (!tb || !tb.bat) { this.goIdle(); return; }
    const b = tb.bat;
    const last = b.i === b.n - 1;
    const dur = last && b.hard ? HARD_BAT_TIME : BAT_TIME;
    b.t += dt;
    const p = clamp(b.t / dur, 0, 1);
    this.paw = this.batPaw(p, b.from, last && b.hard);
    if (!b.hit && p >= BAT_HIT_AT) {
      b.hit = true;
      const tgt = tb.plan.target;
      this.spawnAt('tap', tgt.x, tgt.y);
      if (last && b.hard) this.squash = 0.6;
      if (b.onHit) b.onHit(b.i);
      if (last) this.settleTab();
    }
    if (p >= 1) {
      b.i++;
      b.t = 0;
      b.hit = false;
      b.from = { x: this.paw.x, y: this.paw.y };
      if (b.i >= b.n) {
        tb.bat = null;
        this.setState('tabIdle');
      }
    }
  }

  // Keep the paw pressed on the tab and walk with it to a new spot (reordering).
  tabHoldTo(plan) {
    if (!this.tab) return Promise.reject(new Error('no tab'));
    return new Promise((resolve, reject) => {
      const tb = this.tab;
      tb.resolve = resolve;
      tb.reject = reject;
      tb.holdFrom = { x: this.x, target: { ...tb.plan.target } };
      tb.plan = plan;
      this.setState('tabHold');
    });
  }

  updTabHold(dt) {
    const tb = this.tab;
    if (!tb) { this.goIdle(); return; }
    const plan = tb.plan;
    this.y = plan.perchY;
    const standX = clamp(plan.standX, this.ground.x0 + 16, this.ground.x1 - 16);
    const d = standX - this.x;
    const step = Math.sign(d) * Math.min(Math.abs(d), TROT_SPEED * 0.6 * dt);
    this.x += step;
    this.walkPhase += dt * 12;
    this.facing = plan.facing;
    // The paw slides along with the body, glued to the tab it drags.
    const from = tb.holdFrom;
    const total = Math.abs(standX - from.x) || 1;
    const p = clamp(1 - Math.abs(standX - this.x) / total, 0, 1);
    this.paw = {
      x: lerp(from.target.x, plan.target.x, p),
      y: lerp(from.target.y, plan.target.y, p) + 2, // pressed down a little
    };
    if (Math.abs(d) <= ARRIVE_EPS) {
      this.x = standX;
      this.setState('tabIdle');
      this.settleTab();
    }
  }

  // Done playing: hop back onto the window top if it stood on a temporary perch.
  tabEnd(mood) {
    const tb = this.tab;
    this.tab = null;
    this.paw = null;
    if (mood === 'smug') this.smugTime = 1.4;
    if (!tb && !this.inTabPlay()) return;
    const g = this.ground;
    if (Math.abs(this.y - g.y) > 4) {
      this.startHop(clamp(this.x, g.x0 + PERCH_INSET, g.x1 - PERCH_INSET), g.y);
    } else {
      this.y = g.y;
      this.goIdle(2, 4);
    }
  }

  abortTab(reason) {
    const tb = this.tab;
    if (!tb) return;
    this.tab = null;
    this.paw = null;
    if (tb.reject) tb.reject(new Error(reason || 'aborted'));
    if (this.inTabPlay()) {
      const g = this.ground;
      this.startHop(clamp(this.x, g.x0 + PERCH_INSET, g.x1 - PERCH_INSET), g.y);
    }
  }

  // Paw positions (world coords) for the current tab pose.
  pawRest() {
    const pose = this.tab ? this.tab.plan.pose : 'swat';
    const s = this.scale;
    const lx = pose === 'dangle' ? 16 : 26;
    const ly = pose === 'dangle' ? 14 : -1;
    return { x: this.x + this.facing * lx * s, y: this.y + ly * s };
  }

  // One swipe: wind up, strike the tab, then hover just above it.
  batPaw(p, from, hard) {
    const tgt = this.tab.plan.target;
    const s = this.scale;
    const dangle = this.tab.plan.pose === 'dangle';
    const lift = (hard ? 34 : 22) * s;
    const windup = dangle
      ? { x: tgt.x - this.facing * 5 * s, y: tgt.y - lift }
      : { x: lerp(from.x, tgt.x, 0.4) - this.facing * 6 * s, y: Math.min(from.y, tgt.y) - lift };
    const hover = { x: lerp(tgt.x, from.x, 0.25), y: tgt.y - 8 * s };
    const hitAt = BAT_HIT_AT;
    const strikeStart = hitAt - 0.12;
    if (p < strikeStart) {
      const e = easeInOut(p / strikeStart);
      return { x: lerp(from.x, windup.x, e), y: lerp(from.y, windup.y, e) };
    }
    if (p < hitAt) {
      const e = (p - strikeStart) / (hitAt - strikeStart);
      return { x: lerp(windup.x, tgt.x, e * e), y: lerp(windup.y, tgt.y, e * e) };
    }
    const e = easeInOut((p - hitAt) / (1 - hitAt));
    return { x: lerp(tgt.x, hover.x, e), y: lerp(tgt.y, hover.y, e) };
  }
}
