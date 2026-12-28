// stormArrow.js -- the heading arrow of a storm (#133): a small arrow on the storm's marker, in the direction the game reports as the storm's heading (degrees, 0 = east, the same
// angle the cloud is laid along; the chart is not flipped, so the angle on the screen is the angle reported). It is drawn by render.js above the cloud and the marks, is a fixed size in
// screen pixels at every zoom, is part of the drawing only (it is never a pointer target: hover and click still pick the storm), and carries no text. Pure geometry plus one draw call.
export const ARROW = Object.freeze({
  gap: 13, // pixels from the marker's centre to the tail (clear of the picture)
  length: 24, // the shaft
  barb: 8, // each barb of the head
  barbDeg: 28, // how far each barb opens from the shaft
  width: 2.5, // the light line; the dark outline under it is wider
  outline: 5.5,
  light: "#fff8e1",
  dark: "rgba(18,14,8,.8)"
});

export const headingOk = (h) => typeof h === "number" && Number.isFinite(h);

// The points of the arrow for a marker at (sx, sy) on the screen and a heading in degrees.
export function arrowPoints(sx, sy, headingDeg) {
  const a = (headingDeg * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const tail = [sx + ux * ARROW.gap, sy + uy * ARROW.gap];
  const tip = [sx + ux * (ARROW.gap + ARROW.length), sy + uy * (ARROW.gap + ARROW.length)];
  const b = (Math.PI * ARROW.barbDeg) / 180;
  const barb = (sign) => [tip[0] + ARROW.barb * Math.cos(a + Math.PI + sign * b), tip[1] + ARROW.barb * Math.sin(a + Math.PI + sign * b)];
  return { tail, tip, left: barb(-1), right: barb(1) };
}

// Draw it (a dark outline, then the light line over it, so it reads on every skin and in both themes). Returns false, and draws nothing, when the storm has no reported heading.
export function drawStormArrow(ctx, sx, sy, headingDeg) {
  if (!headingOk(headingDeg)) return false;
  const p = arrowPoints(sx, sy, headingDeg);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [style, width] of [[ARROW.dark, ARROW.outline], [ARROW.light, ARROW.width]]) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(p.tail[0], p.tail[1]);
    ctx.lineTo(p.tip[0], p.tip[1]);
    ctx.moveTo(p.left[0], p.left[1]);
    ctx.lineTo(p.tip[0], p.tip[1]);
    ctx.lineTo(p.right[0], p.right[1]);
    ctx.stroke();
  }
  ctx.restore();
  return true;
}
