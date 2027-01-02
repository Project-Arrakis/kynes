// iconPaint.js -- paints the registry's pictures for the current skin, once, and hands the same bitmap to the chart and to the
// page. This is the only place that draws an icon, so a marker and its filter row cannot differ. Browser only (canvas); the
// choices it makes (which file, which colours) come from icons.js and are tested there.
//
// A picture that does not load (a blocked or refused request, a flaky network) is asked for once more a few seconds later; until
// it arrives, every place that would show it shows the dot of its kind instead, never a blank gap.

import { PAINT, dotPaint, hasIcon, hexRgb, iconFile, iconUrl, paintPlan, remap, tintPixels } from "./icons.js";

const SIDE = 64; // the bitmap every icon is painted at; a sharper one (2 x) is painted for a high-density screen or a big picture
const RETRY_MS = 4000;

const later = (fn) => (typeof globalThis.requestAnimationFrame === "function" ? globalThis.requestAnimationFrame(fn) : setTimeout(fn, 16));

export function createIconPainter({ doc = document } = {}) {
  const images = new Map(); // file -> HTMLImageElement
  const failed = new Set(); // files that did not load (and have not loaded since)
  const retried = new Set();
  const bitmaps = new Map(); // `${kk}|${skin}|${side}` -> canvas
  const listeners = new Set();
  let skin = "survey";
  let look = "desert"; // the map's look (#234): "polar" paints the storm as a blizzard
  let pending = false;
  let areas = new Set(); // the kinds that are areas on the map shown (#460): their pictures wear the areas' colour

  // Every load or failure repaints, but once per frame however many pictures arrive together (about 70 on a first visit).
  function changed() {
    if (pending) return;
    pending = true;
    later(() => { pending = false; bitmaps.clear(); for (const cb of listeners) cb(); });
  }

  function load(file) {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => { failed.delete(file); changed(); };
    img.onerror = () => {
      failed.add(file);
      if (!retried.has(file)) {
        retried.add(file);
        setTimeout(() => { images.set(file, load(file)); }, RETRY_MS);
      }
      changed();
    };
    img.src = iconUrl(file);
    return img;
  }

  function image(file) {
    let img = images.get(file);
    if (!img) { img = load(file); images.set(file, img); }
    return img.complete && img.naturalWidth ? img : null;
  }

  function fit(g, img, box, at) {
    const k = Math.min(box / img.naturalWidth, box / img.naturalHeight);
    const w = img.naturalWidth * k; const h = img.naturalHeight * k;
    g.drawImage(img, at + (box - w) / 2, at + (box - h) / 2, w, h);
  }

  function recoloured(img, box, plan) {
    const t = doc.createElement("canvas");
    t.width = box; t.height = box;
    const tg = t.getContext("2d", { willReadFrequently: true });
    tg.imageSmoothingQuality = "high";
    fit(tg, img, box, 0);
    if (plan.recolour) {
      const px = tg.getImageData(0, 0, box, box);
      remap(px.data, hexRgb(plan.lo), hexRgb(plan.hi), { levels: plan.levels });
      tg.putImageData(px, 0, 0);
    }
    return t;
  }

  // A hazard's picture in one colour (#460). Tinted at its own size and scaled after, so that a small mark keeps what its shape is made of.
  function tinted(img, tint) {
    const t = doc.createElement("canvas");
    t.width = img.naturalWidth; t.height = img.naturalHeight;
    const tg = t.getContext("2d", { willReadFrequently: true });
    tg.drawImage(img, 0, 0);
    const px = tg.getImageData(0, 0, t.width, t.height);
    tintPixels(px.data, hexRgb(tint.color), tint);
    tg.putImageData(px, 0, 0);
    return t;
  }

  function ring(g, side, radius, width, colour) {
    g.strokeStyle = colour; g.lineWidth = width;
    g.beginPath(); g.arc(side / 2, side / 2, radius, 0, Math.PI * 2); g.stroke();
  }

  // A plate is drawn from its outlines, in its own colours (#449): no picture to wait for, none to re-colour.
  function plate(plan, side) {
    const { shape, rims, fill, frame, ink } = plan;
    const c = doc.createElement("canvas");
    c.width = side; c.height = side;
    const g = c.getContext("2d");
    const body = new Path2D(shape.plate);
    const [x, y, k] = shape.fit;
    g.scale(side / SIDE, side / SIDE); g.translate(x, y); g.scale(k, k);
    g.lineJoin = "round";
    for (const [colour, width] of rims) { g.strokeStyle = colour; g.lineWidth = width; g.stroke(body); }
    g.fillStyle = fill; g.fill(body);
    g.strokeStyle = frame; g.lineWidth = shape.frameWidth ?? 4.6; g.stroke(body);
    if (shape.roof) { // the line over a shared base (#467), a part of its own above the diamond
      const roof = new Path2D(shape.roof);
      for (const [colour, width] of rims) { g.strokeStyle = colour; g.lineWidth = width; g.stroke(roof); }
      g.fillStyle = ink[0]; g.fill(roof);
    }
    if (shape.pip) { // the player's own plate among members' (OWN_CLAIM)
      g.beginPath(); g.arc(shape.pip[0], shape.pip[1], shape.pip[2], 0, Math.PI * 2);
      g.strokeStyle = rims.at(-1)[0]; g.lineWidth = 5; g.stroke();
      g.fillStyle = ink[0]; g.fill();
    }
    const [gx, gy, gk] = shape.glyphAt;
    g.translate(gx, gy); g.scale(gk, gk);
    const shade = g.createLinearGradient(0, shape.glyphTop, 0, shape.glyphFoot);
    shade.addColorStop(0, ink[0]); shade.addColorStop(1, ink[1]);
    g.fillStyle = shade; g.fill(new Path2D(shape.glyph));
    return c;
  }

  // `variant` asks for a kind's symbol on the sand whatever the list shows: "symbol" on its plate, "bare" the drawing alone with a soft edge.
  function paint(kk, forSkin, side, variant) {
    const plan = variant === undefined ? paintPlan(kk, forSkin, look, areas.has(kk)) : paintPlan(kk, forSkin, look, true);
    if (!plan) return null;
    if (plan.style === "plate") return plate(plan, side);
    const img = image(plan.file);
    if (!img) return null;
    const u = side / SIDE; // everything below is laid out for 64 and scaled
    const c = doc.createElement("canvas");
    c.width = side; c.height = side;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    if (plan.style === "symbol") {
      if (variant === "bare") {
        g.shadowColor = plan.halo; g.shadowBlur = 4 * u; // baked in once, so that a frame pays nothing for it
        g.drawImage(img, 0, 0, side, side);
      } else {
        g.fillStyle = plan.plate;
        g.beginPath(); g.arc(side / 2, side / 2, side / 2 - u, 0, Math.PI * 2); g.fill();
        ring(g, side, side / 2 - 2.5 * u, 3 * u, plan.rim);
        const inner = Math.round(side * plan.inner);
        g.drawImage(img, (side - inner) / 2, (side - inner) / 2, inner, inner);
      }
    } else if (plan.style === "glyph") {
      // a white glyph on a round backing: ink (or phosphor) where it is white, the backing where it is black
      g.fillStyle = plan.backing;
      g.beginPath(); g.arc(side / 2, side / 2, side / 2 - 2 * u, 0, Math.PI * 2); g.fill();
      ring(g, side, side / 2 - (plan.ringW / 2 + 0.5) * u, plan.ringW * u, plan.ring);
      if (plan.double) ring(g, side, side / 2 - (plan.ringW * 2 + 3) * u, 2.5 * u, plan.ring); // the second of a pair that shares a picture (#24)
      const inner = Math.round(side * (plan.inner || 0.6));
      g.drawImage(plan.tint ? tinted(img, plan.tint) : recoloured(img, inner, plan), (side - inner) / 2, (side - inner) / 2, inner, inner);
    } else if (plan.frame) {
      // a badge inside a ring: a danger (thick ring) or the Sietch of Thumper (double thin ring)
      const f = plan.frame;
      const inner = Math.round(side * f.scale);
      g.drawImage(recoloured(img, inner, plan), (side - inner) / 2, (side - inner) / 2);
      g.lineCap = f.dash ? "round" : "butt"; // a dotted ring is round dots
      if (f.dash) g.setLineDash(f.dash.map((n) => n * u));
      ring(g, side, side / 2 - (f.w / 2 + 0.5) * u, f.w * u, f.color);
      if (f.dash) g.setLineDash([]);
      if (f.double) ring(g, side, side / 2 - (f.w * 2 + 3.5) * u, f.w * u, f.color);
    } else {
      g.drawImage(recoloured(img, side, plan), 0, 0);
    }
    return c;
  }

  // The bitmap of a kind for a skin (64 px, or 128 for a sharp screen), or null when the kind has no picture or it has not
  // arrived (it is asked for again when it does: every listener is told).
  function bitmap(kk, forSkin = skin, side = SIDE, variant = undefined) {
    const s = side > SIDE ? SIDE * 2 : SIDE;
    const key = `${kk}|${forSkin}|${s}|${variant || ""}`;
    let b = bitmaps.get(key);
    if (b === undefined) {
      b = paint(kk, forSkin, s, variant);
      if (b) bitmaps.set(key, b);
    }
    return b || null;
  }

  const ratio = () => Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));

  // A dot on a canvas: what a picture that failed to load shows.
  function drawDot(g, w, kk) {
    const d = dotPaint(kk, skin);
    g.fillStyle = d.fill; g.strokeStyle = d.stroke; g.lineWidth = d.width * (w / 20);
    g.beginPath(); g.arc(w / 2, w / 2, w * 0.28, 0, Math.PI * 2); g.fill(); g.stroke();
  }

  function drawOn(el) {
    const kk = el.dataset.icon;
    const want = Math.round((Number(el.dataset.px) || 20) * ratio());
    if (el.width !== want) { el.width = want; el.height = want; } // the screen's density is read at every repaint
    const g = el.getContext("2d");
    g.clearRect(0, 0, el.width, el.height);
    const b = bitmap(kk, skin, want);
    if (b) { g.imageSmoothingQuality = "high"; g.drawImage(b, 0, 0, el.width, el.height); } else if (failed.has(paintPlan(kk, skin, look, areas.has(kk))?.file)) drawDot(g, el.width, kk);
  }

  function styleDot(el, kk) {
    const d = dotPaint(kk, skin);
    el.style.setProperty("--dot", d.fill);
    el.style.setProperty("--dot-edge", d.stroke);
    el.style.setProperty("--dot-w", `${d.width}px`);
  }

  return {
    setSkin(next) {
      skin = PAINT[next] ? next : "survey";
      bitmaps.clear();
      this.repaint();
    },
    setAreas(kinds) {
      const want = new Set(kinds);
      if (want.size === areas.size && [...want].every((kk) => areas.has(kk))) return;
      areas = want;
      bitmaps.clear();
      this.repaint();
    },
    setLook(next) {
      const want = next === "polar" ? "polar" : "desert";
      if (want === look) return;
      look = want;
      bitmaps.clear();
      this.repaint();
    },
    get skin() { return skin; },
    bitmap,
    failed: (file) => failed.has(file),
    on(cb) { listeners.add(cb); },
    // The element of the page for a kind: a canvas of the same picture (css pixels `px`), or a dot when the kind has none. The page
    // changes its look through repaint(), which every such element answers to.
    node(kk, px, { big = false } = {}) {
      if (!hasIcon(kk)) {
        const dot = doc.createElement("span");
        dot.className = `ico dot${big ? " big" : ""}`;
        dot.setAttribute("aria-hidden", "true");
        styleDot(dot, kk);
        dot.dataset.dot = kk || "";
        return dot;
      }
      const el = doc.createElement("canvas");
      el.className = `ico${big ? " big" : ""}`;
      el.setAttribute("aria-hidden", "true");
      el.dataset.icon = kk;
      el.dataset.px = String(px);
      drawOn(el);
      return el;
    },
    repaint() {
      for (const el of doc.querySelectorAll("canvas.ico[data-icon]")) drawOn(el);
      for (const el of doc.querySelectorAll(".ico.dot[data-dot]")) styleDot(el, el.dataset.dot);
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
