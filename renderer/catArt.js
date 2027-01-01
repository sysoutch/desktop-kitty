// catArt.js — every pose of the kitty, drawn with canvas paths (no sprite sheets).
// Mixed into Cat.prototype; all poses are drawn facing right in local units
// (feet at 0,0, up is -y) and mirrored by draw() when the cat faces left.

const ARM_WIDTH = 6.5;
const ARM_MAX_LEN = 66;     // local units; a paw never reaches further than this
const SWAT_SHOULDER = { x: 17, y: -25 };
const DANGLE_SHOULDER = { x: 13, y: -6 };
const REACH_ARM_LEN = 46;   // reaching up at the cursor: shorter than a swat so it stays cat-like
const REACH_GAP = 18;       // paws stop this far short of the cursor

Object.assign(Cat.prototype, {
  draw(ctx) {
    this.drawShadow(ctx);
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.state === 'wallClimb' || this.state === 'scratch') {
      ctx.scale(this.scale, this.scale);
      this.drawBackClimb(ctx, this.state === 'scratch' ? this.scratching : this.wall);
    } else if (this.state === 'climb') {
      // The climbing sprite is drawn with the wall on its left; mirror it when the
      // wall is on the right (right screen edge, or the left side of a window).
      ctx.scale(this.scale, this.scale);
      const wallSide = this.climb ? this.climb.wallSide : -1;
      if (wallSide > 0) ctx.scale(-1, 1);
      if (this.climb && this.climb.slip) ctx.translate(Math.sin(this.t * 60) * 0.7, 0); // shaking, claws out
      this.drawClimb(ctx);
    } else {
      let sx = this.facing * this.scale;
      let sy = this.scale;
      if (this.squash > 0 && this.state !== 'drag') {
        const s = this.squash;
        sx *= 1 + 0.18 * s;
        sy *= 1 - 0.22 * s;
      }
      ctx.scale(sx, sy);
      const tabPose = this.tab && this.inTabPlay() && this.state !== 'tabWalk' ? this.tab.plan.pose : null;
      const tumbling = this.state === 'fall' && this.fall && this.fall.t >= TUMBLE_AFTER;
      if (tumbling) {
        // Spin around the body's middle, not the feet.
        ctx.translate(0, -24);
        ctx.rotate(this.fall.angle * this.facing);
        ctx.translate(0, 24);
        this.drawFlail(ctx);
      } else if (this.state === 'sit') this.drawSit(ctx);
      else if (this.state === 'sleep') this.drawSleep(ctx);
      else if (this.state === 'drag') this.drawHeld(ctx);
      else if (tabPose === 'dangle') this.drawLedgeReach(ctx);
      else if (tabPose === 'swat') this.drawStand(ctx, { arm: this.pawLocal(SWAT_SHOULDER) });
      else if (this.state === 'chase' && this.chase && this.chase.reach && this.cursor) this.drawReachUp(ctx);
      else if (this.state === 'eat') this.drawStand(ctx, { eating: true });
      else this.drawStand(ctx);
    }
    ctx.restore();
    if (this.state === 'yell') this.drawYellBubble(ctx);
    if (this.dizzyTime > 0) this.drawDizzy(ctx);
    this.drawParticles(ctx);
  },

  // The reaching paw in local units (relative to the feet, facing right), kept within
  // arm's length of the shoulder.
  pawLocal(shoulder) {
    if (!this.paw) return null;
    let lx = (this.paw.x - this.x) / (this.facing * this.scale);
    let ly = (this.paw.y - this.y) / this.scale;
    const dx = lx - shoulder.x, dy = ly - shoulder.y;
    const len = Math.hypot(dx, dy);
    if (len > ARM_MAX_LEN) {
      lx = shoulder.x + dx / len * ARM_MAX_LEN;
      ly = shoulder.y + dy / len * ARM_MAX_LEN;
    }
    return { x: lx, y: ly };
  },

  drawYellBubble(ctx) {
    const s = this.scale;
    const bx = this.x + this.facing * 42 * s;
    const by = this.y - 82 * s;
    const a = clamp(1 - this.yellTime / 0.9, 0, 1);
    ctx.save();
    ctx.globalAlpha = Math.min(1, a * 2.5);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COLORS.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(bx, by, 30 * s, 16 * s, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - this.facing * 14 * s, by + 10 * s);
    ctx.lineTo(this.x + this.facing * 18 * s, this.y - 52 * s);
    ctx.lineTo(bx - this.facing * 2 * s, by + 14 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d43f2f';
    ctx.font = 'bold ' + Math.round(13 * s) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.angry ? 'HSSS!' : 'MEOW!', bx, by);
    ctx.restore();
  },

  drawShadow(ctx) {
    if (this.state === 'drag' || this.state === 'climb' || this.state === 'wallClimb') return;
    const gY = this.inTabPlay() && this.tab ? this.tab.plan.perchY : this.ground.y;
    const height = Math.max(0, gY - this.y);
    const alpha = clamp(0.26 - height / 500, 0.05, 0.26);
    const spread = clamp(1 + height / 300, 1, 2);
    const rx = 26 * this.scale * spread;
    ctx.fillStyle = 'rgba(0,0,0,' + alpha + ')';
    ctx.beginPath();
    ctx.ellipse(this.x, gY + 3, rx, rx * 0.28, 0, 0, TAU);
    ctx.fill();
  },

  drawLeg(ctx, hipX, hipY, swing, color, width) {
    const pawX = hipX + swing;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.quadraticCurveTo(hipX + swing * 0.4, hipY * 0.5, pawX, 0);
    ctx.stroke();
  },

  // Tumbling through the air: all four legs flailing, tail sticking straight out.
  drawFlail(ctx) {
    const f = this.t * 26;
    const legW = 7;
    // Tail stiff with fright, wiggling.
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-22, -22);
    ctx.quadraticCurveTo(-34, -30 + Math.sin(f * 0.7) * 4, -44, -44 + Math.sin(f * 0.5) * 6);
    ctx.stroke();
    // Legs windmilling out of the body.
    const leg = (hx, hy, ang, color) => {
      const a = ang + Math.sin(f + hx) * 0.7;
      ctx.strokeStyle = color;
      ctx.lineWidth = legW;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + Math.cos(a) * 15, hy + Math.sin(a) * 15);
      ctx.stroke();
      ctx.fillStyle = this.pal.furLight;
      ctx.beginPath();
      ctx.arc(hx + Math.cos(a) * 15, hy + Math.sin(a) * 15, 3.6, 0, TAU);
      ctx.fill();
    };
    leg(14, -12, 1.1, this.pal.furDark);
    leg(-12, -12, 2.0, this.pal.furDark);
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(-2, -21, 24, 15, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.pal.belly;
    ctx.beginPath();
    ctx.ellipse(2, -15, 15, 8.5, 0, 0, TAU);
    ctx.fill();
    leg(16, -24, -0.6, this.pal.fur);   // front legs reaching out
    leg(-14, -12, 2.6, this.pal.fur);
    this.drawHead(ctx, 21, -38, 16, -0.15);
  },

  // Stars circling the head after a hard landing.
  drawDizzy(ctx) {
    const s = this.scale;
    const cx = this.x + this.facing * 14 * s;
    const cy = this.y - 66 * s;
    const fade = clamp(this.dizzyTime / 0.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    for (let i = 0; i < 3; i++) {
      const a = this.t * 4 + (i / 3) * TAU;
      const px = cx + Math.cos(a) * 18 * s;
      const py = cy + Math.sin(a) * 5 * s;
      ctx.fillStyle = '#ffd84a';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = (k % 2 ? 2.2 : 5) * s;
        const ka = (k / 10) * TAU - Math.PI / 2 + a;
        if (k === 0) ctx.moveTo(px + Math.cos(ka) * r, py + Math.sin(ka) * r);
        else ctx.lineTo(px + Math.cos(ka) * r, py + Math.sin(ka) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  },

  // A reaching front leg from shoulder to paw, with a soft elbow and a paw pad that
  // shows its pink beans while it is up in the air.
  drawArm(ctx, sx, sy, px, py, color) {
    const dx = px - sx, dy = py - sy;
    const len = Math.hypot(dx, dy) || 1;
    // Elbow bends away from the body (downward-forward), more when the arm is short.
    const bend = clamp((ARM_MAX_LEN - len) * 0.25, 2, 12);
    const ex = sx + dx * 0.5 + (dy / len) * bend;
    const ey = sy + dy * 0.5 - (dx / len) * bend * -1;
    ctx.strokeStyle = color;
    ctx.lineWidth = ARM_WIDTH;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ex, ey, px, py);
    ctx.stroke();
    ctx.fillStyle = this.pal.furLight;
    ctx.beginPath();
    ctx.ellipse(px, py, 4.2, 3.6, Math.atan2(dy, dx), 0, TAU);
    ctx.fill();
    ctx.fillStyle = COLORS.pawPad;
    const a = Math.atan2(dy, dx);
    for (let i = -1; i <= 1; i++) {
      const ta = a + i * 0.7;
      ctx.beginPath();
      ctx.arc(px + Math.cos(ta) * 2.6, py + Math.sin(ta) * 2.6, 0.9, 0, TAU);
      ctx.fill();
    }
  },

  drawTail(ctx) {
    const sway = Math.sin(this.tailPhase) * 6;
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-22, -20);
    ctx.bezierCurveTo(-36, -22 + sway, -45, -38 + sway, -34, -50 + sway);
    ctx.stroke();
    ctx.strokeStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.moveTo(-37, -45 + sway);
    ctx.quadraticCurveTo(-36, -49 + sway, -34, -50 + sway);
    ctx.stroke();
  },

  drawEar(ctx, x1, y1, x2, y2, x3, y3) {
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.fill();
    const cx = (x1 + x2 + x3) / 3, cy = (y1 + y2 + y3) / 3;
    ctx.fillStyle = COLORS.earInner;
    ctx.beginPath();
    ctx.moveTo(lerp(x1, cx, 0.35), lerp(y1, cy, 0.35));
    ctx.lineTo(lerp(x2, cx, 0.35), lerp(y2, cy, 0.35));
    ctx.lineTo(lerp(x3, cx, 0.35), lerp(y3, cy, 0.35));
    ctx.closePath();
    ctx.fill();
  },

  // "?" (curious) or "..." (sad) floating up beside the head, fading out.
  drawMoodMark(ctx, hx, hy, mood) {
    const t = this.moodFace.t;
    const a = clamp(Math.min(t / 0.2, (GREET_SHOW - t) / 0.4), 0, 1);
    // Small round bubble above and in front of the head, clear of the ear, rising a bit.
    const bx = hx + 22, by = hy - 30 - Math.min(t, 1) * 4;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COLORS.outline;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(bx, by, 11, 9, 0, 0, TAU); ctx.fill(); ctx.stroke();
    // tail dots toward the head
    ctx.beginPath(); ctx.arc(bx - 9, by + 11, 2.2, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = mood === 'curious' ? '#3a6fd8' : '#6b6f7a';
    if (mood === 'curious') {
      // The body is drawn mirrored when facing left; un-mirror the text.
      ctx.translate(bx, by);
      if (this.facing < 0) ctx.scale(-1, 1);
      ctx.font = 'bold 14px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
    } else {
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(bx + i * 4.5, by + 1, 1.5, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
  },

  drawFace(ctx, hx, hy) {
    const yelling = this.state === 'yell';
    const happy = this.smugTime > 0;
    const closed = !happy && (this.blinking > 0 || this.state === 'sleep' || this.state === 'eat');
    const angry = this.angry && !yelling && this.state !== 'sleep';
    // Hunting a tab = big round pupils.
    const mood = this.moodFace && this.moodFace.kind;
    const big = this.state === 'react' || this.state === 'drag' || yelling || this.inTabPlay() || this.state === 'chase' || mood === 'curious';
    const sad = mood === 'sad' && !closed;
    const dizzy = this.dizzyTime > 0;
    const scared = this.state === 'fall' && this.fall && this.fall.t >= TUMBLE_AFTER;
    const eyeY = hy - 1;
    if (dizzy) {
      // @ @ — seeing stars
      ctx.strokeStyle = this.pal.eye;
      ctx.lineWidth = 1.4;
      for (const ex of [hx - 6, hx + 6]) {
        ctx.beginPath();
        for (let a = 0; a < TAU * 1.6; a += 0.3) {
          const r = 0.6 + a * 0.55;
          const px = ex + Math.cos(a + this.t * 6) * r, py = eyeY + Math.sin(a + this.t * 6) * r;
          if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (scared) {
      // O O — wide white eyes with tiny pupils
      for (const ex of [hx - 6, hx + 6]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.ellipse(ex, eyeY, 4.2, 4.8, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = this.pal.eye;
        ctx.beginPath(); ctx.arc(ex, eyeY, 1.6, 0, TAU); ctx.fill();
      }
    } else if (happy) {
      // ^ ^ — pleased with itself
      ctx.strokeStyle = this.pal.eye;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(hx - 6, eyeY + 1.5, 3, 1.15 * Math.PI, 1.85 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx + 6, eyeY + 1.5, 3, 1.15 * Math.PI, 1.85 * Math.PI);
      ctx.stroke();
    } else if (closed) {
      ctx.strokeStyle = this.pal.eye;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(hx - 6, eyeY, 3, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx + 6, eyeY, 3, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else {
      const r = big ? 3.4 : 2.6;
      ctx.fillStyle = this.pal.eye;
      ctx.beginPath(); ctx.ellipse(hx - 6, eyeY, r, r * 1.25, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(hx + 6, eyeY, r, r * 1.25, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hx - 5.2, eyeY - 1.2, 1, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + 6.8, eyeY - 1.2, 1, 0, TAU); ctx.fill();
    }
    if (sad) {
      // Worried brows slanting up in the middle, and a small tear.
      ctx.strokeStyle = COLORS.outline;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 10, eyeY - 5); ctx.lineTo(hx - 3, eyeY - 8);
      ctx.moveTo(hx + 10, eyeY - 5); ctx.lineTo(hx + 3, eyeY - 8);
      ctx.stroke();
      ctx.fillStyle = '#8fd3ff';
      const ty = eyeY + 4 + Math.min(this.moodFace.t, 1) * 5;
      ctx.beginPath(); ctx.ellipse(hx + 7, ty, 1.3, 2, 0, 0, TAU); ctx.fill();
    }
    if (mood === 'curious' || mood === 'sad') this.drawMoodMark(ctx, hx, hy, mood);
    ctx.fillStyle = COLORS.nose;
    ctx.beginPath();
    ctx.moveTo(hx + 1, hy + 5);
    ctx.lineTo(hx + 5, hy + 5);
    ctx.lineTo(hx + 3, hy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = COLORS.outline;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx + 3, hy + 8);
    ctx.quadraticCurveTo(hx + 3, hy + 11, hx - 0.5, hy + 11);
    ctx.moveTo(hx + 3, hy + 8);
    ctx.quadraticCurveTo(hx + 3, hy + 11, hx + 6.5, hy + 11);
    ctx.stroke();
    if (scared) {
      // screaming little mouth
      ctx.fillStyle = '#7a2f2f';
      ctx.beginPath();
      ctx.ellipse(hx + 3, hy + 10, 3, 4, 0, 0, TAU);
      ctx.fill();
    }
    if (angry) {
      // Grumpy: brows pulled down hard toward the nose.
      ctx.strokeStyle = this.pal.eye;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 10, eyeY - 6); ctx.lineTo(hx - 2.5, eyeY - 3.5);
      ctx.moveTo(hx + 10, eyeY - 6); ctx.lineTo(hx + 2.5, eyeY - 3.5);
      ctx.stroke();
    }
    if (yelling) {
      // angry brows + wide-open mouth
      ctx.strokeStyle = this.pal.eye;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 10, eyeY - 7); ctx.lineTo(hx - 3, eyeY - 4);
      ctx.moveTo(hx + 10, eyeY - 7); ctx.lineTo(hx + 3, eyeY - 4);
      ctx.stroke();
      ctx.fillStyle = '#7a2f2f';
      ctx.beginPath();
      ctx.ellipse(hx + 3, hy + 9, 4, 5.5, 0, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx + 6, hy + 5); ctx.lineTo(hx + 17, hy + 3);
    ctx.moveTo(hx + 6, hy + 8); ctx.lineTo(hx + 17, hy + 9);
    ctx.stroke();
  },

  // tilt rotates the head around its center (negative = look up).
  drawHead(ctx, hx, hy, r, tilt) {
    if (tilt) {
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(tilt);
      ctx.translate(-hx, -hy);
    }
    this.drawEar(ctx, hx - 11, hy - 6, hx - 7, hy - 20, hx + 1, hy - 8);
    this.drawEar(ctx, hx + 3, hy - 8, hx + 11, hy - 20, hx + 15, hy - 6);
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, TAU);
    ctx.fill();
    this.drawEar(ctx, hx - 11, hy - 6, hx - 7, hy - 20, hx + 1, hy - 8);
    this.drawEar(ctx, hx + 3, hy - 8, hx + 11, hy - 20, hx + 15, hy - 6);
    this.drawFace(ctx, hx, hy);
    if (tilt) ctx.restore();
  },

  // Standing / walking. opts.arm = paw position (local) to raise the near front leg to.
  drawStand(ctx, opts) {
    const arm = opts && opts.arm;
    const chasing = this.state === 'chase' && this.chase;
    const moving = this.state === 'walk' || this.state === 'trek' || this.state === 'toBowl' ||
      this.state === 'tabWalk' || this.state === 'tabHold' ||
      (chasing && this.chase.wiggle === 0);
    const wp = this.walkPhase;
    const breathe = Math.sin(this.breathePhase) * 0.8;
    let bob = 0;
    if (moving) bob = -Math.abs(Math.sin(wp)) * 2;
    const stretch = (this.state === 'hop' || this.state === 'fall') ? 4 : 0;

    ctx.save();
    ctx.translate(0, bob);
    // Ready to pounce: a little butt wiggle before the swipe (or the leap at the cursor).
    if ((this.state === 'tabIdle' && this.tab) || (chasing && this.chase.wiggle > 0)) {
      ctx.translate(20, 0);
      ctx.rotate(Math.sin(this.t * 24) * 0.018);
      ctx.translate(-20, 0);
    }

    this.drawTail(ctx);

    const legW = 7;
    const far = this.pal.furDark;
    const near = this.pal.fur;
    const hipY = -12 + stretch;
    this.drawLeg(ctx, 15, hipY, moving ? Math.sin(wp + Math.PI) * 5 : 0, far, legW);
    this.drawLeg(ctx, -11, hipY, moving ? Math.sin(wp) * 5 : 0, far, legW);

    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(-2, -20, 25, 16 + breathe, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.pal.belly;
    ctx.beginPath();
    ctx.ellipse(2, -14, 15, 9, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-14, -32); ctx.quadraticCurveTo(-10, -28, -12, -24);
    ctx.moveTo(-4, -34); ctx.quadraticCurveTo(0, -30, -2, -26);
    ctx.stroke();

    if (!arm) this.drawLeg(ctx, 13, hipY, moving ? Math.sin(wp) * 5 : 0, near, legW);
    this.drawLeg(ctx, -13, hipY, moving ? Math.sin(wp + Math.PI) * 5 : 0, near, legW);

    // Look toward the paw when reaching; head down in the bowl when eating (bobbing
    // as it chews, or quick little laps for water).
    let tilt = 0;
    if (arm) tilt = clamp(Math.atan2(arm.y - -37, Math.max(8, arm.x - 21)) * 0.45, -0.45, 0.35);
    if (opts && opts.eating) {
      const water = this.meal && this.meal.bowl.kind === 'water';
      const bob = water ? Math.abs(Math.sin(this.t * 14)) * 1.5 : Math.abs(Math.sin(this.t * 7)) * 2.5;
      this.drawHead(ctx, 28, -17 + bob, 15, 0.42);
    } else {
      this.drawHead(ctx, 21, -37, 16, tilt);
    }

    if (arm) this.drawArm(ctx, SWAT_SHOULDER.x, SWAT_SHOULDER.y, arm.x, arm.y, near);

    ctx.restore();
  },

  // Reared up on its hind legs, pawing at the cursor above it with one paw (the other
  // tucked to the chest) or both, in quick alternating swipes.
  drawReachUp(ctx) {
    const r = this.chase.reach;
    // Cursor in local units (facing right, feet at 0,0).
    const tx = (this.cursor.x - this.x) / (this.facing * this.scale);
    const ty = (this.cursor.y - this.y) / this.scale;
    const hip = { x: 0, y: -10 };
    // Lean the body from upright (0) toward the cursor, a bit more at the start.
    const rise = easeOut(clamp(r.t / 0.18, 0, 1));
    // Always a little forward, so the paws come up in front of the face, not through it.
    const lean = clamp(Math.atan2(tx - hip.x, -(ty - hip.y)), 0.22, 0.85) * rise + 0.55 * (1 - rise);
    const rot = (px, py) => {
      const dx = px - hip.x, dy = py - hip.y;
      return { x: hip.x + dx * Math.cos(lean) - dy * Math.sin(lean), y: hip.y + dx * Math.sin(lean) + dy * Math.cos(lean) };
    };
    const sway = Math.sin(this.tailPhase * 1.6) * 5;

    // Tail lashing along the ground behind it (excited).
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, -8);
    ctx.bezierCurveTo(-26, -4, -36, -6 + sway, -42, -16 + sway);
    ctx.stroke();
    ctx.strokeStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.moveTo(-40, -12 + sway);
    ctx.quadraticCurveTo(-41, -14 + sway, -42, -16 + sway);
    ctx.stroke();

    // A swiping paw: shoulder toward the cursor, in and out, never past arm's length.
    const swipe = (shoulder, phase) => {
      const dx = tx - shoulder.x, dy = ty - shoulder.y;
      const len = Math.hypot(dx, dy) || 1;
      // Stops short of the cursor: it swipes at it, never covers it.
      const ext = Math.max(0, Math.min(len - REACH_GAP, REACH_ARM_LEN)) * (0.72 + 0.28 * Math.sin(r.t * 15 + phase)) * rise;
      // Swipes sweep a little sideways too, like batting at a fly.
      const side = Math.sin(r.t * 15 + phase + 1.2) * 5;
      return { x: shoulder.x + dx / len * ext - dy / len * side, y: shoulder.y + dy / len * ext + dx / len * side };
    };
    const farShoulder = rot(6, -41), nearShoulder = rot(11, -40);

    // Far front leg: tucked against the chest when only one paw reaches (a second
    // reaching paw is drawn after the body so it doesn't vanish behind the head).
    if (r.paws !== 2) {
      const tuck = rot(8, -33);
      ctx.strokeStyle = this.pal.furDark;
      ctx.lineWidth = ARM_WIDTH;
      ctx.beginPath();
      ctx.moveTo(farShoulder.x, farShoulder.y);
      ctx.quadraticCurveTo(farShoulder.x + 8, farShoulder.y + 4, tuck.x, tuck.y);
      ctx.stroke();
    }

    // Hind feet planted, haunches on the ground.
    ctx.fillStyle = this.pal.furLight;
    ctx.beginPath(); ctx.ellipse(-9, -1, 6, 2.6, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8, -1, 6, 2.6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(-2, -11, 15, 10, 0, 0, TAU);
    ctx.fill();

    // Upright body, belly showing, leaning toward the cursor.
    ctx.save();
    ctx.translate(hip.x, hip.y);
    ctx.rotate(lean);
    ctx.translate(-hip.x, -hip.y);
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(1, -29, 13, 21, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.pal.belly;
    ctx.beginPath();
    ctx.ellipse(6, -27, 6.5, 14, 0.1, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, -36); ctx.quadraticCurveTo(-7, -33, -9, -29);
    ctx.moveTo(-12, -26); ctx.quadraticCurveTo(-8, -23, -10, -19);
    ctx.stroke();
    // Head on top, turned back up toward the cursor.
    ctx.restore();

    // Second reaching paw: over the body but under the head, so it never covers the face.
    if (r.paws === 2) {
      const q = swipe(farShoulder, Math.PI);
      this.drawArm(ctx, farShoulder.x, farShoulder.y, q.x, q.y, this.pal.furDark);
    }

    // Head tipped back behind the shoulders, looking up at the cursor.
    ctx.save();
    ctx.translate(hip.x, hip.y);
    ctx.rotate(lean);
    ctx.translate(-hip.x, -hip.y);
    const look = clamp(Math.atan2(ty - -60, Math.max(6, tx - 6)) * 0.35, -0.5, 0.2) - lean * 0.7;
    this.drawHead(ctx, -3, -55, 15, look);
    ctx.restore();
    // Near front leg swiping, drawn over everything.
    const p = swipe(nearShoulder, 0);
    this.drawArm(ctx, nearShoulder.x, nearShoulder.y, p.x, p.y, this.pal.fur);
  },

  // Lying on a window's top edge, peering down and dangling a paw over it to bat at a
  // tab just below the ledge.
  drawLedgeReach(ctx) {
    const breathe = Math.sin(this.breathePhase) * 0.6;
    const sway = Math.sin(this.tailPhase) * 4;
    const arm = this.pawLocal(DANGLE_SHOULDER);

    // Tail lying along the ledge, tip flicking (it is hunting).
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-22, -6);
    ctx.quadraticCurveTo(-38, -2, -44, -10 + sway);
    ctx.stroke();
    ctx.strokeStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.moveTo(-42, -7 + sway * 0.8);
    ctx.quadraticCurveTo(-43, -9 + sway, -44, -10 + sway);
    ctx.stroke();

    // Far front paw tucked on the ledge.
    ctx.fillStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.ellipse(22, -2.5, 6, 3, 0, 0, TAU);
    ctx.fill();

    // Loaf body, rump up a touch.
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(-3, -11 + breathe * 0.3, 24, 11 + breathe * 0.4, -0.05, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-14, -21); ctx.quadraticCurveTo(-11, -17, -13, -13);
    ctx.moveTo(-4, -22); ctx.quadraticCurveTo(-1, -18, -3, -14);
    ctx.stroke();

    // Head low and forward, looking down at the paw.
    const look = arm ? clamp(Math.atan2(arm.y + 18, Math.max(6, arm.x - 18)) * 0.35, 0, 0.45) : 0.3;
    this.drawHead(ctx, 19, -18, 14, look);

    if (arm) this.drawArm(ctx, DANGLE_SHOULDER.x, DANGLE_SHOULDER.y, arm.x, arm.y, this.pal.fur);
  },

  // Climbing a vertical edge, seen from the side: the wall is at x = 0 on the left,
  // belly and all four paws on the wall, back and tail away from it, head up and turned
  // toward the wall. Limbs move in diagonal pairs like a real climbing cat. y = 0 is the
  // hind paws; the right-hand wall is the mirror image (see draw()).
  drawClimb(ctx) {
    const c = this.climb;
    const ph = this.climbPhase;
    const moving = c && !c.enter && c.pause <= 0;
    const down = c && c.dir > 0;
    const stepA = Math.sin(ph) * 4.5;
    const stepB = Math.sin(ph + Math.PI) * 4.5;
    const bob = moving ? -Math.abs(Math.sin(ph)) * 1.4 : 0;
    const breathe = Math.sin(this.breathePhase) * 0.5;
    const sway = Math.sin(this.tailPhase) * 5;

    ctx.save();
    ctx.translate(0, bob);

    // Tail hangs down from the rump, swinging.
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(17, -6);
    ctx.bezierCurveTo(24 + sway * 0.3, 2, 18 + sway, 12, 24 + sway, 22);
    ctx.stroke();
    ctx.strokeStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.moveTo(22 + sway * 0.9, 17);
    ctx.quadraticCurveTo(23 + sway, 20, 24 + sway, 22);
    ctx.stroke();

    // Far limbs (darker, behind the body): front arm up along the wall, hind leg low.
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(9, -38);
    ctx.quadraticCurveTo(1, -48, 2, -63 + stepB);   // far front
    ctx.moveTo(13, -11);
    ctx.quadraticCurveTo(6, -10, 2, -6 + stepA);    // far hind
    ctx.stroke();

    // Body: upright, top leaning into the wall, belly against it, back rounded away.
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(14, -24 + breathe * 0.3, 10.5, 19.5, -0.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.pal.belly;
    ctx.beginPath();
    ctx.ellipse(7, -22, 3.8, 11.5, -0.1, 0, TAU);
    ctx.fill();
    // Back stripes on the outer side.
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(22, -33); ctx.quadraticCurveTo(18.5, -30, 19.5, -26);
    ctx.moveTo(23.5, -21); ctx.quadraticCurveTo(19.5, -18, 20.5, -14);
    ctx.stroke();

    // Near limbs (in front): near front pairs with far hind, near hind with far front.
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(10, -34);
    ctx.quadraticCurveTo(0, -50, 2, -69 + stepA);   // near front
    ctx.moveTo(15, -9);
    ctx.quadraticCurveTo(8, -4, 2, 0 + stepB);      // near hind
    ctx.stroke();

    // Head on top, a little off the wall, turned toward it (mirrored head) and looking
    // where it goes: up while climbing up, down while climbing down, around on a pause.
    let look = down ? 0.5 : -0.4;
    if (c && c.pause > 0) look = Math.sin(this.t * 2.2) * 0.5 - 0.1;
    ctx.save();
    ctx.translate(18, -48);
    ctx.scale(-1, 1);
    this.drawHead(ctx, 0, 0, 13, look);
    ctx.restore();

    // Paws gripping the wall, drawn last so the front ones show beside the head.
    ctx.fillStyle = this.pal.furDark;
    ctx.beginPath(); ctx.ellipse(2, -63 + stepB, 2.6, 3.4, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(2, -6 + stepA, 2.6, 3.4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = this.pal.furLight;
    ctx.beginPath(); ctx.ellipse(2, -69 + stepA, 2.8, 3.6, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(2, 0 + stepB, 2.8, 3.6, 0, 0, TAU); ctx.fill();

    ctx.restore();
  },

  // Climbing on the screen itself, seen from behind: back of the head with its ears,
  // all four legs splayed onto the glass, stripes across the back, tail hanging down.
  // Diagonal limb pairs step in the direction it climbs; the body leans into sideways
  // moves, and on a pause it glances over a shoulder. y = 0 is the hind paws.
  // pose = this.wall while climbing, or this.scratching while sharpening its claws
  // (same view: standing up against the glass, stepAmp/hindStill change the strokes).
  drawBackClimb(ctx, pose) {
    const w = pose === undefined ? this.wall : pose;
    const ph = this.climbPhase;
    const moving = w && w.pause <= 0 && (w.vx || w.vy);
    const speed = w ? Math.hypot(w.vx, w.vy) || 1 : 1;
    const ux = w && moving ? w.vx / speed : 0, uy = w && moving ? w.vy / speed : -1;
    const amp = (w && w.stepAmp) || 4.5;
    const stepA = moving ? Math.sin(ph) * amp : 0;
    const stepB = moving ? Math.sin(ph + Math.PI) * amp : 0;
    const hindA = w && w.hindStill ? 0 : stepA, hindB = w && w.hindStill ? 0 : stepB;
    const lean = w ? clamp(w.vx / 160, -0.22, 0.22) : 0;
    const breathe = Math.sin(this.breathePhase) * 0.5;
    const sway = Math.sin(this.tailPhase) * 6;
    const look = w ? w.look : 0;

    ctx.save();
    ctx.translate(0, -26);
    ctx.rotate(lean);
    ctx.translate(0, 26);

    // Tail hangs down from the rump, swishing.
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.bezierCurveTo(sway * 0.4, 4, -sway * 0.6, 14, sway, 26);
    ctx.stroke();
    ctx.strokeStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.moveTo(sway * 0.85, 21);
    ctx.quadraticCurveTo(sway * 0.95, 24, sway, 26);
    ctx.stroke();

    // Limb ends, pushed along the climbing direction by their step.
    const paw = (bx, by, step) => ({ x: bx + ux * step, y: by + uy * step });
    const fl = paw(-22, -57, stepA), fr = paw(22, -57, stepB);
    // Slipping: arms stretched up, claws dug in, the whole body shaking a little.
    const slipping = w && w.slip;
    if (slipping) {
      fl.y = fr.y = -62;
      ctx.translate(Math.sin(this.t * 60) * 0.8, 0);
    }
    // Chasing the cursor on the wall: the paw on its side lets go and swipes at it.
    if (w && w.reachAim) {
      const p = w.reachAim.x >= 0 ? fr : fl;
      const sx = w.reachAim.x >= 0 ? 9 : -9, sy = -38;
      const dx = w.reachAim.x - sx, dy = w.reachAim.y - sy;
      const len = Math.hypot(dx, dy) || 1;
      const ext = Math.max(0, Math.min(len - REACH_GAP, 44)) * (0.7 + 0.3 * Math.sin(this.t * 16));
      p.x = sx + dx / len * ext;
      p.y = sy + dy / len * ext;
    }
    const hl = paw(-18, -1, hindB), hr = paw(18, -1, hindA);

    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    // hind legs splayed out and down
    ctx.moveTo(-8, -14); ctx.quadraticCurveTo(-17, -12, hl.x, hl.y);
    ctx.moveTo(8, -14); ctx.quadraticCurveTo(17, -12, hr.x, hr.y);
    // front legs reaching up and out
    ctx.moveTo(-9, -38); ctx.quadraticCurveTo(-20, -42, fl.x, fl.y);
    ctx.moveTo(9, -38); ctx.quadraticCurveTo(20, -42, fr.x, fr.y);
    ctx.stroke();

    // Body from behind.
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(0, -26 + breathe * 0.3, 13.5, 19, 0, 0, TAU);
    ctx.fill();
    // Haunches.
    ctx.beginPath();
    ctx.ellipse(-7, -13, 7.5, 7, 0, 0, TAU);
    ctx.ellipse(7, -13, 7.5, 7, 0, 0, TAU);
    ctx.fill();
    // Tabby bands curving around the flanks (staggered, like real fur, not ribs).
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-12, -33); ctx.quadraticCurveTo(-8, -36, -4, -35);
    ctx.moveTo(12, -30); ctx.quadraticCurveTo(8, -33, 4, -32);
    ctx.moveTo(-12.5, -23); ctx.quadraticCurveTo(-8, -26, -3, -25);
    ctx.moveTo(12.5, -20); ctx.quadraticCurveTo(8, -23, 3, -22);
    ctx.stroke();

    // Paws on the glass.
    ctx.fillStyle = this.pal.furLight;
    for (const p of [fl, fr, hl, hr]) {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 3.6, 3.2, 0, 0, TAU);
      ctx.fill();
    }

    // Back of the head: ears with their backs to us, whiskers poking out the sides.
    const hx = look * 3, hy = -49;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(look * 0.25);
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.moveTo(-12, -5); ctx.lineTo(-9, -20); ctx.lineTo(-1, -9); ctx.closePath();
    ctx.moveTo(12, -5); ctx.lineTo(9, -20); ctx.lineTo(1, -9); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = this.pal.furDark;
    ctx.beginPath();
    ctx.moveTo(-10.5, -8); ctx.lineTo(-8.8, -16.5); ctx.lineTo(-4, -10); ctx.closePath();
    ctx.moveTo(10.5, -8); ctx.lineTo(8.8, -16.5); ctx.lineTo(4, -10); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-10, 4); ctx.lineTo(-19, 2);
    ctx.moveTo(-10, 6); ctx.lineTo(-19, 7);
    ctx.moveTo(10, 4); ctx.lineTo(19, 2);
    ctx.moveTo(10, 6); ctx.lineTo(19, 7);
    ctx.stroke();
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, TAU);
    ctx.fill();
    // Back-of-head stripes.
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-4, -10); ctx.quadraticCurveTo(-3, -6, -4.5, -2);
    ctx.moveTo(0, -12); ctx.lineTo(0, -4);
    ctx.moveTo(4, -10); ctx.quadraticCurveTo(3, -6, 4.5, -2);
    ctx.stroke();
    // Glancing over a shoulder: one eye and the cheek show.
    if (Math.abs(look) > 0.35) {
      const sx = Math.sign(look);
      ctx.fillStyle = this.pal.eye;
      ctx.beginPath();
      ctx.ellipse(sx * 9.5, 1, 1.6, 2.4, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();
  },

  drawSit(ctx) {
    const breathe = Math.sin(this.breathePhase) * 0.7;
    const sway = Math.sin(this.tailPhase) * 3;
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-16, -6);
    ctx.quadraticCurveTo(-2, 2 + sway, 14, -2 + sway);
    ctx.stroke();
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(-8, -14, 15, 13, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(7, -20 + breathe * 0.5, 12, 17, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.pal.belly;
    ctx.beginPath();
    ctx.ellipse(9, -16, 7, 11, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, -12); ctx.lineTo(8, 0);
    ctx.moveTo(14, -12); ctx.lineTo(14, 0);
    ctx.stroke();
    ctx.fillStyle = this.pal.furLight;
    ctx.beginPath(); ctx.ellipse(8, 0, 4, 2.5, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, 0, 4, 2.5, 0, 0, TAU); ctx.fill();
    this.drawHead(ctx, 11, -40, 14);
  },

  drawSleep(ctx) {
    const breathe = Math.sin(this.breathePhase * 0.6) * 1.2;
    ctx.strokeStyle = this.pal.fur;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-20, -8);
    ctx.quadraticCurveTo(-4, -2, 16, -6);
    ctx.stroke();
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(-2, -12 + breathe * 0.3, 26, 12 + breathe, 0, 0, TAU);
    ctx.fill();
    this.drawHead(ctx, 16, -20, 13);
  },

  // Picked up by the scruff: dangling legs and tail.
  drawHeld(ctx) {
    const sway = Math.sin(this.t * 5) * 4;
    ctx.strokeStyle = this.pal.furDark;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-5, 24); ctx.quadraticCurveTo(-5 + sway, 34, -3 + sway, 42);
    ctx.moveTo(6, 24); ctx.quadraticCurveTo(6 + sway, 34, 8 + sway, 42);
    ctx.stroke();
    ctx.strokeStyle = this.pal.fur;
    ctx.beginPath();
    ctx.moveTo(-9, 18);
    ctx.quadraticCurveTo(-16 + sway, 32, -10 + sway, 44);
    ctx.stroke();
    ctx.fillStyle = this.pal.fur;
    ctx.beginPath();
    ctx.ellipse(0, 14, 12, 16, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.pal.belly;
    ctx.beginPath();
    ctx.ellipse(0, 16, 7, 10, 0, 0, TAU);
    ctx.fill();
    this.drawHead(ctx, 0, -10, 12);
  },

  drawParticles(ctx) {
    for (const p of this.particles) {
      const a = clamp(1 - p.life / p.maxLife, 0, 1);
      if (p.type === 'heart') this.drawHeart(ctx, p.x, p.y, p.size, a);
      else if (p.type === 'tap') this.drawTap(ctx, p, a);
      else if (p.type === 'poof') this.drawPoof(ctx, p, a);
      else this.drawZzz(ctx, p.x, p.y, p.size, a);
    }
  },

  drawHeart(ctx, x, y, s, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = COLORS.heart;
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x + s * 0.5, y - s * 0.15, x + s * 0.9, y + s * 0.3, x, y + s * 0.9);
    ctx.bezierCurveTo(x - s * 0.9, y + s * 0.3, x - s * 0.5, y - s * 0.15, x, y + s * 0.35);
    ctx.fill();
    ctx.restore();
  },

  // Paw impact: a quick ring plus three little lines.
  drawTap(ctx, p, alpha) {
    const k = p.life / p.maxLife;
    const r = (4 + k * p.size) * this.scale;
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.strokeStyle = COLORS.tap;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.55, 0, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i - 1) * 0.7;
      const r0 = r + 3, r1 = r + 8;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0 * 0.7);
      ctx.lineTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1 * 0.7);
      ctx.stroke();
    }
    ctx.restore();
  },

  // Dust cloud where a tab got swatted away.
  drawPoof(ctx, p, alpha) {
    const k = p.life / p.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = COLORS.dust;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.6 + k * 0.9), 0, TAU);
    ctx.fill();
    ctx.restore();
  },

  drawZzz(ctx, x, y, s, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = COLORS.zzz;
    ctx.font = 'bold ' + Math.round(s) + 'px sans-serif';
    ctx.fillText('z', x, y);
    ctx.restore();
  },
});
