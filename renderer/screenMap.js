// screenMap.js — the monitors inside the overlay (overlay-local coords).
// Answers "where is the floor here?" and "is this a real screen edge to climb?" per
// monitor, so the cat behaves on a multi-monitor desktop like on one screen.

const FLOOR_GAP = 6; // the floor sits this far above the work area's bottom (taskbar line)

class ScreenMap {
  constructor() {
    this.W = 800;
    this.H = 600;
    this.displays = [];
  }

  setSize(W, H) { this.W = W; this.H = H; }

  setDisplays(list) { this.displays = Array.isArray(list) ? list : []; }

  // Fallback when main has not sent monitors yet (and in preview.html): the whole canvas.
  wholeCanvas() {
    return { x: 0, y: 0, width: this.W, height: this.H, workX: 0, workY: 0, workWidth: this.W, workHeight: this.H };
  }

  // Monitor containing x (and y when given); else the nearest one horizontally.
  displayAt(x, y) {
    if (!this.displays.length) return this.wholeCanvas();
    let best = null, bestD = Infinity;
    for (const d of this.displays) {
      const inX = x >= d.x && x < d.x + d.width;
      const inY = y == null || (y >= d.y && y < d.y + d.height);
      if (inX && inY) return d;
      const dx = x < d.x ? d.x - x : (x >= d.x + d.width ? x - (d.x + d.width) : 0);
      if (dx < bestD) { bestD = dx; best = d; }
    }
    return best;
  }

  floorAt(x) {
    const d = this.displayAt(x);
    return d.workY + d.workHeight - FLOOR_GAP;
  }

  // Walkable floor of the monitor under x.
  floorRange(x) {
    const d = this.displayAt(x);
    return { x0: d.workX, x1: d.workX + d.workWidth };
  }

  // x of the screen edge on `side` (-1 left, 1 right) of the monitor under (x, y), or
  // null when another monitor continues there (a seam between monitors is no wall).
  wallAt(side, x, y) {
    const d = this.displayAt(x, y);
    const edge = side < 0 ? d.x : d.x + d.width;
    const probe = edge + side * 2;
    for (const o of this.displays) {
      if (o === d) continue;
      if (probe >= o.x && probe < o.x + o.width && y >= o.y && y < o.y + o.height) return null;
    }
    return edge;
  }

  // Vertical climbing range on a screen edge of the monitor under x.
  wallRange(x, topGap) {
    const d = this.displayAt(x);
    return { yMin: d.workY + topGap, yMax: d.workY + d.workHeight - FLOOR_GAP };
  }
}
