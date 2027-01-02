// The keyboard path through the chart's markers, apart from the page so a test can drive it with fake events.
//
// The model, in one line: Tab leaves the map as it does any control; Enter on the map starts stepping through the markers in view;
// then Tab and Shift+Tab step, Enter zooms to a group or opens a place, and Escape (or Tab past either end) leaves.
import { middleOf } from "./cluster.js";
import { nextStopIndex, stepText, summaryText } from "./describe.js";

// deps: renderer() -> the chart's renderer or null; view (gets `focus`); cam; app ({ flyTo, selectItem }); say(text) for the live
// region; where(x, y) -> "around sector E4"; markDirty(); leave() moves focus on to the next control.
export function createStepper({ renderer, view, cam, app, say, where, markDirty, leave }) {
  let at = null; // the marker the keyboard is on: { x, y, kk }
  let byPointer = false; // the map took focus, or last got input, from the mouse or a finger
  // A mark of the framing page (#445) has an id of its own: two may stand on one spot, and it may move while the keyboard is on it.
  const same = (a, b) => Boolean(a && b) && (a.uid || b.uid ? a.uid === b.uid : a.kk === b.kk && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1);

  function clear() {
    at = null;
    if (view.focus) { view.focus = null; markDirty(); }
  }
  function stepTo(stops, i, extra = "") {
    const s = stops[i];
    at = { x: s.x, y: s.y, kk: s.kk, ...(s.host ? { host: true, uid: s.uid } : {}) };
    view.focus = { ...at };
    markDirty();
    say(stepText(i, stops.length, s, s.cluster ? where(s.x, s.y) : "") + extra);
  }
  const announceView = () => { const r = renderer(); if (r) say(summaryText(r.summary())); };

  return {
    stepping: () => at !== null,
    // The view is described only to someone using the keyboard: a mouse press focuses the map too, and must not talk.
    fromKeyboard: () => !byPointer,
    announceView,
    pointer() { byPointer = true; },
    focus() { if (!byPointer) announceView(); },
    blur() { byPointer = false; clear(); },
    clear,
    keydown(e) {
      const r = renderer();
      if (e.ctrlKey || e.metaKey || e.altKey || !r) return;
      byPointer = false;
      if (e.key === "Tab") {
        if (!at) return; // not stepping: Tab goes on to the next control as usual
        const stops = r.stops();
        let i = stops.findIndex((x) => same(x, at));
        if (i < 0) i = e.shiftKey ? stops.length : -1; // the marker scrolled away: start again from the end we came from
        const next = nextStopIndex(stops.length, i, e.shiftKey);
        if (next < 0) { clear(); return; } // past either end: Tab leaves the map
        e.preventDefault();
        stepTo(stops, next);
      } else if (e.key === "Enter") {
        const stops = r.stops();
        if (!at) { // start stepping, at the marker nearest the centre
          e.preventDefault();
          if (stops.length) stepTo(stops, 0, " Tab for the next, Escape to leave."); else say(summaryText(r.summary()));
          return;
        }
        const hit = stops.find((x) => same(x, at));
        e.preventDefault();
        clear();
        if (!hit) return;
        if (hit.cluster) app.flyTo(...middleOf(hit), null, { zoomBoost: Math.max(cam.zoom / cam.fitZoom * 2.2, 2.6) });
        else app.selectItem(hit.item);
      } else if (e.key === "Escape" && at && !view.host?.picking()) { // while the framing page waits for a point (#445) Escape ends that first
        e.preventDefault();
        e.stopPropagation(); // leaving the markers, not also dropping the selection
        clear();
        leave();
      }
    },
  };
}
