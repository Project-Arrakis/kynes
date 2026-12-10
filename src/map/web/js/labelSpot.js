// Where a live name ("Sandworm", a storm) goes beside its mark, apart from the page so a test can drive it.
//
// The name is drawn after the sector plates, so a plate can never hide it; this only chooses the spot that covers the fewest sector
// plates and never lands on another label. Spots are tried below, above, to the right, then to the left of the mark.

const area = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

// pickLabelSpot({ w, h, sx, sy, r, labels, plates, bounds }) -> { l, t } (top-left of the label box) or null when every spot
// would land on another label. labels and plates are { l, t, r, b } boxes; bounds is { l, t, r, b } (the free area of the chart).
export function pickLabelSpot({ w, h, sx, sy, r, labels, plates, bounds }) {
  const gap = 3;
  const spots = [
    [sx - w / 2, sy + r + gap],
    [sx - w / 2, sy - r - gap - h],
    [sx + r + gap + 1, sy - h / 2],
    [sx - r - gap - 1 - w, sy - h / 2]
  ];
  let best = null;
  for (const [x, y] of spots) {
    const l = Math.min(bounds.r - w, Math.max(bounds.l, x));
    const t = Math.min(bounds.b - h, Math.max(bounds.t, y));
    const box = { l, t, r: l + w, b: t + h };
    if (labels.some((o) => area(box, o) > 0)) continue;
    const cost = plates.reduce((n, o) => n + area(box, o), 0) + Math.hypot(l + w / 2 - sx, t + h / 2 - sy) * 0.01;
    if (!best || cost < best.cost) best = { cost, l, t };
    if (cost < 1) break;
  }
  return best ? { l: best.l, t: best.t } : null;
}
