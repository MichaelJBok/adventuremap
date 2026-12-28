// Works out which tracks follow a trail, and how far places are from it. Used by Skåneleden mode in app.js.
// Loaded before app.js, and free of map code.
const TRAIL_NEAR_M = 30;  // GPS error plus the simplified lines: tracks really on the trail lie about 3-15 m from it
const TRAIL_MIN_M = 300;  // in one go, so crossing the trail, however often, doesn't count
const TRAIL_GAP_M = 60;   // a stray this short doesn't end a stretch
const TRAIL_STEP_M = 20;

// Metres on a flat map, accurate to about 1% across Skåne.
const flat = ([lon, lat]) => [lon * 111320 * Math.cos(56 * Math.PI / 180), lat * 111320];

// An index of routes ({ name, lines }) that finds the nearest one within `reach` metres of a flat point.
function trailIndex(routes, reach) {
  const size = Math.max(reach, 100);
  const cells = new Map();
  const key = (x, y) => x * 1e6 + y;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { name, lines } of routes) {
    for (const line of lines) {
      const pts = line.map(flat);
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        const x0 = Math.min(ax, bx) - reach, x1 = Math.max(ax, bx) + reach;
        const y0 = Math.min(ay, by) - reach, y1 = Math.max(ay, by) + reach;
        box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0);
        box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1);
        const segment = { ax, ay, dx: bx - ax, dy: by - ay, name };
        for (let x = Math.floor(x0 / size); x <= Math.floor(x1 / size); x++) {
          for (let y = Math.floor(y0 / size); y <= Math.floor(y1 / size); y++) {
            const cell = cells.get(key(x, y));
            if (cell) cell.push(segment); else cells.set(key(x, y), [segment]);
          }
        }
      }
    }
  }
  return {
    box,
    nearest(x, y) {
      let best = null;
      for (const s of cells.get(key(Math.floor(x / size), Math.floor(y / size))) ?? []) {
        const squared = s.dx * s.dx + s.dy * s.dy;
        const f = squared ? Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (y - s.ay) * s.dy) / squared)) : 0;
        const m = Math.hypot(x - s.ax - f * s.dx, y - s.ay - f * s.dy);
        if (m <= reach && (!best || m < best.m)) best = { m, name: s.name };
      }
      return best;
    },
  };
}

// The longest stretch, in metres, that a track's lines follow the trail in one go. `index` has a reach of TRAIL_NEAR_M.
function longestOnTrail(lines, index) {
  let longest = 0;
  for (const line of lines) {
    const pts = line.map(flat);
    // Most tracks are nowhere near, so check their outline first.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x1 < index.box[0] || y1 < index.box[1] || x0 > index.box[2] || y0 > index.box[3]) continue;
    let on = 0, off = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const length = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.round(length / TRAIL_STEP_M));
      for (let s = 0; s < steps; s++) {
        const f = (s + 0.5) / steps;
        if (index.nearest(ax + (bx - ax) * f, ay + (by - ay) * f)) {
          on += length / steps;
          off = 0;
          longest = Math.max(longest, on);
        } else if ((off += length / steps) > TRAIL_GAP_M) on = 0;
      }
    }
  }
  return longest;
}
