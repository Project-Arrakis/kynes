// trails.js -- how much of a worm's path is shown, and how strongly.
// Pure: no DOM, no canvas. The renderer draws what this returns.

export const TRAIL_MAX_AGE_MS = 150000; // about two and a half minutes of path behind a worm
export const TRAIL_MAX_POINTS = 40; // and never more than this many points
export const TRAIL_DIM = 0.3; // strength of the other trails while one worm is picked

// pts: [[t, x, y], ...] oldest first. Returns [{ x, y, k }] oldest first, k = freshness in (0, 1], newest = 1.
// With a finite maxAgeMs, k falls with age and points older than the limit are dropped.
// With an unlimited age (an object followed on purpose), k only ramps along the path.
export function fadeTrail(pts, { maxAgeMs = TRAIL_MAX_AGE_MS, maxPoints = TRAIL_MAX_POINTS } = {}) {
  if (!Array.isArray(pts) || pts.length === 0) return [];
  const head = pts[pts.length - 1][0];
  const aged = Number.isFinite(maxAgeMs) && maxAgeMs > 0;
  const kept = [];
  for (let i = pts.length - 1; i >= 0 && kept.length < maxPoints; i -= 1) {
    const age = head - pts[i][0];
    if (aged && age > maxAgeMs) break;
    kept.push({ x: pts[i][1], y: pts[i][2], age });
  }
  kept.reverse();
  const n = kept.length;
  return kept.map((p, i) => ({ x: p.x, y: p.y, k: aged ? Math.max(0.02, 1 - p.age / maxAgeMs) : (i + 1) / n }));
}

const SAME_PX = 1; // positions this close on screen count as one when the direction of the path is measured

// A smooth path through screen points [[x, y], ...] (#327): one cubic piece for each step, so every piece keeps its own
// strength and width. Returns [[c1x, c1y, c2x, c2y], ...], the two handles of the piece from point i to point i + 1.
// The path passes through every point. At a point it runs halfway between the way in and the way out, and its handles
// are a third of the shorter step beside it at most, shorter the sharper the turn: a piece never leaves its own two ends
// behind, so there is no loop and no overshoot, a doubling back stays a point and a long jump stays nearly straight. The
// ends have no handle: nothing is drawn past the newest position.
export function smoothTrail(pts) {
  const n = pts.length;
  if (n < 2) return [];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= SAME_PX;
  const before = new Array(n); // the last position before i that is somewhere else
  const after = new Array(n); // and the first one after it
  for (let i = 1; i < n; i += 1) before[i] = near(pts[i], pts[i - 1]) ? before[i - 1] : pts[i - 1];
  for (let i = n - 2; i >= 0; i -= 1) after[i] = near(pts[i], pts[i + 1]) ? after[i + 1] : pts[i + 1];
  const handle = pts.map((p, i) => {
    const a = before[i];
    const b = after[i];
    if (!a || !b) return [0, 0];
    const inLen = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const outLen = Math.hypot(b[0] - p[0], b[1] - p[1]);
    if (!inLen || !outLen) return [0, 0]; // tiny steps can lead back to this very spot: no direction, and 0/0 would drop the piece
    const reach = Math.min(inLen, outLen) / 6;
    return [((p[0] - a[0]) / inLen + (b[0] - p[0]) / outLen) * reach, ((p[1] - a[1]) / inLen + (b[1] - p[1]) / outLen) * reach];
  });
  return pts.slice(1).map((q, i) => {
    const p = pts[i];
    const max = Math.hypot(q[0] - p[0], q[1] - p[1]) / 3; // a step shorter than the handles beside it (a repeated position) cuts them to its own size
    const cut = ([x, y]) => { const l = Math.hypot(x, y); return l > max ? [(x * max) / l, (y * max) / l] : [x, y]; };
    const [ax, ay] = cut(handle[i]);
    const [bx, by] = cut(handle[i + 1]);
    return [p[0] + ax, p[1] + ay, q[0] - bx, q[1] - by];
  });
}

// The stroke for the piece of path ending at a point of freshness k. Thin and faint; the head of the path is the strongest.
// focus: "on" (this worm is the picked one), "off" (another worm is picked), or "none".
export function trailStroke(k, { worm = true, focus = "none" } = {}) {
  const base = worm ? 0.5 : 0.4;
  let alpha = base * k * k;
  let width = worm ? 1.3 : 1;
  if (focus === "off") alpha *= TRAIL_DIM;
  else if (focus === "on") { alpha = Math.min(0.9, alpha * 1.6 + 0.1 * k); width += 0.8; }
  return { alpha, width };
}
