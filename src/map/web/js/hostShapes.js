// hostShapes.js -- the generic shapes of the framing page's layers (#445), drawn on the chart and in the filter list: a player is a disc with a
// dot, a vehicle a diamond, a base a house, storage a crate. The shape, not only the colour, says what a mark is.

export function hostShape(ctx, icon, x, y, size, color, ink) {
  const r = size / 2 - 1;
  ctx.fillStyle = color; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1.5, size / 14); ctx.lineJoin = "round";
  ctx.beginPath();
  if (icon === "vehicle") {
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
  } else if (icon === "base") {
    ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.9, y - r * 0.15); ctx.lineTo(x + r * 0.9, y + r * 0.85); ctx.lineTo(x - r * 0.9, y + r * 0.85); ctx.lineTo(x - r * 0.9, y - r * 0.15); ctx.closePath();
  } else if (icon === "storage") {
    ctx.rect(x - r * 0.9, y - r * 0.7, r * 1.8, r * 1.4);
  } else ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  if (icon === "storage") { ctx.beginPath(); ctx.moveTo(x - r * 0.9, y - r * 0.2); ctx.lineTo(x + r * 0.9, y - r * 0.2); ctx.stroke(); }
  if (icon === "player") { ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x, y, r * 0.25, 0, Math.PI * 2); ctx.fill(); }
}

// The shape as a small picture of its own, for the filter list, the search results and the hover card.
const ROW_PX = 20;
export const INK = "#1d1610";
export function shapeNode(layer) {
  const ratio = Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));
  const el = document.createElement("canvas");
  el.className = "ico";
  el.setAttribute("aria-hidden", "true");
  el.width = Math.round(ROW_PX * ratio); el.height = el.width;
  hostShape(el.getContext("2d"), layer.icon, el.width / 2, el.width / 2, el.width, layer.color, INK);
  return el;
}

export const readTime = (ms) => new Date(ms).toLocaleString();
