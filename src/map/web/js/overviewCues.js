// overviewCues.js -- the small drawing cues that keep the overview calm (#29). Pure constants plus one draw call; render.js uses them.
//
// SPICE_RING: the width of the ring round a live spice field (the bubbling countdown ring and the bloom ring), lighter than the first version (2.4).
// FOLD_STACK: a folded "+N" marker wears the picture of the largest kind it holds, so on its own it looks like an ordinary marker of that kind. Two thin outlines behind the
// picture, stepped down and to the left (the +N plate hangs off the top right), say "this is a stack". Fixed size in screen pixels.
export const SPICE_RING = Object.freeze({ width: 1.8 });
export const FOLD_STACK = Object.freeze({ steps: 2, offset: 3, share: 0.42, dark: 5, light: 1.6, fade: 0.55 });

// Draw the stack behind a marker of `size` pixels at (sx, sy). `S` carries the skin's `base` (dark) and `accent` (light) colours. The caller's globalAlpha is the group's own
// (dimmed when it is not in the spotlight) and is left as found. Returns true when something was drawn.
export function drawFoldStack(ctx, sx, sy, size, S) {
  if (!(size > 0)) return false;
  const keep = ctx.globalAlpha;
  ctx.save();
  for (let k = FOLD_STACK.steps; k >= 1; k -= 1) {
    const x = sx - FOLD_STACK.offset * k;
    const y = sy + FOLD_STACK.offset * k;
    const r = size * FOLD_STACK.share;
    ctx.globalAlpha = keep * (k === FOLD_STACK.steps ? FOLD_STACK.fade * 0.7 : FOLD_STACK.fade);
    ctx.lineWidth = FOLD_STACK.dark; ctx.strokeStyle = S.base; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = FOLD_STACK.light; ctx.strokeStyle = S.accent; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = keep;
  return true;
}
