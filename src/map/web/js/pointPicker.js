// pointPicker.js -- how a member points at the exact place of a base on the map (#482): by mouse, by finger, or with the keyboard alone. No DOM: main.js hands it the
// taps and the keys, render.js draws what drawable() says.
//
// On a phone that shows the whole map one pixel is about 24 metres, so a first tap cannot be exact. It sets the pin and takes the view in; the pin counts as exact
// only once it has been seen, at rest, where one pixel is 2 metres or less.

const FINE = 1 / 200; // pixels for one world unit (a centimetre): one pixel is 2 metres
const CLOSE = 1 / 150; // where the view goes: 1.5 metres
const STEP = { far: 60, fine: 16, small: 4 }; // how far an arrow key moves the map under the mark, in pixels
const HALF = 22; // half the height of the drawn pin, in pixels
const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

// A whole number inside the bounds, and never -0. This one number is drawn, kept and sent.
const whole = (v, least, most) => Math.min(Math.floor(most), Math.max(Math.ceil(least), Math.round(v))) + 0;

export function createPointPicker({ cam, reduced = () => false, onChange = () => {} }) {
  let state = "off"; // "picking": taps and keys set the pin. "held": it is only shown
  let bounds = null;
  let pin = null;
  let exact = false;
  let mark = false; // the centre mark, for the keyboard

  const fine = () => cam.zoom >= Math.min(FINE, cam.maxZoom) * 0.999; // a small window cannot always show 2 metres to a pixel: then its closest view is exact enough
  // In sight is what no panel covers: the area the camera's middle is the middle of (camera.js, layout).
  const inView = () => {
    const [sx, sy] = cam.toScreen(pin.x, pin.y);
    return Math.abs(sx - cam.ox) <= Math.max(40, cam.fw - cam.side) / 2 && Math.abs(sy - cam.oy) <= Math.max(40, cam.fh - cam.sheet) / 2;
  };
  function goToPin() { cam.flyTo(pin.x, pin.y, Math.max(cam.restZoom(), CLOSE), { reduced: reduced() }); }

  function show() { if (pin && !(fine() && inView())) goToPin(); }

  // The pin in the middle of what is free of panels, at the zoom the view has. It stands on its place, so the middle of it is a little higher.
  function centre() { if (pin) cam.flyTo(pin.x, pin.y - HALF / cam.restZoom(), cam.restZoom(), { reduced: reduced() }); }

  // "outside", "flying" (the view goes in, to see the place exactly) or "set"
  function set(wx, wy) {
    if (!(wx >= bounds.minX && wx <= bounds.maxX && wy >= bounds.minY && wy <= bounds.maxY)) return "outside"; // and so is what is no number
    exact = fine() && !cam.anim;
    pin = { x: whole(wx, bounds.minX, bounds.maxX), y: whole(wy, bounds.minY, bounds.maxY) };
    if (!exact) goToPin();
    onChange();
    return exact ? "set" : "flying";
  }

  return {
    active: () => state === "picking",
    flying: () => state === "picking" && Boolean(pin) && !exact && Boolean(cam.anim),
    pin: () => pin,
    exact: () => exact,
    // `from` is a pin set before: it is shown again, close up. `keyboard`: the mark is there from the start.
    start(where, from = null, keyboard = false) {
      state = "picking"; bounds = where; mark = keyboard; exact = false;
      pin = from && { x: from.x, y: from.y };
      show();
    },
    show, // the pin comes into sight, close up, unless it is
    hold() { if (state === "picking") { state = "held"; mark = false; } },
    centre,
    // `change` tells the camera what covers the map now. A panel that grew must not hide a pin that was in sight: the words of an error take room.
    cover(change) {
      const before = [cam.sheet, cam.side];
      const seen = Boolean(pin) && !cam.anim && inView();
      change();
      if (pin && state === "held" ? cam.sheet !== before[0] || cam.side !== before[1] : seen && !inView()) centre();
    },
    stop() { state = "off"; pin = null; exact = false; mark = false; },
    goToPin() { if (pin) goToPin(); },
    tap(sx, sy) { mark = false; return set(...cam.toWorld(sx, sy)); },
    // Arrows move the map under the mark in the middle, Enter or Space sets the pin there. Returns null for a key that is not ours.
    key({ key, shiftKey = false }) {
      if (Object.hasOwn(ARROWS, key)) {
        const [dx, dy] = ARROWS[key];
        const step = shiftKey ? STEP.small : fine() ? STEP.fine : STEP.far;
        mark = true;
        cam.panBy(dx * step, dy * step);
        return "moved";
      }
      if (key !== "Enter" && key !== " ") return null;
      mark = true;
      return set(cam.cx, cam.cy);
    },
    // Once a frame: the view may have come to rest close enough to the pin.
    tick() {
      if (state === "picking" && pin && !exact && !cam.anim && fine() && inView()) { exact = true; onChange(); }
    },
    drawable: () => (state === "off" ? null : { pin, mark, asks: state === "picking" && !pin })
  };
}
