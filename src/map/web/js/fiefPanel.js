// fiefPanel.js -- "My sub-fiefs" (#482): where a member puts a sub-fief on the map, gives it a new picture, or removes it. Only on a page with a register; the
// calls are fiefRegister.js's, the pin is pointPicker.js's, and main.js hands both in with the map itself.
//
// Three steps: the character, the name and the picture, the pin. Then the card as other people will see it, and only Confirm publishes. Nothing that was entered
// is lost by an error or by closing the panel: the entries stay in this tab's storage until they are saved, all but the picture. Never the token, the session or
// who is signed in.

import { fiefCard, fiefPicture, h, keepPicture } from "./panels.js";

export const FIEF_MAPS = ["HaggaBasin", "PolarCap"]; // where the button is. The service says on which of them it takes new ones; the member's list is on both
const STEPS = ["character", "details", "pin", "check"];
const ENTRY_KEY = "kynes.fief-entry";
const SHRINK_OVER = 3 * 1024 * 1024;
const LONG_SIDE = 1600; // what the service makes of a picture

// ---- the entries ----------------------------------------------------------------------------------------------------------------------

// What the tab's storage holds, checked, or null. `names`: the characters of who is signed in now. Entries with another character are somebody else's.
export function readEntry(text, names) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (raw === null || typeof raw !== "object" || !STEPS.includes(raw.step) || typeof raw.name !== "string" || raw.name.length > 1000 || !names.includes(raw.character)) return null;
  const p = raw.pin;
  const isPlace = (at) => FIEF_MAPS.includes(at.map) && Number.isInteger(at.x) && Number.isInteger(at.y);
  const pin = p && isPlace(p) ? { map: p.map, x: p.x, y: p.y } : null;
  const { before, asked } = raw.sent ?? {};
  const sent = Array.isArray(before) && before.every((id) => typeof id === "string") && asked && typeof asked.name === "string" && typeof asked.character === "string" && isPlace(asked) ? sentOf(before, asked) : null;
  return { step: raw.step, character: raw.character, name: raw.name, pin, ...(sent ? { sent } : {}) };
}
// What is remembered of a claim on its way: enough to find it in the list (findClaimed), and not the draft.
const sentOf = (before, { character, name, map, x, y }) => ({ before, asked: { character, name, map, x, y } });
// Where the entries go on: the picture is never kept, so at most at the step that asks for it. The preview comes after the pin has been seen on the map again.
export const resumeStep = (entry, hasPicture) => (entry.step === "character" ? "character" : !hasPicture ? "details" : entry.step === "check" ? "pin" : entry.step);

// The step a refusal belongs to: where the member can put it right.
export function stepOf(code) {
  if (code === "character") return "character";
  if (code === "name" || code === "draft" || code === "too-large" || code.startsWith("picture-")) return "details";
  return code === "map" || code === "place" ? "pin" : "check";
}
const samePlace = (a, b) => a.map === b.map && a.x === b.x && a.y === b.y;
const sameBase = (a, b) => a.name === b.name && samePlace(a, b);
// The sub-fief of a claim whose answer was lost, if the service saved it: one that was not there before, with the very name and place that were asked for. The name
// or the place alone is not enough: the member may have added another one from another device.
export const findClaimed = (fiefs, before, asked) => fiefs.find((f) => !before.includes(f.id) && sameBase(f, asked)) ?? null;
// Whether two lists say the same of the same sub-fiefs, in any order.
const sameList = (a, b) => {
  const told = (list) => JSON.stringify(list.map((f) => [f.id, f.name, f.map, f.x, f.y, f.picture ?? ""]).sort((one, other) => (one[0] < other[0] ? -1 : 1)));
  return told(a) === told(b);
};

// A large screenshot, made smaller here: less to send, and nothing of it is lost that the service would keep. Whatever goes wrong, the file goes as it is.
export async function shrinkPicture(file) {
  if (file.size <= SHRINK_OVER) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const share = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * share)); canvas.height = Math.max(1, Math.round(bitmap.height * share));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const small = await new Promise((done) => { canvas.toBlob(done, "image/webp", 0.92); });
    return small && small.size < file.size ? small : file;
  } catch { return file; }
}

// ---- the panel ------------------------------------------------------------------------------------------------------------------------

const SIGNED_OUT = ["no-token", "sign-in", "session"];
const OVER = [...SIGNED_OUT, "blocked"]; // nothing can be saved from here any more
const AGAIN = ["offline", "timeout", "down", "answer", "busy", "storage", "slow-down", "upload-slow"]; // worth sending the same picture again
const COULD_NOT_LOAD = "This panel couldn't be loaded. Check your internet connection, then try again.";
const BROKEN = "Something went wrong. Try again in a few minutes.";
const KEPT = "What you entered is kept, except the picture.";
const NO_CHARACTER = "The character you chose can't be used any more.";
const TWIN = "You already have a sub-fief with this name at this place. To add another one, press Confirm again.";
const unsaved = (name) => `${name} was already saved, without your latest changes.`;
const putRight = (other) => (other === "picture" ? "To change its picture, use Replace picture." : "To change its name or place, remove it and add it again.");
const ABOVE = 4; const BELOW = 14; // what scrolls has this much empty room at its start and its end (.fiefs-body)

// `client()` resolves to the register's client, and rejects when its file cannot be loaded. `map` is the page's map: key(), label(key), show(map, sietch), flyTo(fief),
// reveal(), showFief(fief), hideFief(id). `picker` is the point picker. `onLayout` hears that the panel opened, closed or changed its size. `registerHint`: the site's
// own sentence for a member without a character, as only the site knows where one is registered.
export function createFiefPanel({ rail, nav, canvas, icon, client, map, picker, storage, toast, registerHint = "", beforeOpen = () => {}, onLayout = () => {}, shrink = shrinkPicture }) {
  let mine = null; // the service's last answer about the member
  let register = null;
  let open = false;
  let screen = "loading";
  let entry = null; // { step, character, name, pin: { map, x, y }, sent }. `sent`: a claim that may have been saved, as its answer has not come: { before, asked }
  // Two pictures, each { file, state, share, draft, url, error, stop }: a picture belongs to the sub-fief it was chosen for, and never ends on another one (#495).
  let shot = null; // the one of the entries
  let swap = null; // the new one of `chosen`
  let sending = Promise.resolve();
  let chosen = null; // the sub-fief to replace the picture of, or to remove
  let saved = null;
  let busy = "";
  let trouble = null; // { text, check, over, pin }: what went wrong on this screen. `over`: nothing can be saved any more. `pin`: a pin puts it right
  let missed = null; // the same, for what went wrong while the panel was closed
  let ended = false; // the session is over, and nothing has been read since
  let stored = false; // the entries are in the tab's storage, so they outlive this page
  let sentNew = null; // the picture of the last Save of a new picture, until the list is known to have it or not
  let sentDraft = null; // the picture that went with entry.sent. After the page is loaded anew it is not known: then every picture is another one
  let asking = true; // Confirm has not been pressed for these entries
  let twin = ""; // the id of the sub-fief this member was told of, as it has the same name and place
  let note = ""; // something to know on this screen
  let moving = false; // the panel itself is changing the map
  let reads = 0;
  let parts = {}; // the elements of this screen that change while it is up

  // ---- the frame of it ----
  const title = h("h2", {}, "My sub-fiefs");
  const closeButton = h("button", { type: "button", class: "close", "aria-label": "Close my sub-fiefs", onclick: () => close() }, "×");
  const who = h("p", { class: "fiefs-who" });
  const steps = h("div", { class: "fiefs-steps" });
  const body = h("div", { class: "fiefs-body" });
  const foot = h("div", { class: "fiefs-foot" });
  const live = h("p", { class: "sr", role: "status" });
  const told = h("div", { class: "fiefs-trouble", role: "alert" }); // above the buttons and not in what scrolls: it is always in sight, and so is the heading
  const box = h("section", { class: "panel fiefs", "aria-label": "My sub-fiefs", hidden: true }, h("div", { class: "grab", "aria-hidden": "true" }, h("i")), h("header", {}, title, closeButton), who, steps, body, h("div", { class: "fiefs-told" }, told), foot, live);
  const opener = h("button", { type: "button", class: "btn fiefs-open", onclick: () => show() }, icon(22), "My sub-fiefs");
  const tab = h("button", { type: "button", "data-sheet": "fiefs", "aria-expanded": "false", onclick: () => (open ? close() : show()) }, "Sub-fiefs");
  rail.prepend(opener, box);
  nav.append(tab);

  const button = (text, onclick, more = {}) => h("button", { type: "button", class: "btn", onclick, ...more }, text);
  const link = (text, onclick) => h("button", { type: "button", class: "link", onclick }, text);
  const textOf = (error) => {
    const text = error?.text ?? BROKEN;
    return error?.code === "session" && entry && stored ? text.replace("Your session has ended.", `Your session has ended. ${KEPT}`) : text;
  };
  const tell = (text) => { live.textContent = ""; live.textContent = text; };
  const away = (words) => { if (!open) toast(words); }; // what came of something after the panel was closed
  const label = (key) => `${key === "PolarCap" ? "the " : ""}${map.label(key)}`;
  const at = (key) => `${key === "PolarCap" ? "at" : "in"} ${label(key)}`;
  // While the pin is set the map's keys do something else, and the map says so.
  const usual = canvas.getAttribute("aria-label");
  function layout() {
    const words = picker.active() ? "Map. Arrow keys move the mark, with Shift in small steps. Enter sets the pin. Tab goes to the panel, Escape goes back." : usual;
    if (words !== null && canvas.getAttribute("aria-label") !== words) canvas.setAttribute("aria-label", words);
    onLayout();
  }
  const openMaps = () => mine?.maps.map((m) => m.map) ?? FIEF_MAPS;
  const whereOf = (key) => mine?.maps.find((m) => m.map === key) ?? null;
  const usable = () => mine.characters.filter((c) => c.found);

  // ---- keeping the entries ----
  const keep = () => { stored = false; try { if (entry?.character) { storage.setItem(ENTRY_KEY, JSON.stringify(entry)); stored = true; } else storage.removeItem(ENTRY_KEY); } catch { /* storage blocked: kept in memory only */ } };
  const kept = () => { try { return readEntry(storage.getItem(ENTRY_KEY), mine.characters.map((c) => c.name)); } catch { return null; } };
  function letGo(one) {
    one?.stop.abort();
    if (one?.url && !one.used) URL.revokeObjectURL(one.url);
    return null;
  }
  function dropShot() { shot = letGo(shot); }
  function dropSwap() { swap = letGo(swap); }
  const shown = () => (screen === "replace" ? swap : shot); // the one this screen is about
  function dropEntry() { entry = null; twin = ""; asking = true; picker.stop(); dropShot(); keep(); }
  // What is entered now that is something else than what was sent: "entries", "picture" when that alone is, or "".
  function changed() {
    const { asked } = entry.sent;
    const name = register.name(entry.name).name ?? entry.name;
    if (entry.character !== asked.character || name !== asked.name || (entry.pin && !samePlace(entry.pin, asked))) return "entries";
    return shot && shot.draft !== sentDraft ? "picture" : "";
  }
  // The answer to a claim was lost, and the list has the sub-fief: its entries are done with. Returns what to say of it, or "".
  function settle() {
    const there = !busy && entry?.sent && findClaimed(mine.fiefs, entry.sent.before, entry.sent.asked);
    if (!there) return "";
    const other = changed();
    const words = other ? `${unsaved(there.name)} ${putRight(other)}` : `${there.name} was saved.`;
    dropEntry();
    return words;
  }

  // ---- reading what is mine ----
  // One client for the page: the token signs in once, so a second one would be signed out. A file that did not come is asked for again next time.
  let loading = null;
  const loadClient = () => (loading ??= client().catch(() => { loading = null; throw Object.assign(new Error("load"), { code: "load", text: COULD_NOT_LOAD }); }));
  // Returns whether this was the newest reading: what an older one brings is passed over, its error too, unless it says that somebody else is signed in.
  async function read() {
    const turn = ++reads;
    let next;
    try {
      register ??= await loadClient();
      next = await register.mine();
    } catch (error) {
      if (turn !== reads && error.code !== "other-member") return false;
      if (error.code === "no-token" || error.code === "blocked") { dropEntry(); dropSwap(); } // signed out, or shut out: who sits here next must not find them
      throw error;
    }
    if (turn !== reads) return false;
    mine = next; ended = false;
    if (entry?.character && !mine.characters.some((c) => c.name === entry.character)) dropEntry();
    if (!entry) { entry = kept(); stored = Boolean(entry); if (!entry) keep(); } // what does not fit this member is somebody else's: it goes
    paintOpener();
    return true;
  }
  // For a question only the newest list can answer: overtaken by another reading, it reads once more.
  async function readNewest() { while (!(await read())); }
  // Reads the list for the screen that is up. An admin may change or remove a sub-fief at any time, so the list is asked for whenever it comes up, and one that
  // can no longer be checked because the member is signed out is not left standing. Nor is any other screen: somebody else may be looking at it by now.
  async function begin() {
    const old = mine;
    try { if (!(await read())) return; } catch (error) {
      if (error.code === "other-member") { await otherMember(error); return; }
      const over = OVER.includes(error.code) && !busy; // while something is saved, that says what came of it
      if (!open || (screen !== "loading" && !over)) return;
      trouble = { text: textOf(error), code: error.code };
      if (over) { mine = null; chosen = null; picker.stop(); dropShot(); dropSwap(); live.textContent = ""; }
      go("fault");
      return;
    }
    const words = open && settle();
    if (words) { trouble = null; note = words; go("list"); } else if (open && screen === "loading") start();
    else if (open && !busy && !entry && STEPS.includes(screen)) { trouble = null; note = NO_CHARACTER; go("list"); } // read() has dropped the entries
    else if (open && screen === "list" && JSON.stringify(mine) !== JSON.stringify(old)) {
      note = [parts.note?.textContent, !sameList(mine.fiefs, old.fiefs) && "Your list has changed."].filter(Boolean).join(" ");
      const held = body.contains(canvas.ownerDocument.activeElement) || foot.contains(canvas.ownerDocument.activeElement);
      paint();
      if (held) parts.heading.focus({ preventScroll: true }); // what had the keyboard is gone
    }
  }
  // The first screen: where the entries go on, or the list.
  function start() {
    if (!entry) { go("list"); return; }
    const words = settle();
    if (words) { toList(words); return; }
    const step = resumeStep(entry, shot?.state === "ready");
    if (step !== entry.step && !shot) note = "What you entered is still here. Choose your picture again.";
    void toStep(step);
  }
  // Somebody else is signed in by now: what was entered is not theirs.
  async function otherMember(error) {
    dropEntry(); dropSwap(); mine = null; chosen = null;
    go("loading");
    try { if (!(await read())) return; } catch (next) { trouble = { text: textOf(next), code: next.code }; go("fault"); return; }
    trouble = { text: textOf(error) };
    go("list");
  }

  // ---- showing a screen ----
  function go(name) {
    screen = name;
    if (!open) return;
    paint();
    if (name === "pin" && picker.active()) { canvas.focus({ preventScroll: true }); tell(`Step 3 of 3. ${parts.heading.textContent}.`); } else parts.heading.focus({ preventScroll: true }); // the map takes the keyboard, so the heading is said
    body.scrollTop = 0;
  }
  function paint() {
    const { heading, kids = [], back = null, step = 0, ...rest } = SCREENS[screen]();
    const main = trouble?.over ? ["Close", () => close()] : rest.main; // to try again would only be refused again
    parts = { ...parts, heading: h("h3", { tabindex: "-1" }, heading) };
    box.dataset.screen = screen;
    who.replaceChildren(...(mine ? ["Signed in as ", h("b", {}, mine.member.name)] : []));
    who.hidden = !mine;
    steps.hidden = !step;
    steps.replaceChildren(...(step ? [h("span", {}, step > 3 ? "Preview" : `Step ${step} of 3`), h("span", { class: "fiefs-bars", "aria-hidden": "true" }, [1, 2, 3].map((n) => h("i", { class: n <= step ? "on" : "" })))] : []));
    body.replaceChildren(...[parts.heading, parts.note = note && h("p", { class: "fiefs-note" }, note), ...kids].flat().filter(Boolean));
    note = "";
    parts.main = main && button(main[0], () => { if (!busy) void main[1](); }, { class: `btn big ${main[2] ?? "primary"}` });
    foot.replaceChildren(...[back && button("Back", () => { if (!busy) void back(); }, { class: "btn big" }), parts.main].filter(Boolean));
    foot.hidden = !foot.firstChild;
    paintTrouble();
    layout();
  }
  function paintTrouble() {
    told.replaceChildren(...(trouble ? [h("p", {}, trouble.text), trouble.check && link("Check my list", () => { if (!busy) void checkList(); })].filter(Boolean) : []));
  }
  function setTrouble(next) { trouble = next; paintTrouble(); layout(); }
  // What the service said. When the session is over, the button that would try again gives way to one that closes the panel.
  // An error without a code is a fault of this page, and the service may have done its part by then.
  const unclear = (error) => Boolean(error.perhaps) || !error.code;
  const troubleOf = (error) => ({ text: textOf(error), code: error.code, check: unclear(error), over: OVER.includes(error.code) });
  function fail(next) {
    if (!next.over) { setTrouble(next); return; }
    trouble = next; ended = true;
    if (open) { paint(); parts.main.focus({ preventScroll: true }); }
  }
  // One thing at a time: while it runs its button says so, and a second press does nothing.
  async function during(words, work) {
    if (busy) return;
    busy = words;
    const main = parts.main; const before = main?.textContent;
    if (main) { main.textContent = words; main.setAttribute("aria-disabled", "true"); }
    tell(words);
    setTrouble(null);
    try { await work(); } finally {
      busy = "";
      if (live.textContent === words) live.textContent = ""; // it is over: a reader that looks around must not find it
      if (main) { main.textContent = before; main.removeAttribute("aria-disabled"); }
    }
  }

  // ---- the steps of a claim ----
  function add() {
    const one = usable();
    entry = { step: "character", character: one.length === 1 ? one[0].name : null, name: "", pin: null };
    dropShot();
    void toStep("character");
  }
  async function toStep(step) {
    trouble = null;
    entry.step = step; keep();
    if (step !== "pin" && step !== "check") picker.stop();
    if (step === "pin") { await toPin(); return; }
    if (step === "check") picker.hold();
    go(step);
    if (step === "check") picker.centre(); // the sheet of this step is taller: the pin stays in sight
  }
  // Returns null, and says so, when the map could not be shown.
  async function move(key, sietch) {
    moving = true;
    try { return await map.show(key, sietch); } catch { setTrouble({ text: BROKEN }); return null; } finally { moving = false; }
  }
  async function toPin() {
    if (!open) return; // refused after the panel was closed: the map stays where it is, and opening the panel comes back here
    if (entry.pin && !whereOf(entry.pin.map)) { entry.pin = null; keep(); } // the service does not take that map any more
    const target = entry.pin?.map ?? map.key();
    const place = whereOf(target);
    if (!place) { picker.stop(); go("pin"); return; } // the map shown takes no sub-fiefs: the step says where they go
    const byKey = canvas.ownerDocument.activeElement?.matches(":focus-visible") ?? false;
    const there = await move(target, place.sietch);
    if (!there || !open || !entry || entry.step !== "pin") return; // closed meanwhile: the map's clicks are the map's again
    if (map.key() !== target) { mapChanged(true); return; } // the member chose another map while this one opened: its bounds are not this one's
    const { moved, missing } = there;
    if (place.sietch && missing) note = `${place.sietch} isn't running right now. You can add your sub-fief, and the map will show it when ${place.sietch} is back.`;
    else if (place.sietch && moved && !note) note = `The map now shows ${place.sietch}, because that is where sub-fiefs ${at(target)} are shown.`;
    picker.start(place.bounds, entry.pin, byKey);
    go("pin");
    picker.show(); // the panel may cover the pin only now that it has this step's size
  }
  function toCheck() {
    if (!entry.pin) { setTrouble({ text: "Set the pin on the map first.", pin: true }); return; }
    if (!picker.exact()) { setTrouble({ pin: true, text: picker.flying() ? "The map is still zooming in. Look at the pin, then press Next." : "Zoom in closer to set the exact place." }); return; }
    void toStep("check");
  }
  function toPinIfReady() {
    const { fault, name } = register.name(entry.name);
    const missing = entry.name.trim() === "";
    parts.nameFault.textContent = missing ? "Enter a base name." : fault ?? "";
    parts.name.setAttribute("aria-invalid", String(Boolean(missing || fault)));
    const ready = shot?.state === "ready";
    if (!shot) parts.shotFault.textContent = "Choose a picture.";
    else if (!ready && shot.state !== "failed") parts.shotFault.textContent = "Your picture is still uploading. Wait until it's ready, then press Next.";
    layout();
    if (missing || fault) { parts.name.focus(); return; }
    if (!ready) { parts.choose.focus(); return; }
    entry.name = name;
    void toStep("pin");
  }

  // ---- the picture ----
  async function choose(file) {
    const before = sending;
    const forChosen = screen === "replace";
    const put = (next) => { if (forChosen) swap = next; else shot = next; };
    const left = () => (forChosen ? swap : shot) !== one; // given up, or another one was chosen
    if (forChosen) dropSwap(); else dropShot();
    const one = { file, state: "preparing", share: 0, draft: null, url: null, error: null, stop: new AbortController() };
    put(one);
    paintShot();
    tell("Uploading your picture.");
    let over;
    sending = new Promise((done) => { over = done; });
    try {
      const small = await shrink(file);
      await before; // one at a time
      if (left()) return;
      one.state = "sending"; paintShot();
      const { draft, picture } = await register.picture(small, { signal: one.stop.signal, onProgress: (share) => {
        if (left()) return;
        if (share >= 1 && one.share < 1 && shown() === one) tell("Your picture has been sent. It can take about 20 seconds to be ready.");
        one.share = share; paintShot();
      } });
      if (left()) return;
      Object.assign(one, { state: "ready", draft, url: URL.createObjectURL(picture), file: null });
      if (shown() === one) tell("Your picture is ready.");
    } catch (error) {
      if (left()) return;
      if (error.code === "other-member") { over(); await otherMember(error); return; }
      if (OVER.includes(error.code)) { put(null); fail(troubleOf(error)); return; }
      if (error.code === "cancelled") put(null); else Object.assign(one, { state: "failed", error });
    } finally { over(); }
    paintShot();
  }
  // The field of the picture, built once for a screen and then changed in place, so the keyboard keeps its place.
  function shotField() {
    const input = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true });
    input.addEventListener("change", () => { const [file] = input.files; input.value = ""; if (file) void choose(file); });
    parts.frame = h("div", { class: "fiefs-frame" });
    parts.choose = button("", () => input.click(), { class: "btn" });
    parts.again = button("Try again", () => { const one = shown(); if (one?.file) void choose(one.file); });
    parts.cancel = button("Cancel", () => { if (screen === "replace") dropSwap(); else dropShot(); paintShot(); parts.choose.focus(); });
    parts.shotHint = h("p", { class: "fiefs-hint" });
    parts.shotFault = h("p", { class: "fiefs-fault", role: "alert" });
    parts.shotState = "";
    return h("div", { class: "fiefs-field", role: "group", "aria-label": "Picture" }, h("span", { class: "fiefs-label" }, "Picture"), parts.shotFault, parts.frame, h("div", { class: "fiefs-row" }, parts.choose, parts.again, parts.cancel), parts.shotHint, input);
  }
  function paintShot() {
    if (!open || !parts.frame?.isConnected) return;
    const one = shown();
    const state = one?.state ?? "none";
    const under = state === "preparing" || state === "sending";
    if (state !== parts.shotState) {
      parts.shotState = state;
      parts.fill = h("i");
      parts.share = h("span", {});
      const words = { none: [icon(40)], failed: [icon(40)], ready: [] }[state] ?? [parts.share, parts.bar = h("span", { class: "fiefs-bar", "aria-hidden": "true" }, parts.fill), parts.long = h("span", { class: "fiefs-hint" })];
      parts.frame.replaceChildren(...(state === "ready" ? [h("img", { src: one.url, alt: "Your picture, as other people will see it" })] : words));
      parts.frame.classList.toggle("has", state === "ready");
      parts.frame.classList.toggle("failed", state === "failed");
      parts.choose.textContent = state === "none" ? "Choose a picture" : "Choose another picture";
      parts.choose.hidden = under;
      parts.cancel.hidden = !under;
      parts.again.hidden = !(state === "failed" && AGAIN.includes(one.error.code));
      parts.shotFault.textContent = state === "failed" ? textOf(one.error) : "";
      parts.shotHint.textContent = state === "ready" ? "This is how other people will see it." : `JPEG, PNG or WebP, ${Math.floor(mine.limits.pictureBytes / (1024 * 1024))} MB or smaller.`;
      layout();
    }
    if (under) {
      const done = one.share >= 1;
      parts.share.textContent = state === "preparing" || done ? "Getting your picture ready…" : `Uploading… ${Math.round(one.share * 100)}%`;
      parts.long.textContent = done ? "This can take about 20 seconds." : "";
      parts.bar.classList.toggle("working", done);
      parts.fill.style.width = `${Math.round(one.share * 100)}%`;
    }
  }

  // ---- publishing, and what is said when it fails ----
  async function confirm() {
    await during("Saving…", async () => {
      if (!entry || shot?.state !== "ready") return;
      asking = false; parts.calm?.remove();
      const asked = { character: entry.character, name: entry.name, ...entry.pin, draft: shot.draft };
      try {
        await readNewest(); // what another page or an earlier try saved meanwhile is in it
        if (!entry) { away(`${asked.name} wasn't saved. ${NO_CHARACTER}`); note = NO_CHARACTER; go("list"); return; }
        const { sent } = entry;
        const other = sent && changed();
        const there = sent && findClaimed(mine.fiefs, sent.before, sent.asked);
        if (there) { found(there, other); return; }
        const same = mine.fiefs.find((f) => sameBase(f, asked));
        if (same && same.id !== twin) { twin = same.id; away(`${asked.name} wasn't saved. Open My sub-fiefs to see why.`); missed = open ? null : { text: TWIN }; setTrouble({ text: TWIN }); return; } // a duplicated tab has the same entries
        remember(sentOf(mine.fiefs.map((f) => f.id), asked), shot.draft); // before it is sent: the page may be closed before the answer comes
        try {
          const { fief, published } = await register.claim(asked);
          if (other && !sameBase(fief, asked)) found(fief, other); else finish(fief, published, "claim"); // the same picture is claimed once: the answer is the earlier sub-fief
        } catch (error) { if (!unclear(error)) remember(null); throw error; }
      } catch (error) { await claimFailed(error, asked.name); }
    });
  }
  function remember(sent, draft = null) { if (!entry) return; sentDraft = draft; if (sent) entry.sent = sent; else delete entry.sent; keep(); }
  // The list has the sub-fief of a claim whose answer was lost. `other`: what has been entered since (changed()), and the service does not have that.
  function found(fief, other) {
    if (!other) { finish(fief, false, "claim"); return; } // whether others see it yet is not known
    away(unsaved(fief.name));
    dropEntry();
    toList(`${unsaved(fief.name)} ${putRight(other)}`);
  }
  async function claimFailed(error, name) {
    away(unclear(error) ? `It isn't clear whether ${name} was saved. Open My sub-fiefs to check.` : `${name} wasn't saved. Open My sub-fiefs to see why.`);
    if (error.code === "other-member") { await otherMember(error); return; }
    const step = stepOf(error.code ?? "");
    const words = troubleOf(error);
    if (step === "character") try { await readNewest(); } catch (next) { if (next.code === "other-member") { await otherMember(next); return; } } // the list of characters has changed; if it cannot be read, the refusal still says what to do
    if (!open) missed = words;
    if (!entry) { trouble = words; go(words.over ? "fault" : "list"); return; }
    if (step === "check") { fail(words); return; }
    if (step === "pin") { entry.pin = null; picker.stop(); }
    if (step === "details" && error.code !== "name") dropShot();
    await toStep(step);
    if (!open) return;
    if (step === "details") (error.code === "name" ? parts.nameFault : parts.shotFault).textContent = words.text;
    else setTrouble(words);
    layout();
  }
  function finish(fief, published, fresh) {
    const picture = fresh === "claim" ? shot : swap;
    if (picture?.url) { picture.used = true; keepPicture(`m:${fief.id}`, fief.picture ?? "", picture.url); }
    reads++; // an answer that was asked for before this does not know of it
    mine.fiefs = [...mine.fiefs.filter((f) => f.id !== fief.id), fief];
    if (fresh === "claim") dropEntry(); else dropSwap(); // a new picture for one leaves the entries of another alone
    chosen = null;
    map.showFief(fief);
    if (!open) { toast(fresh === "claim" ? `${fief.name} was saved.` : `The new picture of ${fief.name} was saved.`); screen = "list"; return; } // the member looks at something else by now: the map and the search stay as they are
    if (fresh !== "claim" && screen !== "replace") { toast(`The new picture of ${fief.name} was saved.`); if (!STEPS.includes(screen)) toList(); return; } // closed and opened again meanwhile
    saved = { fief, published, fresh };
    map.reveal();
    go("saved");
    if (fresh === "claim") map.flyTo(fief); // in the middle of what this smaller screen leaves free
  }
  async function checkList() {
    await during("Checking…", async () => {
      try { await readNewest(); } catch (error) { if (error.code === "other-member") await otherMember(error); else setTrouble({ text: textOf(error), check: true }); return; }
      if (entry && screen !== "remove" && screen !== "replace") {
        const there = entry.sent && findClaimed(mine.fiefs, entry.sent.before, entry.sent.asked);
        if (there) found(there, changed());
        else setTrouble({ text: `Your list has no sub-fief with this name at this place.${screen === "check" ? " Press Confirm to try again." : ""}` }); // entry.sent stays: what was sent may still arrive
        return;
      }
      const now = chosen && mine.fiefs.find((f) => f.id === chosen.id);
      if (screen === "remove" && chosen && !now) removed(chosen);
      else if (screen === "remove" && now) setTrouble({ text: `${now.name} wasn't removed. Press Remove to try again.` });
      else if (screen === "replace" && chosen && !now) lost(chosen);
      else if (screen === "replace" && now && now.picture && now.picture !== chosen.picture) { // every new picture has a name of its own
        if (swap?.draft === sentNew) { finish(now, false, "replace"); return; }
        chosen = now; sentNew = null;
        setTrouble({ text: `${now.name} has the picture you sent before. Press Save to use this one instead.` });
      } else if (screen === "replace" && now) setTrouble({ text: "This sub-fief doesn't have your new picture. Press Save to try again." });
      else toList();
    });
  }
  async function replace() {
    if (swap?.state !== "ready") {
      if (swap?.state !== "failed") parts.shotFault.textContent = swap ? "Your picture is still uploading. Wait until it's ready, then press Save." : "Choose a picture.";
      parts.choose.focus(); return;
    }
    const { name } = chosen;
    await during("Saving…", async () => {
      try {
        if (sentNew && sentNew !== swap.draft) { // the one before may have been saved: from here on a new name in the list must mean this one
          await readNewest();
          const now = mine.fiefs.find((f) => f.id === chosen.id);
          if (!now) { lost(chosen); return; }
          chosen = now;
        }
        sentNew = swap.draft;
        const { fief, published } = await register.replace({ id: chosen.id, draft: swap.draft });
        finish(fief, published, "replace");
      } catch (error) {
        const elsewhere = open && screen !== "replace"; // closed and opened again meanwhile
        if (!open || elsewhere) toast(unclear(error) ? `It isn't clear whether the new picture of ${name} was saved.` : `The new picture of ${name} wasn't saved.`);
        if (error.code === "other-member") await otherMember(error);
        else if (elsewhere && !OVER.includes(error.code)) return;
        else if (error.code === "fief") await gone(error);
        else if (stepOf(error.code ?? "") === "details") { dropSwap(); paintShot(); parts.shotFault.textContent = textOf(error); } else fail(troubleOf(error));
      }
    });
    if (!open && screen === "replace") screen = "list";
    if (screen !== "replace") dropSwap();
  }
  async function remove() {
    await during("Removing…", async () => {
      const one = chosen;
      try { await register.relinquish(one.id); } catch (error) {
        if (error.code !== "fief") away(unclear(error) ? `It isn't clear whether ${one.name} was removed. Open My sub-fiefs to check.` : `${one.name} wasn't removed.`);
        if (error.code === "other-member") await otherMember(error);
        else if (error.code === "fief") await gone(error);
        else fail(troubleOf(error));
        return;
      }
      removed(one);
    });
  }
  function removed({ id, name }) {
    reads++;
    mine.fiefs = mine.fiefs.filter((f) => f.id !== id);
    map.hideFief(id);
    away(`${name} was removed.`);
    toList(`${name} was removed. Other people may still see it for a few minutes.`);
  }
  // The service does not have this sub-fief any more. The list is read again before anything is said.
  async function gone(error) {
    const { id, name } = chosen;
    try { await readNewest(); } catch (next) { if (next.code === "other-member") await otherMember(next); else setTrouble({ text: textOf(next) }); return; }
    if (mine.fiefs.some((f) => f.id === id)) { setTrouble({ text: textOf(error) }); return; }
    lost({ id, name });
  }
  function lost({ id, name }) { map.hideFief(id); away(`${name} was already removed.`); toList(`${name} was already removed.`); }
  function toList(words = "") { chosen = null; dropSwap(); trouble = null; note = words; go("list"); if (open) void begin(); }

  // ---- the screens ----
  const cardOf = (fief, src) => fiefCard({ uid: fief.id ? `m:${fief.id}` : "", title: fief.name, member: fief.member, character: fief.character, ...(src ? { src } : {}) }, icon(28));
  const placeWords = (fief) => `${map.label(fief.map)}${fief.sietch ? `, ${fief.sietch}` : ""}`;
  const placedAt = ({ map: key, sietch }) => `${at(key)}${sietch ? `, ${sietch}` : ""}`;
  const canAddHere = () => openMaps().includes(map.key());
  function addPart() {
    if (!mine.characters.length) return { kids: [h("p", {}, `You haven't registered a character yet. ${registerHint || "Register one on the website this map belongs to, then open the map again."}`)] };
    if (!usable().length) return { kids: [h("p", {}, "None of your characters were found on the game server. Try again later.")] };
    if (mine.fiefs.length >= mine.limits.fiefs) return { kids: [h("p", {}, `You've reached your limit of ${mine.limits.fiefs} sub-fiefs. Remove one before you add another.`)] };
    if (!mine.maps.length) return { kids: [h("p", {}, "Sub-fiefs can't be added right now. Try again later.")] };
    if (!canAddHere()) { const [{ map: key }] = mine.maps; return { kids: [h("p", {}, `Sub-fiefs can only be added ${at(key)} right now.`)], main: [`Go to ${label(key)}`, async () => { if (!(await move(key, null))) return; if (map.key() !== key) { mapChanged(); return; } if (entry) await toStep(entry.step); else go("list"); }] }; }
    return entry
      ? { kids: [h("p", {}, "You have a sub-fief that isn't saved yet. ", link("Start over", () => { dropEntry(); add(); }))], main: ["Continue", () => toStep(resumeStep(entry, shot?.state === "ready"))] }
      : { main: ["Add a sub-fief", add] };
  }
  async function toPlace(fief) {
    const there = await move(fief.map, fief.sietch ?? null);
    if (!there) return;
    if (map.key() !== fief.map) { mapChanged(); return; } // the member chose another map while this one opened: this place is not on it
    if (there.missing) { setTrouble({ text: `${fief.sietch} isn't running right now. The map will show this sub-fief when it's back.` }); return; }
    map.reveal();
    map.flyTo(fief);
    if (map.narrow()) close(); else void begin();
  }
  function rowOf(fief) {
    const act = (text, more, run) => button(text, run, { "aria-label": `${text}${more}` });
    return h("li", {},
      h("div", { class: "fiefs-item" }, h("span", { class: "fiefs-thumb" }, icon(28), fiefPicture({ uid: `m:${fief.id}`, title: fief.name, picture: fief.picture }, "")),
        h("div", {}, h("b", {}, fief.name), h("span", { class: "muted" }, [fief.character, placeWords(fief)].filter(Boolean).join(" · ")))),
      h("div", { class: "fiefs-row" },
        act("Show", ` ${fief.name} on the map`, () => { trouble = null; void toPlace(fief); }),
        act(fief.picture ? "Replace picture" : "Add a picture", ` ${fief.picture ? "of" : "to"} ${fief.name}`, () => { chosen = fief; sentNew = null; dropSwap(); trouble = null; go("replace"); }),
        act("Remove", ` ${fief.name}`, () => { chosen = fief; trouble = null; go("remove"); })));
  }
  const SCREENS = {
    loading: () => ({ heading: "Loading your sub-fiefs…", kids: [h("div", { class: "fiefs-wait", "aria-hidden": "true" }, h("i"), h("i"), h("i"))] }),
    fault() {
      const { code } = trouble;
      const heading = SIGNED_OUT.includes(code) ? "You're signed out" : code === "blocked" ? "You can't add sub-fiefs" : "Your sub-fiefs can't be shown";
      return { heading, main: SIGNED_OUT.includes(code) || code === "blocked" ? ["Close", () => close()] : ["Try again", () => { trouble = null; mine = null; go("loading"); return begin(); }] };
    },
    list() {
      const more = addPart();
      parts.addable = canAddHere();
      if (!mine.fiefs.length) return { heading: "You have no sub-fiefs yet", kids: [h("p", { class: "muted" }, "Put your base on the map with a name and a picture, so other members can find it."), ...(more.kids ?? [])], main: more.main };
      return { heading: `${mine.fiefs.length} of ${mine.limits.fiefs} sub-fiefs`, kids: [h("ul", { class: "fiefs-list" }, mine.fiefs.map(rowOf)), ...(more.kids ?? [])], main: more.main };
    },
    character() {
      const pick = (c) => h("button", { type: "button", class: "look-opt", "aria-pressed": String(entry.character === c.name), disabled: !c.found, onclick: (e) => {
        entry.character = c.name; keep(); setTrouble(null);
        for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      } }, h("span", {}, c.label, !c.found && h("span", { class: "sub-note" }, "Not found on the game server")));
      return { step: 1, heading: "Which character owns this base?", kids: [h("div", { class: "fiefs-field look-opts", role: "group", "aria-label": "Character" }, mine.characters.map(pick))], back: () => toList(),
        main: ["Next", () => { if (usable().some((c) => c.name === entry.character)) void toStep("details"); else setTrouble({ text: "Choose a character." }); }] };
    },
    details() {
      parts.name = h("input", { type: "text", autocomplete: "off", spellcheck: "false", enterkeyhint: "next", "aria-label": "Base name" });
      parts.name.value = entry.name;
      parts.nameFault = h("p", { class: "fiefs-fault", role: "alert" });
      const judge = () => { const fault = entry.name.trim() === "" ? "" : register.name(entry.name).fault ?? ""; parts.nameFault.textContent = fault; parts.name.setAttribute("aria-invalid", String(fault !== "")); };
      parts.name.addEventListener("input", () => { entry.name = parts.name.value; keep(); if (parts.nameFault.textContent) judge(); });
      parts.name.addEventListener("change", judge);
      parts.name.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); toPinIfReady(); } });
      const field = shotField();
      queueMicrotask(paintShot);
      return { step: 2, heading: "Name your base and add a picture", kids: [h("div", { class: "fiefs-field" }, h("span", { class: "fiefs-label", "aria-hidden": "true" }, "Base name"), parts.name, parts.nameFault, h("p", { class: "fiefs-hint" }, "2 to 40 characters.")), field], back: () => toStep("character"), main: ["Next", toPinIfReady] };
    },
    pin() {
      const here = whereOf(map.key());
      if (!here) { const more = addPart(); return { step: 3, heading: "Show where your base is", kids: more.kids, back: () => toStep("details"), main: more.main }; }
      parts.pinWords = h("p", { class: "fiefs-pinned", role: "status" });
      parts.closer = link("Zoom in on the pin", () => { picker.goToPin(); setTrouble(null); canvas.focus({ preventScroll: true }); });
      queueMicrotask(paintPin);
      return { step: 3, heading: "Show where your base is", back: () => toStep("details"), main: ["Next", toCheck], kids: [
        parts.pinWords, parts.closer,
        h("p", { class: "fiefs-hint" }, `Your sub-fief will be ${placedAt(here)}.${mine.maps.length > 1 ? " To choose another map, use the map button at the top." : ""}`),
        h("p", { class: "fiefs-hint fiefs-keys" }, "Keyboard: the arrow keys move the mark, Enter sets the pin, and Tab returns to this panel. Hold Shift for small steps.")
      ] };
    },
    check() {
      const place = whereOf(entry.pin.map);
      const fief = { name: entry.name, member: mine.member.name, ...(mine.list === 2 ? { character: mine.characters.find((c) => c.name === entry.character)?.label } : {}), map: entry.pin.map, sietch: place?.sietch };
      return { step: 4, heading: "Check your sub-fief", back: () => toStep("pin"), main: ["Confirm", confirm], kids: [
        h("p", {}, mine.list === 2 ? "Everyone who can open the map will see this: your base, your character and Discord name, the place and the picture." : "Everyone who can open the map will see this: your base, your Discord name, the place and the picture."),
        cardOf(fief, shot?.url), h("p", { class: "muted" }, `It will be ${placedAt(fief)}, at the pin.`),
        parts.calm = asking && !entry.sent ? h("p", { class: "fiefs-hint" }, "Nothing is published until you confirm.") : null] };
    },
    saved() {
      const { fief, published, fresh } = saved;
      const claim = fresh === "claim";
      return { heading: !claim ? "Your new picture is saved" : published ? "Your sub-fief is on the map" : "Your sub-fief is saved", main: ["Done", () => toList()], kids: [
        cardOf(mine.list === 2 ? fief : { ...fief, character: "" }),
        h("p", {}, published ? "Other people will see it within about 5 minutes." : "It may take a few minutes before other people see it.")] };
    },
    replace() {
      const field = shotField();
      queueMicrotask(paintShot);
      return { heading: `${chosen.picture ? "Replace the picture of" : "Add a picture to"} ${chosen.name}`, kids: [h("p", { class: "muted" }, "The pin and the name stay the same."), field], back: () => toList(), main: ["Save", replace] };
    },
    remove: () => ({ heading: `Remove ${chosen.name}?`, kids: [h("p", {}, "This removes the sub-fief and its picture. It can't be undone.")], back: () => toList(), main: ["Remove", remove, "danger"] })
  };

  // ---- the pin ----
  function paintPin() {
    if (!open || screen !== "pin" || !parts.pinWords?.isConnected) return;
    const pin = picker.pin();
    const words = !pin ? "Click or tap the map where your base stands. Drag to move the map." : picker.exact() ? "Pin set. If it isn't exactly right, click or tap again to move it." : picker.flying() ? "Zooming in, so you can set the exact place…" : "Zoom in closer to set the exact place.";
    if (parts.pinWords.textContent !== words) parts.pinWords.textContent = words;
    parts.closer.hidden = !pin || picker.exact() || picker.flying();
    if (pin && parts.note) parts.note.hidden = true; // read by now, and a phone needs the room
    layout();
  }
  function pinChanged() {
    const pin = picker.pin();
    if (!entry || !pin) return;
    const next = { map: map.key(), x: pin.x, y: pin.y };
    const other = !entry.pin || !samePlace(entry.pin, next);
    entry.pin = next; keep();
    if (trouble?.pin || (trouble && other)) setTrouble(null); // what else went wrong is not put right by looking at the pin again
    paintPin();
  }
  const pinned = (result) => { if (result === "outside") setTrouble({ text: "That's outside the map. Choose a place on the map.", pin: true }); return result; };

  // ---- opening and closing ----
  function paintOpener() {
    const on = FIEF_MAPS.includes(map.key());
    opener.hidden = !on || open;
    tab.hidden = !on;
    canvas.ownerDocument.body.classList.toggle("has-fiefs", on);
  }
  function show() {
    if (open) return;
    beforeOpen();
    open = true;
    box.hidden = false;
    canvas.ownerDocument.body.classList.add("sheet-fiefs");
    paintOpener();
    trouble = null;
    const before = missed; missed = null;
    if (mine && entry && !ended) { start(); if (before && entry) setTrouble(before); } else go("loading"); // the list is shown only as it is now
    void begin();
  }
  function close({ quiet = false } = {}) {
    if (!open) return;
    open = false;
    picker.stop();
    box.hidden = true;
    canvas.ownerDocument.body.classList.remove("sheet-fiefs");
    if (!busy) { trouble = null; note = ""; chosen = null; dropSwap(); if (screen === "saved" || screen === "remove" || screen === "replace") screen = "list"; }
    paintOpener();
    layout();
    if (!quiet) (tab.offsetParent ? tab : opener.hidden ? canvas : opener).focus({ preventScroll: true });
  }
  // The map changed under the panel. `opening`: while the map of the pin step was still on its way.
  function mapChanged(opening = false) {
    paintOpener();
    if (!open || moving) return;
    if (!FIEF_MAPS.includes(map.key())) {
      const under = Boolean(entry);
      close({ quiet: true });
      if (under) toast(`What you entered is kept. Open ${openMaps().map(label).join(" or ")} to continue.`);
      return;
    }
    const placing = opening || screen === "pin" || screen === "check";
    if (entry?.pin && entry.pin.map !== map.key()) {
      entry.pin = null; keep();
      if (!placing) toast("You changed the map, so your pin was removed. Set it again in step 3.");
      else if (whereOf(map.key())) note = `You changed the map, so set your pin again ${at(map.key())}.`;
    }
    if (placing) { picker.stop(); void toStep("pin"); }
    else if (screen === "list" && parts.addable !== canAddHere()) paint();
  }

  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); if (!busy) close(); }
    if (e.key === "Tab" && e.shiftKey && screen === "pin" && e.target === closeButton) { e.preventDefault(); canvas.focus({ preventScroll: true }); }
    e.stopPropagation(); // the map's own keys wait while the keyboard is in the panel
  });
  // A phone's keyboard lies over the page without making it smaller. What it covers is read here, so the sheet stands on top of it.
  // Where more lies beyond an edge of what scrolls, that edge fades: a line of text that is cut through looks broken.
  const fade = () => {
    body.classList.toggle("more", body.scrollHeight - body.clientHeight - body.scrollTop > BELOW + 1);
    body.classList.toggle("past", body.scrollTop > ABOVE + 1);
  };
  body.addEventListener("scroll", fade, { passive: true });
  new ResizeObserver(fade).observe(body);
  new MutationObserver(fade).observe(body, { childList: true, subtree: true, characterData: true, attributeFilter: ["hidden"] });
  const seen = window.visualViewport;
  const fitKeyboard = () => {
    const keys = seen.scale > 1.01 ? 0 : Math.round(window.innerHeight - seen.height - seen.offsetTop);
    box.classList.toggle("typing", keys > 60);
    box.style.setProperty("--keys", `${Math.max(0, keys)}px`);
  };
  for (const event of ["resize", "scroll"]) seen?.addEventListener(event, fitKeyboard);
  canvas.ownerDocument.addEventListener("visibilitychange", () => { if (!canvas.ownerDocument.hidden && open && screen === "list" && !busy) void begin(); }); // looked at again
  paintOpener();

  return {
    mapChanged: () => mapChanged(), pinChanged, close, paintPin,
    isOpen: () => open,
    box: () => (open ? box : null),
    placing: () => open && (screen === "pin" || screen === "check" || screen === "saved"),
    opener: () => opener,
    // what main.js passes on while the pin is being set
    tap: (x, y) => pinned(picker.tap(x, y)),
    key(e) {
      if (e.key === "Tab" && !e.shiftKey) { (parts.main ?? closeButton).focus(); return true; }
      if (e.key === "Escape") { if (!busy) void toStep("details"); return true; } // Back
      return pinned(picker.key(e)) !== null;
    },
    // at the start, with a token that does not live long: what it says is there when the panel is opened
    warm: () => read().catch(() => {}),
    forget: dropEntry // the page was opened signed out
  };
}
