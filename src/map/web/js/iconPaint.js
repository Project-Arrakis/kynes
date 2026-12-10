// iconPaint.js -- paints the registry's pictures for the current skin, once, and hands the same bitmap to the chart and to the
// page. This is the only place that draws an icon, so a marker and its filter row cannot differ. Browser only (canvas); the
// choices it makes (which file, which colours) come from icons.js and are tested there.

import { PAINT, hexRgb, hasIcon, iconFile, iconUrl, paintPlan, remap } from "./icons.js";
import { dotColor, isHostile } from "./icons.js";

const SIDE = 64; // the bitmap every icon is painted at; it is scaled down to what is shown

export function createIconPainter({ doc = document } = {}) {
  const images = new Map(); // file -> HTMLImageElement
  const bitmaps = new Map(); // `${kk}|${skin}` -> canvas
  const listeners = new Set();
  let skin = "survey";

  function image(file) {
    let img = images.get(file);
    if (!img) {
      img = new Image();
      img.decoding = "async";
      img.onload = () => { bitmaps.clear(); for (const cb of listeners) cb(); };
      img.src = iconUrl(file);
      images.set(file, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  function fit(g, img, box, at) {
    const k = Math.min(box / img.naturalWidth, box / img.naturalHeight);
    const w = img.naturalWidth * k; const h = img.naturalHeight * k;
    g.drawImage(img, at + (box - w) / 2, at + (box - h) / 2, w, h);
  }

  function paint(kk, forSkin) {
    const plan = paintPlan(kk, forSkin);
    if (!plan) return null;
    const img = image(plan.file);
    if (!img) return null;
    const c = doc.createElement("canvas");
    c.width = SIDE; c.height = SIDE;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    if (plan.style === "glyph") {
      // a white glyph on a round backing: ink (or phosphor) where it is white, the backing where it is black
      g.fillStyle = plan.backing;
      g.beginPath(); g.arc(SIDE / 2, SIDE / 2, SIDE / 2 - 2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = plan.ring; g.lineWidth = 4;
      g.beginPath(); g.arc(SIDE / 2, SIDE / 2, SIDE / 2 - 2.5, 0, Math.PI * 2); g.stroke();
      const inner = Math.round(SIDE * 0.6);
      const t = doc.createElement("canvas");
      t.width = inner; t.height = inner;
      const tg = t.getContext("2d", { willReadFrequently: true });
      tg.imageSmoothingQuality = "high";
      fit(tg, img, inner, 0);
      const px = tg.getImageData(0, 0, inner, inner);
      remap(px.data, hexRgb(plan.lo), hexRgb(plan.hi), { levels: plan.levels });
      tg.putImageData(px, 0, 0);
      g.drawImage(t, (SIDE - inner) / 2, (SIDE - inner) / 2);
    } else {
      fit(g, img, SIDE, 0);
      if (plan.recolour) {
        const px = g.getImageData(0, 0, SIDE, SIDE);
        remap(px.data, hexRgb(plan.lo), hexRgb(plan.hi), { levels: plan.levels });
        g.putImageData(px, 0, 0);
      }
    }
    return c;
  }

  // The 64 px bitmap of a kind for a skin, or null when the kind has no picture or it has not arrived yet (it is asked for again
  // when it does: every listener is told).
  function bitmap(kk, forSkin = skin) {
    const key = `${kk}|${forSkin}`;
    let b = bitmaps.get(key);
    if (b === undefined) {
      b = paint(kk, forSkin);
      if (b) bitmaps.set(key, b);
    }
    return b || null;
  }

  function drawOn(el) {
    const kk = el.dataset.icon;
    const g = el.getContext("2d");
    g.clearRect(0, 0, el.width, el.height);
    const b = bitmap(kk);
    if (b) { g.imageSmoothingQuality = "high"; g.drawImage(b, 0, 0, el.width, el.height); }
  }

  return {
    setSkin(next) {
      skin = PAINT[next] ? next : "survey";
      this.repaint();
    },
    get skin() { return skin; },
    bitmap,
    on(cb) { listeners.add(cb); },
    // The element of the page for a kind: a canvas of the same picture (css pixels `px`), or a dot in the group's colour when the
    // kind has none. The page changes its look through repaint(), which every such element answers to.
    node(kk, px, { big = false } = {}) {
      if (!hasIcon(kk)) {
        const dot = doc.createElement("span");
        dot.className = `ico dot${big ? " big" : ""}`;
        dot.setAttribute("aria-hidden", "true");
        dot.style.setProperty("--dot", isHostile(kk) && skin === "thumper" ? PAINT.thumper.hostile : dotColor(kk));
        dot.dataset.dot = kk || "";
        return dot;
      }
      const el = doc.createElement("canvas");
      const ratio = Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));
      el.width = Math.round(px * ratio); el.height = Math.round(px * ratio);
      el.className = `ico${big ? " big" : ""}`;
      el.setAttribute("aria-hidden", "true");
      el.dataset.icon = kk;
      drawOn(el);
      return el;
    },
    repaint() {
      for (const el of doc.querySelectorAll("canvas.ico[data-icon]")) drawOn(el);
      for (const el of doc.querySelectorAll(".ico.dot[data-dot]")) el.style.setProperty("--dot", isHostile(el.dataset.dot) && skin === "thumper" ? PAINT.thumper.hostile : dotColor(el.dataset.dot));
    },
    file: iconFile
  };
}

let shared = null;
// The painter the whole page shares.
export function icons() {
  if (!shared) {
    shared = createIconPainter();
    shared.on(() => shared.repaint());
  }
  return shared;
}
