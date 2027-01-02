// render.js -- draws the table. Canvas 2D, one pass per frame.
//
// Two instruments share every datum and differ in how they show it:
//   survey   a cartographer's chart: parchment, ink, a neatline, brass accents
//   thumper  a seismic radar: dark glass, phosphor, range rings, a sweep that
//            makes live things ping as it passes
//
// Motion (sand streaming through a storm, ripples from worms, eruptions) is
// drawn from real positions; under prefers-reduced-motion it becomes static.

import { CATEGORIES } from "./names.js";
import { FIEF_KIND } from "./fiefs.js";
import { at } from "./base.js";
import { PAINT, PLATE_PAINT, SHARED_KIND, badgeText, dotPaint, isHostile, isLandmark, markLift } from "./icons.js";
import { minePlaces, ownKind } from "./mine.js";
import { icons } from "./iconPaint.js";
import { CELL_CAP, CLUSTER_STEPS, LEVELS, MAX_MARKERS, cellWorld, LARGE_CAVE_PLUS, anchorOf, bigCave, createClusterCache, fieldPx, fieldWidth, giveWays, groupKey, groupMark, groupPx, groupWidth, inOrder, levelIndexFor, offsetOf } from "./cluster.js";
import { itemShown } from "./filters.js";
import { SECTOR_GRID } from "./place.js";
import { sectorLines, sectorNames } from "./gridLabels.js";
import { breachLook, breachLabel } from "./breach.js";
import { bubbleLabelShown, bubbleShort } from "./bubbling.js";
import { drawBreach } from "./breachDraw.js";
import { SHIP_PX, shipLook } from "./shipLook.js";
import { fadeTrail, smoothTrail, trailStroke, TRAIL_MAX_POINTS } from "./trails.js";
import { chartNotice } from "./notice.js";
import { treatmentFor } from "./look.js";
import { pickLabelSpot } from "./labelSpot.js";
import { createStormCloud, loadStormSheets } from "./stormCloud.js";
import { drawStormArrow } from "./stormArrow.js";
import { stormDim, stormLook, stormZones } from "./stormZones.js";
import { SPICE_RING, drawFoldStack } from "./overviewCues.js";
import { hostShape, readTime } from "./hostShapes.js";
import { AREA_TITLES, HAZARD_KINDS, anchorsOf, areaBox, areaRowKey, areaShown, areasOf, hazardAt, hazeAlpha, hazeBlend, HAZE_LOOKS, middlesOf, patchClusters, rowCounts } from "./hazards.js";

export const SKINS = {
  survey: {
    base: "#cdb685", ink: "#3a2a14", faint: "rgba(58,42,20,.34)", accent: "#a85d14", accentInk: "#fff4d9", label: "#2c1f0e", labelHalo: "rgba(236,220,180,.9)",
    gridLine: "rgba(58,42,20,.16)", gridEdge: "rgba(58,42,20,.59)", chipBg: "#f0e4c2", chipInk: "#2c1f0e", chipEdge: "rgba(58,42,20,.55)", font: '"Segoe UI Variable Text", "Segoe UI", "Trebuchet MS", system-ui, sans-serif',
    wash: "rgba(96,60,22,.26)", stormA: "rgba(196,140,70,.46)", stormB: "rgba(196,140,70,0)", sand: "rgba(120,78,30,.75)", worm: "#7d2410", ripple: "rgba(125,36,16,",
    mapBack: "#bfa570", frame: "#3a2a14", shadow: { color: "rgba(40,24,6,.4)", blur: 18, dy: 4 }, desk: "rgba(58,42,20,.075)", sweep: null, vignette: "rgba(40,24,6,.42)", scan: "rgba(0,0,0,.2)"
  },
  // Survey in the dark: the same chart on a dimmed, warm parchment (the picture is treated by look.js MAP_TREATMENT), cream ink, brass accent.
  "survey-dark": {
    base: "#2a2016", ink: "#f1e3c2", faint: "rgba(241,227,194,.34)", accent: "#e0902f", accentInk: "#1d1206", label: "#f4e8c8", labelHalo: "rgba(28,20,10,.9)",
    gridLine: "rgba(241,227,194,.16)", gridEdge: "rgba(255,255,255,.59)", chipBg: "#2f2416", chipInk: "#f4e8c8", chipEdge: "rgba(241,227,194,.55)", font: '"Segoe UI Variable Text", "Segoe UI", "Trebuchet MS", system-ui, sans-serif',
    wash: "rgba(224,144,47,.22)", stormA: "rgba(224,160,80,.4)", stormB: "rgba(224,160,80,0)", sand: "rgba(240,190,110,.8)", worm: "#ff8a5c", ripple: "rgba(255,138,92,",
    mapBack: "#4a3b26", frame: "#e8d5a8", shadow: { color: "rgba(0,0,0,.6)", blur: 18, dy: 4 }, desk: "rgba(241,227,194,.05)", sweep: null, vignette: "rgba(0,0,0,.5)", scan: "rgba(0,0,0,.2)"
  },
  thumper: {
    base: "#03100c", ink: "#7dffd0", faint: "rgba(80,255,190,.22)", accent: "#37ffa8", accentInk: "#012016", label: "#c9ffee", labelHalo: "rgba(2,14,10,.9)",
    gridLine: "rgba(80,255,190,.15)", gridEdge: "rgba(255,255,255,.59)", chipBg: "#021a12", chipInk: "#c9ffee", chipEdge: "rgba(80,255,190,.5)", font: '"Segoe UI Variable Text", "Segoe UI", "Trebuchet MS", system-ui, sans-serif',
    wash: "rgba(40,255,170,.38)", stormA: "rgba(255,196,90,.30)", stormB: "rgba(255,196,90,0)", sand: "rgba(255,214,140,.8)", worm: "#ffb347", ripple: "rgba(255,179,71,",
    mapBack: "#06241b", frame: "rgba(55,255,168,.7)", shadow: { color: "rgba(55,255,168,.35)", blur: 14, dy: 0 }, desk: null, sweep: "55,255,168", vignette: "rgba(0,0,0,.6)", scan: "rgba(0,0,0,.2)"
  },
  // Thumper in the light: the same radar on a pale relief, dark green ink, the sweep and the rings in a deep green.
  "thumper-light": {
    base: "#e1efe8", ink: "#075a3d", faint: "rgba(10,107,73,.3)", accent: "#0a7d52", accentInk: "#f2fff9", label: "#06281c", labelHalo: "rgba(240,250,245,.9)",
    gridLine: "rgba(10,107,73,.16)", gridEdge: "rgba(10,107,73,.59)", chipBg: "#f2fbf7", chipInk: "#06281c", chipEdge: "rgba(10,107,73,.55)", font: '"Segoe UI Variable Text", "Segoe UI", "Trebuchet MS", system-ui, sans-serif',
    wash: "rgba(10,125,82,.24)", stormA: "rgba(214,120,10,.35)", stormB: "rgba(214,120,10,0)", sand: "rgba(170,95,10,.8)", worm: "#9a4406", ripple: "rgba(154,68,6,",
    mapBack: "#bfd8cb", frame: "rgba(10,107,73,.8)", shadow: { color: "rgba(6,70,50,.3)", blur: 14, dy: 0 }, desk: null, sweep: "10,125,82", vignette: "rgba(6,70,50,.25)", scan: "rgba(6,70,50,.08)"
  }
};

// The hazard areas (#460): drumsand red with a thin outline (the game's own map dots it too; the dots cluttered the close view and are left out),
// its red lighter close up so that the ground shows; quicksand red and striped, with no outline; radiation a soft haze with no line round it (Kynes adds its own radiation picture, once on
// each zone). Sizes are screen pixels at any zoom.
const SAND = "rgb(226,58,42)";
const SAND_EDGE = "rgb(255,196,184)"; // the drumsand's outline
const EDGE_PX = 1.25;
// Drumsand's red eases from its own strength, where the usual circle is up to `from` px across on screen, to `alpha` from `full` px on. It is
// decided for the kind, so that circles that look alike are filled alike.
const LIGHTER = { alpha: 0.2, from: 24, full: 56 };
// The drum on a drumsand circle: sizes are of its picture's side, in screen px; it and its waves reach `reach` of that from its middle.
const DRUM = { reach: 0.386, least: 14, most: 60 };
// on a circle `px` across on screen: as large as fits inside, growing with the zoom (24 px on a circle of 24 px)
const drumSize = (px) => Math.min(DRUM.most, (px / 2 - 1.5) / DRUM.reach, 24 * (Math.max(0, px) / 24) ** 0.75);
// A picture of the fade, made once: its longer side (smaller where there are many zones, so that they never take long to make), and how far in, of
// the zone's depth, the haze is full.
const HAZE = { side: 192, least: 32, pixels: 150_000, fade: 0.45 };
const HAZARD_STYLE = {
  quicksand: { fill: SAND, fillAlpha: 0.2, stripes: true },
  drumsand: { fill: SAND, fillAlpha: 0.34, lighter: LIGHTER, outline: true },
  "radiation-low": { haze: true }, // strengths and colours: HAZE_LOOKS
  "radiation-high": { haze: true }
};

const TAU = Math.PI * 2;
const SPENT_ALPHA = 0.38;
const hash = (n) => { let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b; x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d); return ((x ^ (x >>> 12)) >>> 0) / 4294967296; };

const PICTURE_RETRY_MS = [2000, 5000, 15_000, 30_000, 60_000];

export function createRenderer({ canvas, cam, store, view, onNeedFrame }) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const imgs = new Map(); // url -> HTMLImageElement
  const paint = icons(); // the one painter of the page: the chart and the panels draw the same pictures
  paint.on(() => onNeedFrame?.());
  const bgCache = new Map(); // `${map}|${paint}` -> canvas
  const eruptions = [];
  let drawn = [];
  let lastPlates = [];
  let grain = null;
  let scan = null;
  let scanFor = null; // the scan-line colour `scan` was made in
  let dpr = 1;
  let selectedSince = 0;
  let lastSelected = null;

  // A picture that does not arrive (a service restarting for a release, a lost network) is asked for again: the browser asks about a map picture at every load
  // (#452), so a failed answer must not leave the map without it until a reload. Each wait is longer, then once a minute, and a switch of map asks at once.
  const missed = new Map(); // url -> { tries, timer }; `timer` only while waiting to ask again
  let shownMap = null;
  function askAgain(url) {
    const m = missed.get(url);
    clearTimeout(m.timer);
    m.timer = null;
    imgs.delete(url); // the next frame asks for it anew
  }
  // The address of a map's picture. The same name on another rectangle is another picture (redrawn by an update while this page was open): it gets an address of
  // its own, so the copy this page holds in memory is not drawn on the new rectangle (#533).
  const firstFrame = new Map(); // address -> the rectangle it was first asked for with
  function pictureOf(def) {
    const frame = [def.bounds.minX, def.bounds.maxX, def.bounds.minY, def.bounds.maxY].map(Math.round).join("_");
    if (!firstFrame.has(def.image)) firstFrame.set(def.image, frame);
    return firstFrame.get(def.image) === frame ? def.image : `${def.image}?frame=${frame}`;
  }
  function image(url) {
    let img = imgs.get(url);
    if (!img) {
      img = new Image();
      img.decoding = "async";
      img.onload = () => { missed.delete(url); bgCache.clear(); onNeedFrame?.(); };
      img.onerror = () => {
        const m = missed.get(url) ?? { tries: 0, timer: null };
        missed.set(url, m);
        m.timer = setTimeout(() => { askAgain(url); onNeedFrame?.(); }, PICTURE_RETRY_MS[Math.min(m.tries, PICTURE_RETRY_MS.length - 1)]);
        m.timer?.unref?.(); // under Node a waiting timer would hold the tests open
        m.tries += 1;
      };
      img.src = at(url); // a picture of the map: the server names it from the root of the site, the prefix (KYNES_BASE_PATH) goes in front here
      imgs.set(url, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  function noise(size, alpha, tone) {
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const g = c.getContext("2d");
    const data = g.createImageData(size, size);
    for (let i = 0; i < data.data.length; i += 4) {
      const v = 128 + (Math.random() - 0.5) * 120;
      data.data[i] = v * tone[0]; data.data[i + 1] = v * tone[1]; data.data[i + 2] = v * tone[2]; data.data[i + 3] = alpha;
    }
    g.putImageData(data, 0, 0);
    return c;
  }

  // The paint (colours) of the page: the theme's own, or the one the mode asks for (main.js sets view.paint). A view without one is the theme's own.
  const paintOf = () => (SKINS[view.paint] ? view.paint : view.skin);
  const stormSkin = () => (paintOf() === "thumper" ? "thumper" : "survey"); // dark glass storms (the additive glow) only on the dark radar
  const fade = (c) => c.replace(/[\d.]+\)$/, "0)"); // the same colour, clear

  // The value of a CSS custom property of the page ("" when there is none, or no style to read), for the picture's treatment.
  const pageVar = (name) => (typeof getComputedStyle === "function" && document.body ? getComputedStyle(document.body).getPropertyValue(name) : "");

  // The picture, treated for the paint once and kept (look.js MAP_TREATMENT says how, and the page's --map-treat-* variables may change it).
  function background(paintName) {
    const def = store.s.mapDef;
    if (def && def.key !== shownMap) {
      shownMap = def.key;
      for (const [url, m] of missed) if (m.timer !== null) askAgain(url);
    }
    if (!def?.image) return null;
    const src = pictureOf(def);
    const key = `${src}|${paintName}`; // by the picture, not the map: a new layout has its own (#345)
    if (bgCache.has(key)) return bgCache.get(key);
    const img = image(src);
    if (!img) return null;
    const c = document.createElement("canvas");
    const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const step of treatmentFor(paintName, pageVar)) {
      g.globalCompositeOperation = step.op; g.fillStyle = step.fill; g.fillRect(0, 0, c.width, c.height);
    }
    bgCache.set(key, c);
    return c;
  }

  function resize(w, h, ratio, inset) {
    dpr = ratio;
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    cam.resize(w, h, inset);
  }

  // ---- visibility / spotlight -----------------------------------------------------
  // An item is drawn when its kind is on and it matches the words typed in the search box. Pointing at a row of the
  // panel (when Highlight on hover is on) rings that kind and dims the rest.
  function visible(item) { return itemShown(item, view.off, view.tokens); }
  // view.hoverKind is one kind (a row of the panel) or a set of kinds (a category: every kind it holds)
  // (a spice field is also named by its size row: `sz`)
  const hoverHas = (kk, sz = "") => !view.hoverKind || (typeof view.hoverKind === "string" ? kk === view.hoverKind || (sz && sz === view.hoverKind) : view.hoverKind.has(kk) || (sz && view.hoverKind.has(sz)));
  function lit(item) { return hoverHas(item.kk, item.sz); }
  const spotlightOn = () => Boolean(view.hoverKind) || view.tokens.length > 0;

  // ---- hazard areas (#460) --------------------------------------------------------
  const areasNow = () => areasOf(store.s.config, store.s.mapDef?.key, store.s.mapDef?.bounds); // those the map's frame shows some of
  const areaPaths = new WeakMap(); // a list of areas -> what it is painted from: each part worked out once, panning and zooming only move it

  // The rings of some areas as one path. Outer edges and holes go round opposite ways, so a fill of the whole path is the union of the areas.
  function ringPath(areas) {
    const path = new Path2D();
    for (const { rings } of areas) {
      for (const ring of rings) {
        path.moveTo(ring[0], ring[1]);
        for (let i = 2; i < ring.length; i += 2) path.lineTo(ring[i], ring[i + 1]);
        path.closePath();
      }
    }
    return path;
  }

  // Half the narrow side of the usual area of a kind: what says on screen how much of the look can be seen.
  const usual = (of) => { const all = of.map((a) => { const [minX, minY, maxX, maxY] = areaBox(a); return Math.min(maxX - minX, maxY - minY) / 2; }).sort((x, y) => x - y); return all[all.length >> 1]; };

  // The areas whose boxes lie over one another, so that their haze is one picture and is not laid twice.
  function groups(of) {
    const out = [];
    for (const a of of) {
      let group = { areas: [a], box: areaBox(a) };
      for (let i = out.length - 1; i >= 0; i -= 1) {
        const [x0, y0, x1, y1] = out[i].box;
        const [u0, v0, u1, v1] = group.box;
        if (x0 > u1 || u0 > x1 || y0 > v1 || v0 > y1) continue;
        group = { areas: [...out[i].areas, ...group.areas], box: [Math.min(x0, u0), Math.min(y0, v0), Math.max(x1, u1), Math.max(y1, v1)] };
        out.splice(i, 1);
        i = out.length; // the group has grown: the others are looked at again
      }
      out.push(group);
    }
    return out;
  }

  // What is kept for a group of radiation zones: its rectangle, the small picture, and the fades of its low and high zones, each worked out when first
  // shown. The picture is made again only when a switch, the highlight or the look changes the strengths.
  function hazeGroup({ areas, box }, side) {
    const [minX, minY, maxX, maxY] = box;
    const scale = side / Math.max(maxX - minX, maxY - minY);
    const picture = document.createElement("canvas");
    picture.width = Math.max(2, Math.round((maxX - minX) * scale));
    picture.height = Math.max(2, Math.round((maxY - minY) * scale));
    return { areas, box, picture, made: null, fades: new Map(), x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function fadeOf(group, kind, zone) {
    if (!group.fades.has(kind)) {
      const of = group.areas.filter((a) => a.kind === kind);
      group.fades.set(kind, of.length ? hazeAlpha(of, group.box, group.picture.width, group.picture.height, of.map((a) => Math.max(1, zone(a).half * HAZE.fade))) : null);
    }
    return group.fades.get(kind);
  }

  // The haze of both kinds: one copy of one small picture for each group, which smoothing stretches without steps at any zoom. `low` and `high` are
  // how brightly each kind's row is shown now (0 where it is off).
  function paintHaze(g, groups, low, high, zone) {
    const name = paintOf();
    const look = HAZE_LOOKS[name] || HAZE_LOOKS.survey;
    const [lowPeak, highPeak] = [low * look.low, high * look.high];
    const made = `${name} ${lowPeak} ${highPeak}`;
    g.save();
    const k = cam.zoom * dpr;
    g.setTransform(k, 0, 0, k, (cam.ox - cam.cx * cam.zoom) * dpr, (cam.oy - cam.cy * cam.zoom) * dpr);
    g.globalAlpha = 1; // the strength is in the picture
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    for (const group of groups) {
      const fades = [low ? fadeOf(group, "radiation-low", zone) : null, high ? fadeOf(group, "radiation-high", zone) : null];
      if (!fades[0] && !fades[1]) continue; // none of its zones is shown
      if (group.made !== made) {
        const pg = group.picture.getContext("2d");
        const image = pg.createImageData(group.picture.width, group.picture.height);
        const alpha = hazeBlend(...fades, lowPeak, highPeak);
        const [red, green, blue] = look.colour;
        for (let i = 0, o = 0; i < alpha.length; i += 1, o += 4) { image.data[o] = red; image.data[o + 1] = green; image.data[o + 2] = blue; image.data[o + 3] = alpha[i]; }
        pg.putImageData(image, 0, 0);
        group.made = made;
      }
      g.drawImage(group.picture, group.x, group.y, group.w, group.h);
    }
    g.restore();
  }

  const builtOf = (areas) => {
    let built = areaPaths.get(areas);
    if (!built) areaPaths.set(areas, (built = { present: new Set(areas.map((a) => a.kind)), kinds: new Map(), zones: new Map(), haze: null }));
    return built;
  };

  // A radiation zone: how deep it is, and where its picture may go. That is inside the frame, and for a low zone clear of the high ones wherever
  // any of it is.
  function zoneOf(areas, frame, a) {
    const { zones } = builtOf(areas);
    let zone = zones.get(a);
    if (zone) return zone;
    const own = anchorsOf(a);
    const [minX, minY, maxX, maxY] = areaBox(a);
    const over = a.kind === "radiation-low" ? areas.filter((o) => {
      if (o.kind !== "radiation-high") return false;
      const [x0, y0, x1, y1] = areaBox(o);
      return x0 < maxX && x1 > minX && y0 < maxY && y1 > minY;
    }) : [];
    let { spots } = own;
    if (over.length || minX < frame.minX || maxX > frame.maxX || minY < frame.minY || maxY > frame.maxY) {
      ({ spots } = anchorsOf(a, frame, over));
      if (!spots.length && over.length) ({ spots } = anchorsOf(a, frame)); // wholly under a high zone
    }
    zones.set(a, (zone = { half: own.half, spots }));
    return zone;
  }

  // What a kind is painted from, in world units: worked out when the kind is first shown, and kept. `areas` is one map's list within its frame:
  // another frame gives another list (areasOf).
  function kindOf(areas, frame, kind) {
    const built = builtOf(areas);
    let made = built.kinds.get(kind);
    if (made) return made;
    const of = areas.filter((a) => a.kind === kind);
    const style = HAZARD_STYLE[kind];
    if (style.haze) {
      if (!built.haze) { // the two radiation kinds are one haze
        const radiation = areas.filter((a) => HAZARD_STYLE[a.kind].haze);
        const side = Math.max(HAZE.least, Math.min(HAZE.side, Math.round(Math.sqrt(HAZE.pixels / radiation.length))));
        built.haze = groups(radiation).map((group) => hazeGroup(group, side));
      }
      made = { haze: built.haze, zones: of.map((a) => zoneOf(areas, frame, a)) };
    } else {
      made = { fill: ringPath(of), half: usual(of) };
      // where the symbols go: the middles of drumsand's circles; for quicksand each cluster's patches, the points inside one found when it is tried
      if (kind === "drumsand") made.middles = of.map((a) => middlesOf(a, made.half, frame));
      else made.clusters = patchClusters(of, frame).map((patches) => patches.map((area) => {
        const [minX, minY, maxX, maxY] = areaBox(area);
        return { area, narrow: Math.min(maxX - minX, maxY - minY), spots: null };
      }));
    }
    built.kinds.set(kind, made);
    return made;
  }

  // The areas are painted on a picture of their own, of the chart's size, and every frame copies it. They are painted again only when the view, the
  // size, the list, a switch, the search or the highlight changes, or a picture that goes on them arrives: a still map costs one copy.
  let layer = null; // { canvas, ctx, areas, key, pictures }

  // Quicksand's stripes (5 px at 45 degrees, 12 px apart): their size is the screen's, at any zoom, and they are fixed to the ground, so that they
  // move with it.
  let striped = null;
  function stripes(g) {
    if (!striped) {
      const c = document.createElement("canvas");
      c.width = 17; c.height = 17;
      const t = c.getContext("2d");
      t.strokeStyle = SAND; t.lineWidth = 5;
      for (const k of [0, 17, 34]) { t.beginPath(); t.moveTo(k + 1, -1); t.lineTo(k - 18, 18); t.stroke(); }
      striped = g.createPattern(c, "repeat");
    }
    return striped;
  }

  // One fill with a pattern, taken back to screen pixels (a clip of hundreds of shapes costs much more without a graphics card).
  function fillPattern(g, pattern, path, alpha) {
    pattern?.setTransform?.({ a: 1 / cam.zoom, d: 1 / cam.zoom });
    g.globalAlpha = alpha; g.fillStyle = pattern; g.fill(path);
  }

  function paintArea(g, style, path, strength) {
    g.save();
    const k = cam.zoom * dpr; // the paths are in world units: the same place cam.toScreen gives
    g.setTransform(k, 0, 0, k, (cam.ox - cam.cx * cam.zoom) * dpr, (cam.oy - cam.cy * cam.zoom) * dpr);
    let alpha = style.fillAlpha;
    if (style.lighter) {
      const { alpha: to, from, full } = style.lighter;
      alpha += (to - alpha) * Math.max(0, Math.min(1, (2 * path.half * cam.zoom - from) / (full - from)));
    }
    g.globalAlpha = strength * alpha; g.fillStyle = style.fill; g.fill(path.fill);
    if (style.stripes) fillPattern(g, stripes(g), path.fill, strength * 0.5);
    if (style.outline) {
      g.globalAlpha = strength * 0.85; g.strokeStyle = SAND_EDGE;
      g.lineJoin = "round"; g.lineWidth = EDGE_PX / cam.zoom; g.setLineDash([]); g.stroke(path.fill);
    }
    g.restore();
  }

  // What is put on the areas is noted in `taken`, as [x, y, how far it reaches] on screen, and nothing is put over it: the radiation pictures
  // first, then the drums, then the spirals. All are part of the areas' canvas, so every mark lies over them.
  const clear = (taken, x, y, r) => taken.every(([u, v, s]) => Math.hypot(x - u, y - v) >= r + s);
  const within = (frame, x, y, r) => x - r / cam.zoom >= frame.minX && x + r / cam.zoom <= frame.maxX && y - r / cam.zoom >= frame.minY && y + r / cam.zoom <= frame.maxY;
  function stamp(g, bitmap, sx, sy, size, strength) {
    if (sx < -size || sy < -size || sx > cam.w + size || sy > cam.h + size) return;
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = strength;
    g.drawImage(bitmap, sx - size / 2, sy - size / 2, size, size);
    g.restore();
  }

  // A drum in the middle of every drumsand circle. Where two of one area would lie over one another, the one in the deeper circle stays.
  function paintDrums(g, sand, bitmap, strength, frame, taken) {
    const base = drumSize(2 * sand.half * cam.zoom);
    for (const middles of sand.middles) {
      const drums = [];
      for (const [x, y, depth] of [...middles].sort((a, b) => b[2] - a[2])) {
        const size = depth < 0.75 * sand.half ? Math.min(base, drumSize(2 * depth * cam.zoom)) : base; // a smaller circle than usual has a smaller drum
        const at = cam.toScreen(x, y);
        if (drums.every((d) => Math.hypot(d.at[0] - at[0], d.at[1] - at[1]) >= DRUM.reach * (d.size + size))) drums.push({ x, y, size, at });
      }
      for (const { x, y, size, at: [sx, sy] } of drums) {
        const r = DRUM.reach * size;
        if (size < DRUM.least || !within(frame, x, y, r) || !clear(taken, sx, sy, r)) continue;
        taken.push([sx, sy, r]);
        stamp(g, bitmap, sx, sy, size, strength);
      }
    }
  }

  // A spiral on its plate once for each cluster of quicksand patches: on the first of its patches that can hold it, on a free point inside. It covers
  // at most 0.7 of the patch's narrow side, so that a small patch is still seen round it.
  function paintSpirals(g, sand, bitmap, most, strength, frame, taken) {
    for (const patches of sand.clusters) {
      for (const patch of patches) {
        const size = Math.min(most, 0.7 * patch.narrow * cam.zoom);
        if (size < DRUM.least) continue;
        patch.spots ||= anchorsOf(patch.area, frame).spots;
        const spot = patch.spots.find(([x, y]) => within(frame, x, y, size / 2) && clear(taken, ...cam.toScreen(x, y), size / 2));
        if (!spot) continue;
        const [sx, sy] = cam.toScreen(...spot);
        taken.push([sx, sy, size / 2]);
        stamp(g, bitmap, sx, sy, size, strength);
        break;
      }
    }
  }

  // The radiation picture, once on each radiation zone, on a point inside it: the high zones first, a low zone's clear of them. Its size is a
  // marker's, which does not grow without bound.
  function paintPictures(g, shown, pic, size, frame, taken) {
    const reach = size / 2 / cam.zoom; // the picture lies wholly inside the frame
    for (const [, path, strength] of [...shown].reverse()) { // the high zones first
      for (const zone of path.zones || []) {
        if (2 * zone.half * cam.zoom < size) continue; // smaller on screen than the picture: it would only cover the zone
        const free = ([x, y]) => {
          if (x - reach < frame.minX || x + reach > frame.maxX || y - reach < frame.minY || y + reach > frame.maxY) return false;
          return clear(taken, ...cam.toScreen(x, y), size / 2);
        };
        const spot = zone.spots.find(free);
        if (!spot) continue;
        const [sx, sy] = cam.toScreen(...spot);
        taken.push([sx, sy, size / 2]);
        stamp(g, pic, sx, sy, size, strength);
      }
    }
  }

  function drawHazards(areas) {
    if (!canvas.width || !canvas.height) return; // a browser throws at a copy of a picture with no size
    const frame = store.s.mapDef.bounds;
    const { present } = builtOf(areas);
    const shown = HAZARD_KINDS.filter((kind) => present.has(kind) && areaShown(kind, view.off, view.tokens))
      .map((kind) => [kind, kindOf(areas, frame, kind), hoverHas(areaRowKey(kind)) ? 1 : 0.16]);
    if (!shown.length) return;
    const radiation = shown.find(([, path]) => path.zones);
    const size = markerSize(cam.zoom / cam.fitZoom);
    const pic = radiation ? paint.bitmap(areaRowKey(radiation[0]), paintOf(), sideFor(size)) : null; // null until it has arrived
    const [drumsand, quicksand] = ["drumsand", "quicksand"].map((kind) => shown.find(([k]) => k === kind));
    const drum = drumsand ? paint.bitmap(areaRowKey("drumsand"), paintOf(), 128, "bare") : null;
    const spiral = quicksand ? paint.bitmap(areaRowKey("quicksand"), paintOf(), sideFor(size), "symbol") : null;
    const pictures = [pic, drum, spiral];
    const key = [canvas.width, canvas.height, dpr, paintOf(), cam.cx, cam.cy, cam.zoom, cam.ox, cam.oy, frame.minX, frame.maxX, frame.minY, frame.maxY, ...shown.map(([kind, , strength]) => `${kind} ${strength}`)].join("|");
    if (!layer) { const c = document.createElement("canvas"); layer = { canvas: c, ctx: c.getContext("2d") }; }
    if (layer.areas !== areas || layer.key !== key || pictures.some((p, i) => layer.pictures?.[i] !== p)) {
      if (layer.canvas.width !== canvas.width || layer.canvas.height !== canvas.height) { layer.canvas.width = canvas.width; layer.canvas.height = canvas.height; }
      layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
      layer.ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Nothing is painted past the map's edge, as on the game's own map.
      layer.ctx.save();
      const k = cam.zoom * dpr;
      layer.ctx.setTransform(k, 0, 0, k, (cam.ox - cam.cx * cam.zoom) * dpr, (cam.oy - cam.cy * cam.zoom) * dpr);
      layer.ctx.beginPath();
      layer.ctx.rect(frame.minX, frame.minY, frame.maxX - frame.minX, frame.maxY - frame.minY);
      layer.ctx.clip();
      // the radiation under the sand: its two kinds are one haze
      if (radiation) {
        const of = (kind) => shown.find(([k]) => k === kind)?.[2] || 0;
        paintHaze(layer.ctx, radiation[1].haze, of("radiation-low"), of("radiation-high"), (a) => zoneOf(areas, frame, a));
      }
      for (const [kind, path, strength] of shown) if (!path.haze) paintArea(layer.ctx, HAZARD_STYLE[kind], path, strength);
      const taken = [];
      if (pic) paintPictures(layer.ctx, shown, pic, size, frame, taken);
      if (drum) paintDrums(layer.ctx, drumsand[1], drum, drumsand[2], frame, taken);
      if (spiral) paintSpirals(layer.ctx, quicksand[1], spiral, size, quicksand[2], frame, taken);
      layer.ctx.restore();
      layer.areas = areas;
      layer.key = key;
      layer.pictures = pictures;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
  }

  // The area under a screen point, named, or null.
  function areaAt(sx, sy) {
    const areas = areasNow();
    if (!areas) return null;
    const [x, y] = cam.toWorld(sx, sy);
    const frame = store.s.mapDef.bounds;
    if (x < frame.minX || x > frame.maxX || y < frame.minY || y > frame.maxY) return null; // past the map's edge there is nothing to name
    const kind = hazardAt(areas, x, y, (k) => areaShown(k, view.off, view.tokens));
    return kind ? { kind, title: AREA_TITLES[kind], detail: "Hazard area" } : null;
  }

  function stormsNow(list) {
    return list.filter((d) => d.item.cat === "storm" || d.item.cat === "coriolis");
  }

  // ---- the frame ----------------------------------------------------------------------
  function draw(perf, wall) {
    const skin = view.skin; // the theme: what is drawn (the survey desk, the radar rings); the paint says in which colours
    const S = SKINS[paintOf()];
    const reduced = view.reduced;
    const { w, h } = cam;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = S.base; ctx.fillRect(0, 0, w, h);
    const def = store.s.mapDef;
    if (!def) return;
    const b = def.bounds;
    const [x0, y0] = cam.toScreen(b.minX, b.minY);
    const [x1, y1] = cam.toScreen(b.maxX, b.maxY);

    // The table under the chart: faint ruled lines on the survey desk, so the margins read as a chart table, not as an empty strip.
    if (skin === "survey") drawDesk(S);

    // The picture, lifted off the table by a soft shadow.
    const bg = background(paintOf());
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    ctx.shadowColor = S.shadow.color;
    ctx.shadowBlur = S.shadow.blur; ctx.shadowOffsetY = S.shadow.dy;
    ctx.fillStyle = S.mapBack;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
    if (bg && view.layers.picture !== false) ctx.drawImage(bg, x0, y0, x1 - x0, y1 - y0);
    if (view.layers.iceShelf && def.overlays?.iceShelf) {
      const ice = image(def.overlays.iceShelf);
      if (ice) { ctx.globalAlpha = 0.9; ctx.drawImage(ice, x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1; }
    }
    if (!def.image) drawNoArt(S, x0, y0, x1, y1);

    // One clean rule round the chart.
    ctx.lineWidth = 1.5; ctx.strokeStyle = S.frame;
    ctx.strokeRect(x0 - 0.75, y0 - 0.75, x1 - x0 + 1.5, y1 - y0 + 1.5);

    if (skin === "thumper") { drawRadarRings(S, perf, reduced); drawVignette(S, perf, reduced, "under"); }
    if (def.grid && view.layers.grid) drawSectorGrid(S);
    const areas = areasNow();
    if (areas) drawHazards(areas); // #460: ground, so under the storms and every mark

    const objects = store.drawable(wall); // #346: the live objects are drawn as soon as the stream sends them; the places wait for their read
    const storms = stormsNow(objects);
    // The storm's cloud is the ground the static marks stand on, and a mark in it is drawn at a fifth of its strength (stormFade): so what the visitor sees of it is
    // that fifth. (Drawn over the marks instead, the cloud, near opaque at its centre, would leave a mark about 1 percent of its contrast, not a fifth; #98.)
    drawStorms(storms, S, perf, reduced);
    if (view.layers.trails) drawTrails(objects, S, wall);

    drawn = [];
    drawStatic(S, perf, storms, reduced);
    plates = [];
    liveLabels = [];
    const chips = [];
    drawLive(objects, S, perf, wall, storms, reduced, chips);
    drawStormHeadings(storms);
    if (!view.layers.labels) hoverNames();
    drawMine(S);
    const host = view.host?.drawable() || null; // #445: asked at every frame: null when out of date or of another copy
    if (host) drawHost(host, S);
    drawEruptions(S, perf, reduced);
    drawSelection(S, perf, objects, wall, reduced);
    drawOrigin(S);
    if (skin === "survey") drawVignette(S, perf, reduced, "over");
    drawPlates(S, chips);
    const notice = chartNotice({ hasPicture: Boolean(def.image), points: store.s.items.length + store.s.live.size, loaded: store.s.loadedStaticOnce || store.s.noStatic });
    const noticeTop = Math.max(y0, cam.inset.t) + 10;
    if (notice) drawNotice(S, (x0 + x1) / 2, noticeTop, notice);
    // In the middle of the free area, not of the chart: it must be in sight wherever the view is (#445), below the chart's own notice if that is there too.
    const hostTop = cam.inset.t + 10;
    const pick = view.pick?.drawable() || null; // #482: the pin of a sub-fief that is being added
    if (pick) drawPick(pick, S);
    const hostLine = pick?.asks ? (pick.mark ? "Press Enter to set the pin here." : "Click or tap the map where your base stands.") : view.host?.picking() ? "Pick a point: click or tap the map. Esc cancels." : host?.paused && host.items.length ? `This site's layers were read at ${readTime(host.readAt)}` : "";
    if (hostLine) drawNotice(S, cam.ox, notice && noticeTop < hostTop + 32 ? noticeTop + 32 : hostTop, hostLine, cam.fw - cam.side - 8);
  }

  // Ruled lines across the whole table, anchored on the chart centre.
  function drawDesk(S) {
    const step = 56;
    ctx.save();
    ctx.strokeStyle = S.desk; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = cam.ox % step; x < cam.w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, cam.h); }
    for (let y = cam.oy % step; y < cam.h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(cam.w, Math.round(y) + 0.5); }
    ctx.stroke();
    ctx.restore();
  }

  // No picture installed for this map (or none charted yet): a plain chart and a plain caption. Only Thumper draws rings on it: in Survey they look like
  // the range rings of a radar and mean nothing (#488).
  function drawNoArt(S, x0, y0, x1, y1) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    ctx.fillStyle = S.mapBack; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = S.gridLine; ctx.lineWidth = 1;
    const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const R = Math.hypot(x1 - x0, y1 - y0) / 2;
    for (let i = 1; view.skin === "thumper" && i <= 12; i += 1) {
      ctx.beginPath(); ctx.ellipse(cx, cy, (R * i) / 12, (R * i * 0.86) / 12, 0.4, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  // The notice goes on last, above the markers. A text wider than `most` is squeezed into it.
  function drawNotice(S, cx, top, text, most = Infinity) {
    ctx.save();
    ctx.font = `700 13px ${S.font}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const tw = Math.min(most, ctx.measureText(text).width + 20);
    ctx.fillStyle = S.chipBg; ctx.globalAlpha = 0.96; ctx.fillRect(cx - tw / 2, top, tw, 26);
    ctx.globalAlpha = 1; ctx.strokeStyle = S.chipEdge; ctx.lineWidth = 1; ctx.strokeRect(cx - tw / 2 + 0.5, top + 0.5, tw - 1, 25);
    ctx.fillStyle = S.chipInk; ctx.fillText(text, cx, top + 13.5, tw - 10);
    ctx.restore();
  }

  function drawRadarRings(S, perf, reduced) {
    const { w, h } = cam;
    const cx = cam.ox; const cy = cam.oy;
    ctx.save();
    ctx.strokeStyle = S.faint; ctx.fillStyle = S.ink; ctx.lineWidth = 1; ctx.font = '12px "Cascadia Mono", Consolas, ui-monospace, monospace';
    const diag = Math.hypot(w, h);
    for (const m of [250, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000]) {
      const r = m * 100 * cam.zoom;
      if (r < 36 || r > diag) continue;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      if (!store.s.mapDef?.chart) ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, cx + 4, cy - r - 3); // a chart's units are not distances (#366)
    }
    if (!reduced) {
      const a = ((perf / 7000) % 1) * TAU;
      if (ctx.createConicGradient) {
        const g = ctx.createConicGradient(a - 0.9, cx, cy);
        g.addColorStop(0, `rgba(${S.sweep},0)`); g.addColorStop(0.14, `rgba(${S.sweep},.16)`); g.addColorStop(0.1425, `rgba(${S.sweep},0)`); g.addColorStop(1, `rgba(${S.sweep},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, diag, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = `rgba(${S.sweep},.5)`;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * diag, cy + Math.sin(a) * diag); ctx.stroke();
    }
    ctx.restore();
  }

  // The Deep Desert's lettered grid as the reference map draws it (#130): thin lines of one weight and each square's name at its top left corner in plain outlined
  // text, under the marks. The square under the pointer is not drawn on the map (it is in the status bar), and nothing here is a pointer target.
  function drawSectorGrid(S) {
    const toScreen = cam.toScreen;
    ctx.save();
    ctx.lineWidth = 1; ctx.strokeStyle = S.gridEdge;
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of sectorLines({ grid: SECTOR_GRID, toScreen })) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    ctx.stroke();
    ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.lineJoin = "round"; ctx.lineWidth = 3;
    for (const n of sectorNames({ grid: SECTOR_GRID, toScreen, w: cam.w, h: cam.h })) {
      ctx.font = `bold ${n.size.toFixed(1)}px system-ui, sans-serif`;
      ctx.strokeStyle = "rgba(40, 28, 10, 0.85)"; ctx.strokeText(n.text, n.x, n.y);
      ctx.fillStyle = "#f2dc9a"; ctx.fillText(n.text, n.x, n.y);
    }
    ctx.restore();
  }

  // The word beside a breach ("Breaching" only) on a solid plate in the sector chips' style, so it reads over
  // the picture. It takes the first spot (below, above, beside, then the corners) that keeps clear of the other labels and the
  // sector chips and stays inside the chart. When the view is so wide that no such spot exists (a phone showing a whole map: a
  // sector is narrower than the plate), it takes the spot with the least overlap. Plates are drawn after the chips, so a plate is
  // never hidden under one.
  let plates = [];
  let liveLabels = []; // names of the hovered or selected mark (worms and storms have no permanent name), drawn after the sector plates (see drawLiveLabels)
  function breachPlate(text, sx, sy, r, S, boxes, chips, alpha) {
    ctx.save();
    ctx.font = `700 12px ${S.font}`;
    const w = Math.ceil(ctx.measureText(text).width) + 10; const hgt = 18;
    ctx.restore();
    const d = r * 0.7 + 2;
    const spots = [[sx - w / 2, sy + r + 3], [sx - w / 2, sy - r - 3 - hgt], [sx + r + 4, sy - hgt / 2], [sx - r - 4 - w, sy - hgt / 2],
      [sx + d, sy + d], [sx - d - w, sy + d], [sx + d, sy - d - hgt], [sx - d - w, sy - d - hgt], [sx - w / 2, sy + r + 3 + hgt + 3], [sx - w / 2, sy - r - 3 - 2 * hgt - 3]];
    const rects = [...boxes, ...chips.map((c) => ({ l: c.px, t: c.py, r: c.px + c.w, b: c.py + c.hgt }))];
    const area = (p, o) => Math.max(0, Math.min(p.r, o.r) - Math.max(p.l, o.l)) * Math.max(0, Math.min(p.b, o.b) - Math.max(p.t, o.t));
    const lo = { x: cam.inset.l + 2, y: cam.inset.t + 2 }; const hi = { x: cam.w - cam.inset.r - 2, y: cam.h - cam.inset.b - 2 };
    let best = null;
    for (const [x, y] of spots) {
      const px = Math.min(hi.x - w, Math.max(lo.x, x)); const py = Math.min(hi.y - hgt, Math.max(lo.y, y));
      const box = { l: px, t: py, r: px + w, b: py + hgt };
      const cost = rects.reduce((n, o) => n + area({ l: box.l - 2, t: box.t - 2, r: box.r + 2, b: box.b + 2 }, o), 0) + Math.hypot(px + w / 2 - sx, py + hgt / 2 - sy) * 0.01;
      if (!best || cost < best.cost) best = { cost, px, py, box };
      if (cost < 1) break;
    }
    boxes.push(best.box);
    plates.push({ text, px: best.px, py: best.py, w, hgt, a: ctx.globalAlpha * alpha });
  }

  // The names beside live marks go on top of the sector plates: a plate hid half of "Sandworm" on a phone showing a whole map.
  // chips is what the plates cover (the spot that covers least wins); another label in the way still suppresses a name.
  // Labels is off to start. The hovered or selected mark still gets its name, drawn with the live names (with Labels on, the
  // ordinary rules draw it, so nothing is drawn twice).
  function hoverNames() {
    for (const d of drawn) {
      const it = d.item;
      if (!it || d.cluster || (view.hoverUid !== it.uid && view.selectedUid !== it.uid)) continue;
      liveLabels.push({ text: labelFor(it), sx: d.sx, sy: d.sy, r: d.r, boxes: [] });
    }
  }

  function drawLiveLabels(S, chips) {
    if (!liveLabels.length) return;
    ctx.save();
    ctx.font = `600 12px ${S.font}`;
    const bounds = { l: cam.inset.l + 2, t: cam.inset.t + 2, r: cam.w - cam.inset.r - 2, b: cam.h - cam.inset.b - 2 };
    const covered = chips.map((c) => ({ l: c.px, t: c.py, r: c.px + c.w, b: c.py + c.hgt }));
    for (const { text, sx, sy, r, boxes } of liveLabels) {
      const w = ctx.measureText(text).width + 6; const h = 15;
      const spot = pickLabelSpot({ w, h, sx, sy, r, labels: boxes, plates: covered, bounds });
      if (!spot) continue;
      boxes.push({ l: spot.l, t: spot.t, r: spot.l + w, b: spot.t + h });
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      ctx.lineWidth = 3; ctx.strokeStyle = S.labelHalo; ctx.strokeText(text, spot.l + w / 2, spot.t + 1);
      ctx.fillStyle = S.label; ctx.fillText(text, spot.l + w / 2, spot.t + 1);
    }
    ctx.restore();
    liveLabels = [];
  }

  function drawPlates(S, chips = []) {
    drawLiveLabels(S, chips);
    ctx.save();
    ctx.font = `700 12px ${S.font}`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    for (const { text, px, py, w, hgt, a } of plates) {
      ctx.globalAlpha = a; ctx.fillStyle = S.chipBg;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(px, py, w, hgt, 4); else ctx.rect(px, py, w, hgt); ctx.fill();
      ctx.strokeStyle = S.chipEdge; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = S.chipInk; ctx.fillText(text, px + 5, py + hgt / 2 + 0.5);
    }
    ctx.restore();
    plates = [];
  }

  // A storm is a cloud over the area it covers. The game reports a storm as a point only, so it is drawn as a circle there, with the size a storm really has
  // (about 8.5 km across in the Deep Desert; Hagga Basin's are smaller; nothing is known for the polar cap, so the Deep Desert's size is used). The server
  // publishes that size (KYNES_STORM_RADIUS_UU) and the page scales it for the map. Survey draws the cloud itself; Thumper washes it amber and adds static
  // and scan lines (stormCloud.js). Marks are drawn on top of it; a static mark inside the storm is dimmed to a fifth of its strength (stormFade), the net look of a storm covering what it flies over.
  const STORM_MAP_SCALE = { HaggaBasin: 0.74 };
  function stormRadiusUu() { return (store.s.config?.stormRadiusUu || 424000) * (STORM_MAP_SCALE[store.s.mapKey] ?? 1); }
  let stormCloud = null;
  // The colour of a storm's trail and of its dot when the picture is missing: sand, or on the Polar Sink the white-blue of a blizzard.
  const stormInk = (S) => (stormLook(store.s.mapKey) === "polar" ? (paintOf() === "thumper" ? "rgba(170,225,255,.85)" : "rgba(76,124,168,.95)") : S.sand);
  // One arrow per storm that has a reported heading (#133), drawn after the marks so it is above the cloud and everything else; it follows the storm's own switch.
  function drawStormHeadings(storms) {
    for (const d of storms) {
      if (!visible(d.item) || typeof d.item.h !== "number") continue;
      const [sx, sy] = cam.toScreen(d.x, d.y);
      if (sx < -60 || sy < -60 || sx > cam.w + 60 || sy > cam.h + 60) continue;
      drawStormArrow(ctx, sx, sy, d.item.h);
    }
  }
  function drawStorms(storms, S, perf, reduced) {
    if (view.layers.stormArea === false) { stormCloud?.forget(new Set()); return; }
    if (!stormCloud) {
      const makeCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
      stormCloud = createStormCloud({ makeCanvas });
      // The game's own storm sheets, when the server has them (the cloud is complete without them).
      loadStormSheets({ makeCanvas, makeImage: (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("a storm sheet did not load")); i.src = src; }) }).then((ok) => { if (ok) onNeedFrame?.(); }).catch(() => {});
    }
    const Ruu = stormRadiusUu();
    const R = Ruu * cam.zoom;
    const zones = stormZones(store.s.mapKey); // the map's measured zone sizes (null for a map without them: one ellipse or circle of the radius setting)
    const reach = Math.max(R * 1.6 * 1.18, zones ? zones.extent * cam.zoom * 1.6 : 0);
    const look = stormLook(store.s.mapKey); // "polar" on the Polar Sink: a white-out, not a dust cloud
    const keep = new Set();
    const inView = [];
    for (const d of storms) {
      if (!visible(d.item)) continue;
      const [sx, sy] = cam.toScreen(d.x, d.y);
      if (sx < -reach || sy < -reach || sx > cam.w + reach || sy > cam.h + reach) continue;
      const key = String(d.item.uid ?? d.item.id ?? keep.size);
      keep.add(key);
      inView.push({ key, sx, sy, R: zones && typeof d.item.h === "number" ? zones.strike * cam.zoom : R });
      stormCloud.draw(ctx, { key, sx, sy, R, Ruu, zones, heading: d.item.h, t: perf, skin: stormSkin(), look, reduced, width: cam.w, height: cam.h });
    }
    // One strike at a time for the whole view, in one of the storms on screen (never one clock per storm: the flash limit is for the page).
    stormCloud.strike(ctx, { t: perf, storms: inView, width: cam.w, height: cam.h, skin: stormSkin(), reduced, lightning: view.layers.lightning === true });
    stormCloud.forget(stormSkin() === "thumper" || look === "polar" ? keep : new Set()); // only Thumper and the Polar Sink keep a picture per storm
  }

  // Paths behind worms and storms: faint, thin, fading with age, and capped. One picked or hovered worm keeps its path
  // strong while the others dim. Objects followed on purpose keep their whole path, ramped along its length.
  function drawTrails(objects, S, wall) {
    const shown = [];
    for (const d of objects) {
      const history = d.item.cat === "worm" || d.item.cat === "storm";
      if (!(history || store.s.followTrails.has(d.item.id)) || !visible(d.item)) continue;
      shown.push({ d, history });
    }
    const pick = view.hoverUid || view.selectedUid;
    const dimming = Boolean(pick) && shown.some((e) => e.d.item.uid === pick);
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const { d, history } of shown) {
      const worm = d.item.cat === "worm";
      const pts = history
        ? fadeTrail(store.trailTimed(d.item.id, null, TRAIL_MAX_POINTS))
        : fadeTrail(store.trailTimed(d.item.id), { maxAgeMs: Infinity, maxPoints: 600 });
      if (pts.length < 2) continue;
      const focus = !dimming ? "none" : d.item.uid === pick ? "on" : "off";
      ctx.strokeStyle = d.item.cat === "storm" ? stormInk(S) : S.worm;
      ctx.setLineDash(worm || !history ? [] : [4, 5]);
      const on = pts.map((p) => cam.toScreen(p.x, p.y));
      const bends = smoothTrail(on); // a smooth path through every reported position (#327), one piece for each step
      for (let i = 1; i < pts.length; i += 1) {
        const { alpha, width } = trailStroke(pts[i].k, { worm, focus });
        if (alpha >= 0.02) {
          ctx.globalAlpha = alpha; ctx.lineWidth = width;
          ctx.beginPath(); ctx.moveTo(on[i - 1][0], on[i - 1][1]); ctx.bezierCurveTo(...bends[i - 1], on[i][0], on[i][1]); ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  function labelFor(item) { return item.spent ? `${item.title} (spent)` : item.title; }

  // The static places that are switched on and match the search. Rebuilt only when the places, the switched-off kinds or the
  // search words change, so a frame never walks 25,000 hidden ones.
  const NO_OFF = new Set();
  let shownCache = { list: null, sig: "", all: [], budget: [], fixed: [] };
  function shownLists() {
    const list = store.s.items;
    const sig = `${view.off.size}|${[...view.off].join(",")}|${view.tokens.join(" ")}|${store.s.coverSig}|${store.s.moves}`;
    const areas = areasNow();
    if (shownCache.list !== list || shownCache.sig !== sig || shownCache.areas !== areas) {
      const asAreas = areas ? rowCounts(areas) : null; // #460: a kind drawn as areas has no dots
      const all = [];
      const budget = [];
      // the places that are not resources, switched on or not: their grid and rings are settled from all of them, so no switch moves another marker (#407)
      const fixed = [];
      // What the cell width is settled from: what is shown, plus every resource that matches the search whether its switch is on or not, so the
      // groups of one resource are the same whichever other resources are switched on (the budget holds for the worst case, all of them on).
      for (const item of list) {
        if (asAreas?.has(item.kk)) continue;
        const res = Boolean(item.kk && item.kk.startsWith("res-"));
        if (!res && itemShown(item, NO_OFF, view.tokens)) fixed.push(item);
        const twin = store.s.covered?.get(item.uid);
        if (twin && visible(twin)) continue; // the live field draws this place (#377)
        if (visible(item)) { all.push(item); if (res) budget.push(item); } else if (res && itemShown(item, NO_OFF, view.tokens)) budget.push(item);
      }
      shownCache = { list, sig, areas, all, budget, fixed };
    }
    return shownCache;
  }

  // More marks than this on screen are grouped into counted markers at any zoom, so a map with tens of thousands of nodes still
  // draws in a few milliseconds. A search with only a few matches is never grouped: each match is drawn where it is.
  const TOUCHING = 1 / 130; // of the map's width: about half an icon at four times the whole map, the nearest zoom with groups (giveWays)
  const MAX_SINGLE_MARKS = 2500;
  const FEW_MATCHES = 150;
  const clusterCache = createClusterCache(CLUSTER_STEPS, { cap: CELL_CAP, exempt: (kk) => isHostile(kk) || isLandmark(kk) || kk.startsWith("spice-"), own: (kk) => kk.startsWith("res-"), priority: (kk) => (kk.startsWith("spice-") ? 0 : 1), moves: (kk) => !kk.startsWith("spice-"), base: (kk) => kk === FIEF_KIND });
  let onscreen = { idx: new Int32Array(1024), sx: new Float32Array(1024), sy: new Float32Array(1024) };
  let lastLevel = -1; // the zoom level and the cell of the last frame: a zoom that hovers on a boundary keeps them (hysteresis)
  let lastCell = 0;
  let drawnCell = 0; // the cell width of the last frame after the budget grew it (0: no grouping)

  // The size of a marker: the same picture and size for every kind, a little larger as the view closes in. A landmark is larger.
  const markerWidth = (z) => 20 + Math.min(10, 2.5 * Math.log2(Math.max(1, z)));
  const markerSize = (z) => Math.round(markerWidth(z));
  const LANDMARK_PLUS = 6;
  const PLATE_PLUS = 4; // a plate leaves room in its square for its rims, so it is drawn a little larger to look as large as the others
  const isSpice = (kk) => kk.startsWith("spice-");
  // The picture of a mark, in px: a spice field by its size class; a group by its count (a lone place is the base size, a landmark larger).
  const markPx = (g, size, z) => (g.fold ? size : isSpice(g.kk) ? fieldPx(g.sub, z) : groupPx((isLandmark(g.kk) ? size + LANDMARK_PLUS : size) + (g.big ? LARGE_CAVE_PLUS : 0), g.shown ?? g.n, z));
  // The same before rounding, for how far icons give way; `size` is then markerWidth(z).
  const markWidth = (g, size, z) => (g.fold ? size : isSpice(g.kk) ? fieldWidth(g.sub, z) : groupWidth((isLandmark(g.kk) ? size + LANDMARK_PLUS : size) + (g.big ? LARGE_CAVE_PLUS : 0), g.shown ?? g.n, z));
  const sideFor = (size) => (size * dpr > 64 ? 128 : 64);

  // One marker: the registry's picture of the kind in this skin, or a dot (see dotPaint) when the kind has none or the view is too
  // wide for pictures. Returns the radius it takes up.
  function drawMark(kk, sx, sy, size, dot) {
    const pic = dot ? null : paint.bitmap(kk, paintOf(), sideFor(size));
    if (pic) { ctx.drawImage(pic, sx - size / 2, sy - size / 2, size, size); return size / 2; }
    const r = dot ? 4 : size * 0.3;
    const d = dotPaint(kk, paintOf());
    ctx.fillStyle = d.fill; ctx.strokeStyle = d.stroke; ctx.lineWidth = d.width;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.fill(); ctx.stroke();
    return r;
  }

  // ---- the count plates --------------------------------------------------------------------------------------------------------
  // A plate hangs off the top right corner of its marker, so it covers about a quarter of the picture, never the glyph. The plates
  // of a frame are collected, then drawn largest last; one that would lie mostly under a bigger one is not drawn, except the "1" of a lone place, which is dropped only when another plate sits on exactly the same spot (the larger count stays). A plate is
  // painted once per text and skin and then copied.
  const PLATE_H = 16;
  // A plate more than this share under a bigger one moves to another corner of its marker; it is dropped only if it still lies half under one.
  const PLATE_NUDGE_SHARE = 0.2;
  const plateCache = new Map();
  const counts = [];
  const plateWidth = (text) => Math.max(18, Math.round(text.length * 7.4 + 8));

  function plateBitmap(text, danger, S) {
    const key = `${paintOf()}|${dpr}|${danger ? 1 : 0}|${text}`;
    let c = plateCache.get(key);
    if (c) return c;
    if (plateCache.size > 600) plateCache.clear();
    const w = plateWidth(text);
    c = document.createElement("canvas");
    c.width = Math.ceil(w * dpr); c.height = Math.ceil(PLATE_H * dpr);
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.font = `700 12px ${S.font}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = S.chipBg;
    g.beginPath(); if (g.roundRect) g.roundRect(0.75, 0.75, w - 1.5, PLATE_H - 1.5, 5); else g.rect(0.75, 0.75, w - 1.5, PLATE_H - 1.5); g.fill();
    g.lineWidth = 1.5; g.strokeStyle = danger ? PAINT[paintOf()].hostile : S.ink; g.stroke();
    g.fillStyle = S.chipInk; g.fillText(text, w / 2, PLATE_H / 2 + 0.5);
    plateCache.set(key, c);
    return c;
  }

  // `x, y` is the marker's centre and `size` its picture, so the plate follows the picture's corner as it grows; `must` is for the
  // folded "+N" plate, which is never culled.
  function addPlate(text, n, x, y, size, danger, alpha, must = false, top = false) {
    if (!top && !view.layers.counts) return; // no numbers on the chart unless Show counts is on; the size letter of a spice field stays
    const w = plateWidth(text);
    counts.push({ text, n, w, ax: x, ay: y, cx: x + size / 2 + w / 2 - 6, cy: y - size / 2 - 2, danger, alpha, must, top });
  }

  function flushPlates(S) {
    counts.sort((a, b) => (a.must === b.must ? b.n - a.n : a.must ? -1 : 1)); // the plates that must show, then the biggest counts, first
    const kept = [];
    const grid = new Map();
    // Does plate p lie more than `share` of its area under a plate already kept? A lone place's "1" is never lost to a neighbour's
    // plate: only a plate on the very same spot (the larger count is kept) clashes with it.
    const clashes = (p, share) => {
      const gx = Math.floor(p.cx / 32); const gy = Math.floor(p.cy / 16);
      for (let ix = gx - 2; ix <= gx + 2; ix += 1) {
        for (let iy = gy - 1; iy <= gy + 1; iy += 1) {
          const list = grid.get(ix * 65536 + iy);
          if (!list) continue;
          for (const o of list) {
            const ox = Math.min(p.cx + p.w / 2, o.cx + o.w / 2) - Math.max(p.cx - p.w / 2, o.cx - o.w / 2);
            const oy = Math.min(p.cy + PLATE_H / 2, o.cy + PLATE_H / 2) - Math.max(p.cy - PLATE_H / 2, o.cy - PLATE_H / 2);
            if (p.n === 1 ? Math.abs(p.ax - o.ax) < 1 && Math.abs(p.ay - o.ay) < 1 : ox > 0 && oy > 0 && ox * oy > share * Math.min(p.w, o.w) * PLATE_H) return true;
          }
        }
      }
      return false;
    };
    for (const p of counts) {
      let hide = false;
      if (!p.must && p.n === 1) hide = clashes(p, 0.5);
      else if (!p.must && clashes(p, PLATE_NUDGE_SHARE)) {
        // Collision: the plate tries the marker's other three corners before it gives up its place. A count is only dropped when it
        // would lie mostly under a bigger one wherever it goes (the counts of the plates drawn still add up).
        const home = [p.cx, p.cy];
        const size = (p.cx - p.ax - p.w / 2 + 6) * 2;
        let placed = false;
        for (const [sx, sy] of [[-1, -1], [1, 1], [-1, 1]]) {
          p.cx = sx < 0 ? p.ax - size / 2 - p.w / 2 + 6 : home[0];
          p.cy = sy < 0 ? home[1] : p.ay + size / 2 + 2;
          if (!clashes(p, PLATE_NUDGE_SHARE)) { placed = true; break; }
        }
        if (!placed) { p.cx = home[0]; p.cy = home[1]; hide = clashes(p, 0.5); }
      }
      if (hide) continue;
      kept.push(p);
      const key = Math.floor(p.cx / 32) * 65536 + Math.floor(p.cy / 16);
      const list = grid.get(key);
      if (list) list.push(p); else grid.set(key, [p]);
    }
    // the biggest last, so it lies on top; the size letter of a spice field after all of them, so a count never covers it
    for (const letters of [false, true]) {
      for (let i = kept.length - 1; i >= 0; i -= 1) {
        const p = kept[i];
        if (Boolean(p.top) !== letters) continue;
        ctx.globalAlpha = p.alpha;
        ctx.drawImage(plateBitmap(p.text, p.danger, S), p.cx - p.w / 2, p.cy - PLATE_H / 2, p.w, PLATE_H);
      }
    }
    ctx.globalAlpha = 1;
    return kept;
  }

  // A storm dims what lies under it, steadily (#98): about a fifth of the strength inside the gust front, with a soft edge; see stormDim. It depends on
  // the mark's place and the storm's place only, so it does not change between frames unless the storm moves. Under two storms it is the stronger one.
  function stormFade(x, y, storms) {
    let a = 1;
    for (const st of storms) {
      if (st.item && !visible(st.item)) continue; // a storm that is hidden dims nothing
      a = Math.min(a, stormDim(stormZones(store.s.mapKey), st.item?.h, x - st.x, y - st.y, stormRadiusUu()));
    }
    return a;
  }

  const buckets = [[], [], [], [], [], []]; // regular, danger, landmark; groups before lone places in each

  function drawStatic(S, perf, storms, reduced) {
    if (store.s.ready === false) return; // #328: no places of a map that is still being read
    const z = cam.zoom / cam.fitZoom;
    const rect = { l: -40, t: -40, r: cam.w + 40, b: cam.h + 40 };
    const labelBoxes = [];
    const spotlight = spotlightOn();
    const lists = shownLists();
    const list = lists.all;
    lastLevel = levelIndexFor(z, lastLevel);
    const level = LEVELS[lastLevel];
    const size = markerSize(z);
    const { zoom, cx, cy, ox, oy } = cam;
    counts.length = 0;
    drawnCell = 0;
    const chartMap = Boolean(store.s.mapDef?.chart); // #326: a couple of dozen places, each shown on its own and named
    let cell = chartMap || (list.length <= FEW_MATCHES && view.tokens.length) ? 0 : cellWorld(level.px, zoom, lastCell);
    lastCell = cell;
    // The marks that fall on screen when nothing is grouped (indexes and positions in scratch arrays: nothing is allocated per mark).
    let count = 0;
    if (!cell) {
      if (onscreen.idx.length < list.length) onscreen = { idx: new Int32Array(list.length), sx: new Float32Array(list.length), sy: new Float32Array(list.length) };
      const { idx, sx: xs, sy: ys } = onscreen;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        const px = (item.x - cx) * zoom + ox; const py = (item.y - cy) * zoom + oy;
        if (!(px >= rect.l && py >= rect.t && px <= rect.r && py <= rect.b)) continue;
        idx[count] = i; xs[count] = px; ys[count] = py; count += 1;
      }
      if (count > MAX_SINGLE_MARKS) { cell = cellWorld(44, zoom); lastCell = 0; }
    }
    const manyHalos = (cell ? 0 : count) > 400; // a halo per mark is for a handful, not for hundreds

    // One place on its own, at its exact position. A resource node carries its count, 1, like any group.
    const single = (item, sx, sy) => {
      const on = !spotlight || lit(item);
      let alpha = on ? 1 : 0.16;
      alpha *= stormFade(item.x, item.y, storms);
      const labelOk = alpha > 0.5;
      // A spent resource node is drawn dim: it is there, and back in a while.
      if (item.spent && on) alpha *= SPENT_ALPHA;
      ctx.globalAlpha = alpha;
      const landmark = isLandmark(item.kk);
      const spice = item.group === "spice";
      const msize = spice ? fieldPx(item.sub, z) : (landmark ? size + LANDMARK_PLUS : size) + (bigCave(item) ? LARGE_CAVE_PLUS : 0) + (markLift(item.kk) ? PLATE_PLUS + (view.hoverUid === item.uid || view.selectedUid === item.uid ? 4 : 0) : 0); // a cave is a landmark (+6); a large cave is 8 more
      const lift = level.dots ? 0 : markLift(item.kk) * msize; // a plate stands on its place: the pointer's tip is at (sx, sy), the rest above it
      const placeY = sy;
      sy -= lift;
      if (lift && view.hoverUid === item.uid) glow(sx, sy, msize);
      const r = drawMark(item.kk, sx, sy, msize, level.dots);
      if (on && spotlight && !manyHalos) halo(sx, sy, Math.max(r, 7) * 2.4, CATEGORIES[item.cat].color, perf, reduced);
      ctx.globalAlpha = 1;
      if (item.group === "resource") addPlate("1", 1, sx, sy, level.dots ? 8 : msize, false, alpha);
      drawn.push({ item, sx, sy, r: Math.max(r, 12), lift });
      const bigLabel = CATEGORIES[item.cat].landmark;
      // With Labels on, a lone place is named from a modest zoom up (the label spots keep names clear of one another and of the plates); a resource node is not named (its count says it)
      const wantLabel = (view.layers.labels || chartMap) && labelOk && (chartMap || ((landmark && z >= 1.2) || (bigLabel && z >= 1.6) || (item.group !== "resource" && z >= 2.2)) || (spotlight && on && z >= 1.2) || view.hoverUid === item.uid || view.selectedUid === item.uid);
      if (wantLabel) label(labelFor(item), sx, (lift ? placeY : sy + r) + 3, S, labelBoxes);
    };

    if (!cell) {
      for (let n = 0; n < count; n += 1) single(list[onscreen.idx[n]], onscreen.sx[n], onscreen.sy[n]);
    } else {
      // The place picked (or searched for) is drawn on its own, so its group does not count it twice.
      const picked = view.selectedUid && !store.s.covered?.has(view.selectedUid) && store.s.byUid.get(view.selectedUid);
      // The cell grows while the view would hold more markers than it can show (decided from the whole map's markers and the part of
      // the map in view, so it depends on the zoom and never on where the view is panned).
      const b = store.s.mapDef.bounds;
      const share = Math.min(1, (cam.w * cam.h) / (zoom * zoom) / Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY)));
      // The cell is settled from counts first, so a zoom step builds the groups once, at the width it will use.
      // Until the worst case (every resource on) fits the budget: no fixed number of doublings, so the cap holds however the nodes crowd (a cell as wide as the map is one mark per kind).
      const mapSpan = Math.max(b.maxX - b.minX, b.maxY - b.minY);
      // The fixed places (dangers, landmarks, spice fields and the rest that is not a resource) sit on a grid of their own, settled from themselves alone:
      // two sietches that share the same fixed places show them the same, whatever their resource rows count (issue 232).
      let fixedCell = cell;
      for (let grow = 0; grow < 16 && fixedCell < mapSpan * 2 && clusterCache.budget(lists.fixed, `${lists.sig}|fixed`, fixedCell) * share > MAX_MARKERS; grow += 1) fixedCell *= 2;
      // The resources get what is left of the budget (never less than half of it), so the view as a whole still holds about MAX_MARKERS.
      const resBudget = Math.max(MAX_MARKERS / 2, MAX_MARKERS - clusterCache.budget(lists.fixed, `${lists.sig}|fixed`, fixedCell) * share);
      for (let grow = 0; grow < 16 && cell < mapSpan * 2 && clusterCache.budget(lists.budget, lists.sig, cell) * share > resBudget; grow += 1) cell *= 2;
      drawnCell = cell;
      let entry = clusterCache.get(list, lists.sig, cell, fixedCell, lists.fixed, mapSpan * TOUCHING);
      // The budget above is an estimate for an even spread. When the nodes are crowded into a few places the groups in view can still be too many: widen the cell
      // until they fit, so the cap holds however the nodes lie (only the resource marks that fall in view are counted: spice fields and other fixed markers never coarsen them).
      const inView = (e) => { let n = 0; for (const g of e.marks) { if (!g.kk.startsWith("res-")) continue; const px = (g.at.x - cx) * zoom + ox; const py = (g.at.y - cy) * zoom + oy; if (px >= rect.l && py >= rect.t && px <= rect.r && py <= rect.b) n += 1; } return n; };
      for (let more = 0; more < 10 && cell < mapSpan * 2 && inView(entry) > MAX_MARKERS; more += 1) { cell *= 2; entry = clusterCache.get(list, lists.sig, cell, fixedCell, lists.fixed, mapSpan * TOUCHING); }
      drawnCell = cell;
      const pickedCell = picked && picked.kk.startsWith("res-") ? cell : fixedCell; // the grid the picked place is on
      const pickedKey = picked && visible(picked) ? Math.floor(picked.x / pickedCell) * 4194304 + Math.floor(picked.y / pickedCell) : null;
      const pickedGroup = pickedKey === null ? null : groupKey(picked); // not the kind alone: every spice field is a group of its own (#379)
      for (const k of buckets) k.length = 0;
      // Every group is drawn on its place; only where two icons lie on one another one of them gives way, by half its width at the most (#513). Which way is settled
      // once for these groups, for the whole map, so neither zooming nor moving the map turns it round. Among the fixed places it is settled with every row on, so
      // switching one moves no other (#407); a resource gives way to what is shown. Spice fields, members' bases and the place picked stay where they are.
      const held = pickedKey === null ? "" : picked.uid;
      if (entry.held !== held) {
        entry.held = held;
        const stay = []; const yieldTo = [];
        for (const g of entry.marks) {
          const mine = held !== "" && g.cell === pickedKey && g.gk === pickedGroup;
          const shown = g.n - (mine ? 1 : 0);
          if (g.shown !== shown) { g.shown = shown; g.wideAt = null; } // its width follows the count
          // the group of the place picked stands on another of its places while that one is drawn on its own
          const under = mine && g.at.x === picked.x && g.at.y === picked.y;
          const others = under ? g.items.filter((i) => i.x !== picked.x || i.y !== picked.y) : [];
          const at = others.length ? anchorOf(others) : g.at;
          g.x = at.x; g.y = at.y;
          if (g.shown < 1) continue;
          g.by = g.seat && !under ? g.seat : g; // whose way it goes
          (isSpice(g.kk) || g.kk === FIEF_KIND || g.by !== g ? stay : yieldTo).push(g);
        }
        giveWays(inOrder(yieldTo), cell, held ? [{ kk: picked.kk, sub: picked.sub, big: bigCave(picked), n: 1, x: picked.x, y: picked.y }, ...stay.map((g) => g.by)] : stay.map((g) => g.by), mapSpan * TOUCHING);
        entry.drawn = [...stay, ...yieldTo];
      }
      const width = markerWidth(z);
      const wide = (g) => { if (g.wideAt !== z) { g.wideAt = z; g.wide = markWidth(g, width, z); } return g.wide; };
      for (const g of entry.drawn) {
        const px = (g.x - cx) * zoom + ox; const py = (g.y - cy) * zoom + oy;
        if (!(px >= rect.l - 22 && py >= rect.t - 22 && px <= rect.r + 22 && py <= rect.b + 22)) continue; // no icon is further from its place than half the widest
        const off = offsetOf(g.by, zoom, wide);
        g.sx = px + off[0]; g.sy = py + off[1]; g.px = markPx(g, size, z);
        if (!(g.sx >= rect.l && g.sy >= rect.t && g.sx <= rect.r && g.sy <= rect.b)) continue;
        const pass = g.fold ? 0 : isLandmark(g.kk) ? 2 : isHostile(g.kk) ? 1 : 0;
        buckets[pass * 2 + (g.shown > 1 ? 0 : 1)].push(g); // groups of two or more first, so a lone place is never hidden under a group
      }
      for (const bucket of buckets) {
        // the biggest picture first, so a small one beside it is never hidden under it (the plates are drawn after all of them)
        bucket.sort((a, b) => b.px - a.px);
        for (const g of bucket) {
          const { sx } = g;
          let { sy } = g;
          const first = g.items[0];
          if (g.fold) {
            const on = hoverHas(g.topKk);
            // the plate wears the picture of the largest kind it holds, at a single place's size, with the +N on its corner
            ctx.globalAlpha = on ? 1 : 0.16;
            drawFoldStack(ctx, sx, sy, size, S);
            const fr = drawMark(g.topKk, sx, sy, size, level.dots);
            ctx.globalAlpha = 1;
            addPlate(`+${badgeText(g.shown)}`, 0, sx, sy, size, false, on ? 1 : 0.16, true);
            drawn.push({ cluster: true, fold: true, kk: "fold", topKk: g.topKk, topN: g.topN, topLabel: g.topItem ? (g.topItem.kindLabel || g.topItem.title) : "", n: g.n, kinds: g.kinds, label: `${g.kinds} more kinds`, items: [], sx, sy, r: Math.max(fr + 6, 14), x: g.x, y: g.y, of: g });
            continue;
          }
          const on = hoverHas(g.kk, g.items?.[0]?.sz);
          let alpha = on ? 1 : 0.16;
          alpha *= stormFade(g.x, g.y, storms);
          if (g.n === 1) { single(first, sx, sy); continue; }
          if (g.sp === g.n && on) alpha *= SPENT_ALPHA;
          ctx.globalAlpha = alpha;
          // a group is drawn larger the more places it holds, at every zoom
          const msize = g.px;
          if (!level.dots) sy -= markLift(g.kk) * msize;
          const r = drawMark(g.kk, sx, sy, msize, level.dots);
          if (on && view.hoverKind && entry.markers <= 400) halo(sx, sy, Math.max(r, 7) * 2.4, CATEGORIES[first.cat].color, perf, reduced);
          ctx.globalAlpha = 1;
          addPlate(badgeText(g.shown), g.shown, sx, sy, level.dots ? 8 : msize, isHostile(g.kk), alpha);
          drawn.push({ ...groupMark(g), sx, sy, r: Math.max(r + 6, 14), x: g.x, y: g.y, of: g });
        }
      }
      if (picked && visible(picked) && !drawn.some((d) => d.item === picked)) {
        const [px, py] = cam.toScreen(picked.x, picked.y);
        if (px >= rect.l && py >= rect.t && px <= rect.r && py <= rect.b) single(picked, px, py);
      }
    }
    lastPlates = flushPlates(S);
    // The keyboard focus: a ring round the marker the visitor stepped to. A mark of the framing page gets its ring where it is drawn (drawHost).
    if (view.focus && !view.focus.host) {
      // at the marker as it is drawn (one that gives way is a little off its place), else at the place itself
      const at = drawn.find((d) => d.kk === view.focus.kk && Math.abs((d.x ?? d.item?.x) - view.focus.x) < 1 && Math.abs((d.y ?? d.item?.y) - view.focus.y) < 1);
      const [fx, fy] = at ? [at.sx, at.sy] : cam.toScreen(view.focus.x, view.focus.y);
      ring(fx, fy, Math.max(21, (at?.r || 15) + 5), S); // clear of the picture, however big the group
    }
  }

  function ring(sx, sy, r, S) {
    ctx.save();
    ctx.lineWidth = 5; ctx.strokeStyle = S.base; ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2.5; ctx.strokeStyle = S.accent; ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.stroke();
    ctx.restore();
  }


  function halo(sx, sy, r, color, perf, reduced) {
    const pulse = reduced ? 0.5 : (Math.sin(perf / 380 + sx * 0.01) + 1) / 2;
    ctx.save();
    ctx.strokeStyle = color; ctx.globalAlpha = 0.5 + 0.35 * pulse; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, r * (0.62 + 0.12 * pulse), 0, TAU); ctx.stroke();
    ctx.restore();
  }

  // The light behind a plate the pointer is on.
  function glow(sx, sy, size) {
    const colour = PLATE_PAINT[paintOf()].frame;
    const g = ctx.createRadialGradient(sx, sy, size * 0.2, sx, sy, size);
    g.addColorStop(0, `${colour}b0`); g.addColorStop(1, `${colour}00`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, size, 0, TAU); ctx.fill();
  }

  function label(text, sx, sy, S, boxes) {
    ctx.font = `600 12px ${S.font}`;
    const w = ctx.measureText(text).width + 6;
    const box = { l: sx - w / 2, t: sy, r: sx + w / 2, b: sy + 15 };
    for (const o of boxes) if (box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t) return;
    boxes.push(box);
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.lineWidth = 3; ctx.strokeStyle = S.labelHalo; ctx.strokeText(text, sx, sy + 1);
    ctx.fillStyle = S.label; ctx.fillText(text, sx, sy + 1);
  }

  // A worm is the registry's picture of the kind with a small arrowhead on the side it is heading to.
  function wormMark(sx, sy, size, S, heading) {
    const pic = paint.bitmap("live-worm", paintOf());
    if (pic) ctx.drawImage(pic, sx - size / 2, sy - size / 2, size, size);
    else { ctx.fillStyle = S.worm; ctx.beginPath(); ctx.arc(sx, sy, size * 0.28, 0, TAU); ctx.fill(); }
    ctx.save();
    ctx.translate(sx, sy); ctx.rotate(heading);
    const d = size / 2 + 3;
    ctx.fillStyle = S.worm; ctx.strokeStyle = S.chipBg; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(d + 7, 0); ctx.lineTo(d, -5); ctx.lineTo(d, 5); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.restore();
  }

  function drawLive(objects, S, perf, wall, storms, reduced, chips = []) {
    const z = cam.zoom / cam.fitZoom;
    const sweep = view.skin === "thumper" && !reduced ? ((perf / 7000) % 1) * TAU : null;
    const spotlight = spotlightOn();
    const boxes = [];
    for (const d of objects) {
      const item = d.item;
      if (!visible(item)) continue;
      if (item.cat === "storm" || item.cat === "coriolis") {
        const [sx, sy] = cam.toScreen(d.x, d.y);
        const stormPic = paint.bitmap(item.kk, paintOf());
        if (stormPic) ctx.drawImage(stormPic, sx - 12, sy - 12, 24, 24);
        else { ctx.fillStyle = stormInk(S); ctx.beginPath(); ctx.arc(sx, sy, 4, 0, TAU); ctx.fill(); }
        drawn.push({ item, sx, sy, r: 14, x: d.x, y: d.y });
        // no permanent name: the picture says what it is. The name shows on hover or select.
        if (view.layers.labels && (view.hoverUid === item.uid || view.selectedUid === item.uid)) liveLabels.push({ text: item.title, sx, sy, r: 14, boxes });
        continue;
      }
      const [sx, sy] = cam.toScreen(d.x, d.y);
      if (sx < -60 || sy < -60 || sx > cam.w + 60 || sy > cam.h + 60) continue;
      if (item.cat === "field" && item.st === "post") continue; // settled: nothing to see
      const on = !spotlight || lit(item);
      ctx.globalAlpha = on ? 1 : 0.16;
      let r = 4;
      if (item.cat === "breach") {
        const look = breachLook(item.st, store.breachAge(item));
        if (look.phase === "none") continue;
        r = drawBreach(ctx, S, look, sx, sy, perf, reduced, on ? 1 : 0.16, paint.bitmap("live-worm", paintOf()));
        if (item.st === "breaching") breachPlate(breachLabel(item.st), sx, sy, r, S, boxes, chips, Math.min(1, look.alpha * 2)); // only "Breaching" is written; once it has breached the mark speaks for itself
        drawn.push({ item, sx, sy, r: 22, x: d.x, y: d.y });
        ctx.globalAlpha = 1;
        continue;
      }
      if (item.cat === "worm") {
        const size = 26 + Math.min(10, 4 * Math.log2(z + 1));
        const trail = store.trail(item.id);
        let heading = 0;
        if (trail.length > 1) { const a = trail[Math.max(0, trail.length - 4)]; heading = Math.atan2(sy - cam.toScreen(a[0], a[1])[1], sx - cam.toScreen(a[0], a[1])[0]); }
        if (view.layers.rings) ripples(d, sx, sy, S, perf, reduced);
        wormMark(sx, sy, size, S, heading);
        r = size / 2;
      } else {
        const pic = paint.bitmap(item.kk, paintOf());
        // a spice field by its size class (a flour sand field has its own), a fallen ship at SHIP_PX, the rest at 22 px
        const size = item.cat === "field" ? fieldPx(item.sub, z) : item.cat === "ship" ? SHIP_PX : 22;
        if (pic) { ctx.drawImage(pic, sx - size / 2, sy - size / 2, size, size); r = size / 2; }
        else {
          ctx.fillStyle = item.sub === "infected" ? "#8fd14f" : CATEGORIES[item.cat].color;
          ctx.strokeStyle = S.ink; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(sx, sy, 3.4, 0, TAU); ctx.fill(); ctx.stroke();
          r = 3.4;
        }
      }
      if (item.cat === "field") r = Math.max(r, fieldMarks(item, sx, sy, S, perf, reduced, Math.max(15, r + 3)));
      else if (item.cat === "ship") r = Math.max(r, shipMarks(item, sx, sy, S, perf, reduced));
      if (sweep !== null) {
        const ang = Math.atan2(sy - cam.h / 2, sx - cam.w / 2);
        const behind = ((sweep - ang) % TAU + TAU) % TAU / TAU; // 0 just swept
        ctx.globalAlpha = (1 - behind) * 0.9 * (on ? 1 : 0.2);
        ctx.strokeStyle = S.accent; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, sy, r + 4 + behind * 12, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (on && spotlight && item.cat !== "worm") halo(sx, sy, r * 2.4, CATEGORIES[item.cat].color, perf, reduced);
      drawn.push({ item, sx, sy, r: Math.max(r, 9), x: d.x, y: d.y });
      if (view.layers.labels && (view.hoverUid === item.uid || view.selectedUid === item.uid)) liveLabels.push({ text: item.title, sx, sy, r, boxes });
    }
  }

  // A spice field in the feed. Bubbling: pulsing rings and a ring that fills
  // toward the eruption (the phase is 302 s). Erupted: a ring that drains with
  // the yield left. Returns the radius the marker takes up.
  function fieldMarks(item, sx, sy, S, perf, reduced, rad = 15) {
    // amber means a danger in Thumper, so a spice event there is phosphor-bright, not amber
    const colour = view.skin === "thumper" ? S.accent : CATEGORIES.field.color;
    ctx.save();
    ctx.lineWidth = SPICE_RING.width; ctx.strokeStyle = colour;
    if (item.st === "pre") {
      const left = item.e ? Math.max(0, item.e - store.serverNow()) : null;
      const frac = left === null ? 0 : 1 - Math.min(1, left / 302000);
      const rings = reduced ? [0.5] : [0, 0.5].map((o) => ((perf / 1500) + o) % 1);
      for (const p of rings) { ctx.globalAlpha = (1 - p) * 0.7; ctx.beginPath(); ctx.arc(sx, sy, rad - 6 + p * 22, 0, TAU); ctx.stroke(); }
      ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(sx, sy, rad, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(sx, sy, rad, -Math.PI / 2, -Math.PI / 2 + frac * TAU); ctx.stroke();
      if (bubbleLabelShown(left, cam.zoom / cam.fitZoom)) { // the time to the eruption, at every zoom, in the reference map's words (#176)
        const words = bubbleShort(left);
        ctx.font = '700 12px "Cascadia Mono", Consolas, ui-monospace, monospace'; ctx.textAlign = "center"; ctx.textBaseline = "top";
        ctx.lineWidth = 3; ctx.strokeStyle = S.labelHalo; ctx.strokeText(words, sx, sy + 18);
        ctx.fillStyle = S.label; ctx.fillText(words, sx, sy + 18);
      }
    } else if (item.st === "bloom") {
      if (item.f >= 0) {
        ctx.globalAlpha = 0.3; ctx.beginPath(); ctx.arc(sx, sy, rad, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(sx, sy, rad, -Math.PI / 2, -Math.PI / 2 + item.f * TAU); ctx.stroke();
      }
    }
    ctx.restore();
    return rad;
  }

  // A fallen ship in the feed, round its picture (shipLook.js): falling, a track ring that fills with the feed's fall progress (an
  // indeterminate sweep without one) and a down arrow; waiting, a dashed ring; landed, nothing. Returns the radius the marker takes up.
  function shipMarks(item, sx, sy, S, perf, reduced) {
    const look = shipLook(item.st, { p: item.p, reduced, perf, skin: view.skin, accent: S.accent });
    const half = SHIP_PX / 2;
    if (!look.ring) return half;
    const r = half + 5;
    const was = ctx.globalAlpha;
    ctx.save();
    if (look.dashed) {
      ctx.globalAlpha = was * look.alpha;
      ctx.strokeStyle = look.colour; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.lineWidth = 3;
      ctx.strokeStyle = look.track; ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.stroke();
      if (look.arc) { ctx.strokeStyle = look.colour; ctx.beginPath(); ctx.arc(sx, sy, r, look.arc.start, look.arc.end); ctx.stroke(); }
    }
    if (look.arrow) {
      ctx.fillStyle = look.colour;
      ctx.beginPath(); ctx.moveTo(sx - 6, sy + r + 4); ctx.lineTo(sx + 6, sy + r + 4); ctx.lineTo(sx, sy + r + 12); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    return r;
  }

  // Seismic rings: the ground carries a worm's passing outward.
  function ripples(d, sx, sy, S, perf, reduced) {
    const maxR = Math.max(24, (store.s.config?.wormRingUu || 20000) * cam.zoom);
    ctx.save();
    ctx.lineWidth = 1.6;
    const rings = reduced ? [0.92] : [0, 0.5].map((o) => ((perf / 2600) + d.item.id * 0.37 + o) % 1);
    for (const p of rings) {
      ctx.strokeStyle = `${S.ripple}${(reduced ? 0.5 : (1 - p) * 0.6).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, 8 + p * maxR, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  // #482: the pin as it will stand, larger and lit, its tip on the place; and the mark in the middle that the arrow keys move the map under.
  function drawPick({ pin, mark }, S) {
    if (pin) {
      const size = 46;
      const [sx, sy] = cam.toScreen(pin.x, pin.y);
      const up = sy - markLift(FIEF_KIND) * size;
      glow(sx, up, size * 0.9);
      drawMark(FIEF_KIND, sx, up, size, false);
    }
    if (!mark) return;
    const x = cam.ox; const y = cam.oy;
    ctx.save();
    for (const [width, colour] of [[5, S.base], [2, S.accent]]) {
      ctx.lineWidth = width; ctx.strokeStyle = colour;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, TAU);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 5, y + dy * 5); ctx.lineTo(x + dx * 22, y + dy * 22); }
      ctx.stroke();
    }
    ctx.restore();
  }

  // The signed-in player's places: own bases (the claim plate) and vehicles (diamond), and bases shared with them (#467, the tile of icons.js), each on its own
  // copy of the map only (#337). They are picked, hovered and stepped to as places are; private, so never searched or written into a link.
  const SHARED_PX = 36;
  let mineMemo = { points: null, key: "", places: [] };
  function minePlacesNow() {
    const copy = store.copyShown?.() ?? { partition: null, count: 1 };
    const key = `${store.s.mapKey}|${copy.partition}|${copy.count}`;
    if (view.mine !== mineMemo.points || key !== mineMemo.key) mineMemo = { points: view.mine, key, places: minePlaces(view.mine, store.s.mapKey, copy) };
    return mineMemo.places;
  }
  function drawMine(S) {
    if (!view.mine?.length || !store.s.mapKey) return;
    ctx.save();
    ctx.lineWidth = 2; ctx.strokeStyle = S.ink; ctx.fillStyle = S.accent;
    const boxes = [];
    const z = cam.zoom / cam.fitZoom;
    for (const p of minePlacesNow()) {
      let [sx, sy] = cam.toScreen(p.x, p.y);
      if (sx < -40 || sy < -40 || sx > cam.w + 40 || sy > cam.h + 40) continue;
      let r = 10;
      let lift = 0;
      let below = 0;
      if (p.shape === "base") { // sized and stood on its place as a sub-fief is: the pointer's tip is the place
        const marked = view.hoverUid === p.uid || view.selectedUid === p.uid;
        const size = markerSize(z) + LANDMARK_PLUS + PLATE_PLUS + (marked ? 4 : 0);
        lift = markLift(FIEF_KIND) * size;
        below = 3;
        sy -= lift;
        if (view.hoverUid === p.uid) glow(sx, sy, size);
        r = Math.max(drawMark(ownKind(Boolean(store.s.fiefItems?.length)), sx, sy, size, false), 12);
        ctx.lineWidth = 2; ctx.strokeStyle = S.ink; ctx.fillStyle = S.accent; // drawMark sets its own
      } else if (p.shape === "shared") {
        const pic = paint.bitmap(SHARED_KIND, paintOf(), sideFor(SHARED_PX));
        if (pic) ctx.drawImage(pic, sx - SHARED_PX / 2, sy - SHARED_PX / 2, SHARED_PX, SHARED_PX);
        r = 14;
      } else {
        ctx.beginPath();
        ctx.moveTo(sx, sy - 9); ctx.lineTo(sx + 8, sy); ctx.lineTo(sx, sy + 9); ctx.lineTo(sx - 8, sy); ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
      drawn.push({ mine: true, item: p, sx, sy, r, lift });
      if (view.layers.labels && p.name) label(p.name, sx, below ? sy + lift + below : sy + r + 6, S, boxes);
    }
    ctx.restore();
  }

  // The layers of the page that frames the map (#445), grouped like fixed places: the marks of one layer that lie close together are one larger
  // mark. A lone mark is always at its exact place. They go into `drawn` as places do, so they are picked, hovered and stepped to; `host` tells
  // them apart.
  const hostCache = createClusterCache(12, { own: () => true }); // each layer keeps its own groups: none is folded into another's
  let hostLevel = -1;
  let hostCell = 0;
  let hostSplit = { from: null, sig: "", list: [], picked: null };
  // The marks to draw: those that hold every search word, and apart from them the selected one, which is drawn on its own whatever is searched.
  // Worked out again only when the marks, the selection or the words change.
  function splitHost(host) {
    const sig = `${host.selected ?? ""}|${view.tokens.join(" ")}`;
    if (host.items !== hostSplit.from || sig !== hostSplit.sig) {
      const list = [];
      let picked = null;
      for (const p of host.items) {
        if (p.uid === host.selected) picked = p;
        else if (view.tokens.every((t) => p.hay.includes(t))) list.push(p);
      }
      hostSplit = { from: host.items, sig, list, picked };
    }
    return hostSplit;
  }
  function drawHost(host, S) {
    const { list, picked } = splitHost(host);
    const z = cam.zoom / cam.fitZoom;
    const size = markerSize(z);
    const inView = (x, y) => { const [sx, sy] = cam.toScreen(x, y); return sx >= -40 && sy >= -40 && sx <= cam.w + 40 && sy <= cam.h + 40; };
    const alpha = view.hoverKind ? 0.16 : 1; // Highlight on hover dims everything but the kind pointed at
    const boxes = [];
    const named = []; // the hovered and the selected mark are always named, whatever else is in the way
    const mark = (item, n, x, y, dx = 0, dy = 0, g = null) => {
      const [px, py] = cam.toScreen(x, y);
      const sx = px + dx; const sy = py + dy;
      const w = groupPx(size, n, z);
      ctx.globalAlpha = alpha;
      hostShape(ctx, item.layer.icon, sx, sy, w, item.layer.color, S.ink);
      if (n > 1) {
        addPlate(badgeText(n), n, sx, sy, w, false, alpha);
        drawn.push({ host: true, cluster: true, kk: item.kk, n, sp: 0, label: item.layer.label, layer: item.layer, items: [], sx, sy, r: Math.max(w / 2 + 6, 14), x, y, of: g });
        return;
      }
      drawn.push({ host: true, item, sx, sy, r: Math.max(w / 2 + 2, 12) });
      if (item === picked || item.uid === view.hoverUid) named.push([item.name, sx, sy + w / 2 + 3]);
      else if (view.layers.labels && z >= 2.2) label(item.name, sx, sy + w / 2 + 3, S, boxes);
    };
    ctx.save();
    counts.length = 0;
    hostLevel = levelIndexFor(z, hostLevel);
    // as with places, a search with few matches is never grouped: each match is drawn where it is
    let cell = hostCell = view.tokens.length && list.length <= FEW_MATCHES ? 0 : cellWorld(LEVELS[hostLevel].px, cam.zoom, hostCell);
    if (!cell && list.length > MAX_SINGLE_MARKS) {
      let n = 0;
      for (const p of list) if (inView(p.x, p.y)) n += 1;
      if (n > MAX_SINGLE_MARKS) cell = cellWorld(44, cam.zoom);
    }
    if (!cell) {
      for (const p of list) if (inView(p.x, p.y)) mark(p, 1, p.x, p.y);
    } else {
      const b = store.s.mapDef.bounds;
      const span = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 2;
      const groups = () => hostCache.get(list, host.sig, cell).marks.filter((g) => inView(g.x, g.y));
      let marks = groups();
      while (marks.length > MAX_MARKERS && cell < span) { cell *= 2; marks = groups(); }
      // groups first, so a lone mark is never under one; of two that lie on one another a group gives way, never a lone mark
      const entry = hostCache.get(list, host.sig, cell);
      if (!entry.ways) { entry.ways = true; const lone = (g) => g.n === 1; giveWays(inOrder(entry.marks.filter((g) => !lone(g))), cell, entry.marks.filter(lone), (span / 2) * TOUCHING); }
      const wide = (g) => groupWidth(markerWidth(z), g.n, z);
      for (const g of [...marks.filter((m) => m.n > 1), ...marks.filter((m) => m.n === 1)]) mark(g.items[0], g.n, g.x, g.y, ...offsetOf(g, cam.zoom, wide), g);
    }
    if (picked && inView(picked.x, picked.y)) mark(picked, 1, picked.x, picked.y); // on top
    flushPlates(S);
    ctx.globalAlpha = 1;
    if (picked) {
      const d = drawn.find((m) => m.item === picked);
      if (d) ring(d.sx, d.sy, d.r + 4, S);
    }
    if (view.focus?.host) {
      const f = view.focus;
      const at = drawn.find((d) => d.host && (f.uid ? d.item?.uid === f.uid : d.cluster && d.kk === f.kk && Math.abs(d.x - f.x) < 1 && Math.abs(d.y - f.y) < 1));
      if (at) ring(at.sx, at.sy, Math.max(21, at.r + 5), S);
    }
    for (const [text, sx, sy] of named) label(text, sx, sy, S, []);
    ctx.restore();
  }

  // The burst of a field that has just erupted. Like the field's mark it follows the switches and the search, at every frame: a row switched off stops it.
  function drawEruptions(S, perf, reduced) {
    for (let i = eruptions.length - 1; i >= 0; i -= 1) {
      const e = eruptions[i];
      const age = (perf - e.t0) / 2600;
      if (age >= 1) { eruptions.splice(i, 1); continue; }
      if (e.item && !visible(e.item)) continue;
      const [sx, sy] = cam.toScreen(e.x, e.y);
      ctx.save();
      ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 3 * (1 - age);
      ctx.globalAlpha = 1 - age;
      ctx.beginPath(); ctx.arc(sx, sy, 10 + age * 90, 0, TAU); ctx.stroke();
      if (!reduced) {
        ctx.fillStyle = "#ffcf7a";
        for (let k = 0; k < 28; k += 1) {
          const a = hash(k + 11) * TAU; const sp = 20 + hash(k) * 70;
          ctx.globalAlpha = (1 - age) * 0.9;
          ctx.fillRect(sx + Math.cos(a) * sp * age, sy + Math.sin(a) * sp * age * 0.5 - age * 60 * hash(k + 5) + age * age * 40, 2, 2);
        }
      }
      ctx.restore();
    }
  }

  function selectedPos(objects, wall) {
    const uid = view.selectedUid;
    if (!uid) return null;
    const staticItem = store.s.byUid.get(uid);
    if (staticItem) return { x: staticItem.x, y: staticItem.y, item: staticItem };
    const d = objects.find((o) => o.item.uid === uid);
    if (d) return { x: d.x, y: d.y, item: d.item };
    const own = view.mine?.length && uid.startsWith("o:") ? minePlacesNow().find((p) => p.uid === uid) : null; // #467
    return own ? { x: own.x, y: own.y, item: own } : null;
  }

  function drawSelection(S, perf, objects, wall, reduced) {
    const sel = selectedPos(objects, wall);
    if (view.selectedUid !== lastSelected) { lastSelected = view.selectedUid; selectedSince = perf; }
    view.selectedWorld = sel ? { x: sel.x, y: sel.y } : null;
    if (!sel) return;
    const [sx, placeY] = cam.toScreen(sel.x, sel.y);
    const lift = drawn.find((d) => d.item === sel.item)?.lift || 0;
    const sy = placeY - lift; // round the plate, not round its tip
    const pulse = reduced ? 0.4 : (Math.sin(perf / 260) + 1) / 2;
    ctx.save();
    ctx.strokeStyle = S.accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, (lift ? 24 : 20) + pulse * 4, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.6; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(sx, sy, 30 + pulse * 8, 0, TAU); ctx.stroke();
    // corner brackets: a target being surveyed
    ctx.globalAlpha = 1; ctx.lineWidth = 2;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath(); ctx.moveTo(sx + dx * 38, sy + dy * 26); ctx.lineTo(sx + dx * 38, sy + dy * 38); ctx.lineTo(sx + dx * 26, sy + dy * 38); ctx.stroke();
    }
    if (view.origin && !store.s.mapDef?.chart) {
      const [ox, oy] = cam.toScreen(view.origin.x, view.origin.y);
      ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(sx, placeY); ctx.stroke();
    }
    ctx.restore();
    view.selectedItem = sel.item;
    // The rest of the table dims while one thing is under study.
    const fade = reduced ? 1 : Math.min(1, (perf - selectedSince) / 700);
    const g = ctx.createRadialGradient(sx, sy, 90, sx, sy, Math.max(cam.w, cam.h) * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${(0.5 * fade).toFixed(3)})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, cam.w, cam.h);
  }

  function drawOrigin(S) {
    if (!view.origin || store.s.mapDef?.chart) return; // an origin set on another map means nothing on a chart (#326)
    const [sx, sy] = cam.toScreen(view.origin.x, view.origin.y);
    ctx.save();
    ctx.strokeStyle = S.accent; ctx.fillStyle = S.base; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, sy - 9); ctx.lineTo(sx + 9, sy); ctx.lineTo(sx, sy + 9); ctx.lineTo(sx - 9, sy); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // The survey's grain and vignette go over everything; the thumper's scanlines go UNDER the markers and labels
  // so that small text stays crisp.
  function drawVignette(S, perf, reduced, phase) {
    const { w, h } = cam;
    ctx.save();
    if (view.skin === "survey" && phase === "over") {
      grain ||= noise(256, 255, [1, 0.92, 0.78]);
      ctx.globalCompositeOperation = "multiply"; ctx.globalAlpha = 0.22;
      ctx.fillStyle = ctx.createPattern(grain, "repeat"); ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
      g.addColorStop(0, fade(S.vignette)); g.addColorStop(1, S.vignette);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    } else if (view.skin === "thumper" && phase === "under") {
      if (scanFor !== S.scan) scan = null;
      scan ||= (() => { scanFor = S.scan; const c = document.createElement("canvas"); c.width = 4; c.height = 4; const g = c.getContext("2d"); g.fillStyle = S.scan; g.fillRect(0, 0, 4, 1); return c; })();
      ctx.fillStyle = ctx.createPattern(scan, "repeat"); ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.6);
      g.addColorStop(0, fade(S.vignette)); g.addColorStop(1, S.vignette);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  // Nearest drawn thing to a screen point, or null. A finger is less exact than a pointer: `slack` (pixels beyond the marker) is 5 for a
  // mouse and 13 for touch.
  function pick(sx, sy, slack = 5) {
    let best = null; let bestD = Infinity;
    for (let i = drawn.length - 1; i >= 0; i -= 1) {
      const d = drawn[i];
      const dist = Math.hypot(d.sx - sx, d.sy - sy);
      if (dist <= d.r + slack && dist < bestD) { best = d; bestD = dist; }
    }
    // An own base and a sub-fief on one spot are one plate to the eye: the click opens the sub-fief, which has the picture (the keyboard reaches both).
    const onSpot = (is) => (best && is(best) ? best : drawn.find((d) => is(d) && best && Math.hypot(d.sx - best.sx, d.sy - best.sy) <= 8));
    const isFief = (d) => d.item?.cat === "fief";
    const isBase = (d) => d.item?.shape === "base";
    const fief = best && (isFief(best) || isBase(best)) ? onSpot(isFief) : null;
    if (!fief) return best;
    const base = onSpot(isBase);
    return base ? { ...fief, also: base.item.kindLabel } : fief; // its card under the pointer says that the player's own base is there too (#533)
  }

  // What is on screen, for a keyboard or screen-reader visitor: the markers in view nearest the centre first (at most 60), and a
  // summary of the view. Built on request from the last frame, never per frame.
  function stops(limit = 60) {
    const out = [];
    for (const d of drawn) {
      if (d.sx < 0 || d.sy < 0 || d.sx > cam.w || d.sy > cam.h) continue;
      const wx = d.x ?? d.item?.x; const wy = d.y ?? d.item?.y;
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
      out.push({ ...(d.host ? { host: true, uid: d.item?.uid } : {}), ...(d.mine ? { mine: true } : {}), cluster: Boolean(d.cluster), fold: Boolean(d.fold), topKk: d.topKk || "", topLabel: d.topLabel || "", topN: d.topN || 0, kk: d.kk || d.item?.kk || "", n: d.cluster ? d.n : 1, sp: d.sp || 0, kinds: d.kinds || 0, label: d.cluster ? d.label : d.item.title, kindLabel: d.cluster ? d.label : (d.item.kindLabel || d.item.kind || ""), item: d.item || null, of: d.of || null, x: wx, y: wy, sx: d.sx, sy: d.sy, dist: Math.hypot(d.sx - cam.w / 2, d.sy - cam.h / 2) });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out.slice(0, limit);
  }
  function summary() {
    const by = new Map();
    let places = 0;
    for (const d of drawn) {
      if (d.sx < 0 || d.sy < 0 || d.sx > cam.w || d.sy > cam.h) continue;
      const n = d.cluster ? d.n : 1;
      places += n;
      if (d.fold) continue; // folded kinds count as places but are not named
      const name = d.cluster ? d.label : (d.item.kindLabel || d.item.title);
      by.set(name, (by.get(name) || 0) + n);
    }
    const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([label, n]) => ({ label, n }));
    return { places, kinds: by.size, top };
  }

  return {
    resize, draw, pick, areaAt, stops, summary,
    groupSteps: () => clusterCache.size(),
    cellWidth: () => drawnCell,
    // The width in pixels of the picture of the map shown (the zoom percent in the status bar is against it); 0 while there is none or it has not arrived.
    pictureWidth: () => { const def = store.s.mapDef; const img = def?.image ? image(pictureOf(def)) : null; return img ? img.naturalWidth : 0; },
    // The width in pixels of the picture of the map shown (the zoom percent in the status bar is against it); 0 while there is none or it has not arrived.
    pictureWidth: () => { const def = store.s.mapDef; const img = def?.image ? image(pictureOf(def)) : null; return img ? img.naturalWidth : 0; },
    plates: () => lastPlates.map((p) => ({ text: p.text, n: p.n, danger: p.danger, must: p.must })),
    // `item` is the field itself. A hidden one is not queued, so it asks for no frames and never pushes a shown field's burst out of the list.
    erupt(x, y, perf, item = null) { if (item && !visible(item)) return; eruptions.push({ x, y, t0: perf, item }); if (eruptions.length > 12) eruptions.shift(); },
    animating: () => eruptions.length > 0 || [...store.s.live.values()].some((o) => o.st === "pre" || o.st === "falling" || (o.cat === "breach" && breachLook(o.st, store.serverNow() - o.e).phase !== "none")),
    visibleCount: () => drawn.length
  };
}
