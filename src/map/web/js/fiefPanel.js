// fiefPanel.js -- "My sub-fiefs" (#482): where a member puts a sub-fief on the map, gives it a new picture, or removes it. Only on a page with a register; the
// calls are fiefRegister.js's, the pin is pointPicker.js's, and main.js hands both in with the map itself.
//
// Three steps: the character, the name and the picture, the pin. Then the card as other members will see it, and only Confirm publishes. Nothing that was entered
// is lost by an error or by closing the panel: the entries stay in this tab's storage until they are saved, all but the picture. Never the token, the session or
// who is signed in.
//
// Where the service has pictures approved first (#509), a sub-fief is on the map at once and its new picture is not. Only this panel shows the owner a picture that
// waits, and says so beside it. The card on the map shows them what other members see. Who may approve has one more entry here, "Pictures to check": one picture at a
// time, and each decision names the very picture that was on the screen.

import { eachOf, FIEF_MAPS, fiefOwner } from "./fiefs.js"; // where the button is. The service says on which of them it takes new ones; the member's list is on both
import { fiefCard, fiefPicture, h, keepPicture } from "./panels.js";

const STEPS = ["character", "details", "pin", "check"];
const ASIDE = ["replace", "remove", "saved", "judge"]; // screens about a sub-fief that is in the list already, or about somebody else's picture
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
// What its owner reads of the newest picture of a sub-fief: [what it is, what that means], or null when it is the one that everybody sees.
export function pictureState({ picture, waiting, refused }) {
  const what = picture ? "New picture" : "Picture";
  if (waiting) return [`${what} waiting for approval`, picture ? "The old one stays on the map until then." : "Other members will see it when it's approved."];
  return refused ? [`${what} not approved`, picture ? "The old one is still on the map. You can choose another one." : "You can add another one."] : null; // the button beside it says "Replace" or "Add"
}
// Whether the list has a new picture of this sub-fief: one that `one`, the sub-fief as it was before, did not have. A waiting one keeps its name when it is approved.
// One that was not approved has no name any more, so the list cannot say which one that was.
export const hasNewPicture = (now, one) => [now.waiting, now.picture].some((name) => Boolean(name) && name !== one.waiting && name !== one.picture);
// How long a picture has waited. A page's clock may be wrong, so it is never less than nothing.
export function waitWords(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const [n, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 2 * 24 * 60 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / (24 * 60)), "day"];
  return n ? `Waiting for ${n} ${unit}${n === 1 ? "" : "s"}` : "Waiting for less than a minute";
}
const countWords = (n) => `${n === 0 ? "No" : n} picture${n === 1 ? "" : "s"} to check`;
// Whether two lists say the same of the same sub-fiefs, in any order.
const sameList = (a, b) => {
  const told = (list) => JSON.stringify(list.map((f) => [f.id, f.name, f.map, f.x, f.y, f.picture ?? "", f.waiting ?? "", Boolean(f.refused)]).sort((one, other) => (one[0] < other[0] ? -1 : 1)));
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
const GONE = [...OVER, "denied"]; // nothing of the member may be shown any more
const AGAIN = ["offline", "timeout", "down", "answer", "busy", "storage", "slow-down", "too-many", "upload-slow"]; // worth sending the same picture again
const COULD_NOT_LOAD = "This panel couldn't be loaded. Check your internet connection, then try again.";
const BROKEN = "Something went wrong. Try again in a few minutes.";
const KEPT = "What you entered is kept in this tab, except the picture.";
const NO_CHARACTER = "The character you chose can't be used any more.";
const LOADING = "Loading your sub-fiefs…";
const TWIN = "You already have a sub-fief with this name at this place. To add another one, press Confirm again.";
const unsaved = (name) => `${name} was already saved, without your latest changes.`;
// What came of a save, when the session ended or the member was refused before its answer: no name, as somebody else may be looking by then (#501).
const DONE = { claim: "Your sub-fief was saved.", replace: "Your new picture was saved.", remove: "Your sub-fief was removed.", decide: "Your decision was saved." };
const NOT_DONE = { claim: "Your sub-fief wasn't saved.", replace: "Your new picture wasn't saved.", remove: "Your sub-fief wasn't removed.", decide: "Your decision wasn't saved." };
const UNCLEAR = { claim: "It isn't clear whether your sub-fief was saved.", replace: "It isn't clear whether your new picture was saved.", remove: "It isn't clear whether your sub-fief was removed.", decide: "It isn't clear whether your decision was saved." };
const swapWords = (fief) => (fief.picture || fief.waiting ? "Replace picture" : "Add a picture");
const putRight = (other, fief) => (other === "picture" ? `To change its picture, use ${swapWords(fief)}.` : `To change its ${other}, remove it and add it again.`);
const HOLD_MS = 500; // so long after a picture came up, or after the question, a press is the second half of the one before, or a slip of the finger
const ABOVE = 4; const BELOW = 14; // what scrolls has this much empty room at its start and its end (.fiefs-body)

// `client()` resolves to the register's client, and rejects when its file cannot be loaded. `map` is the page's map: key(), label(key), show(map, sietch), shows(map,
// sietch), flyTo(fief), reveal(), showFief(fief), hideFief(id). `picker` is the point picker. `onLayout` hears that the panel opened, closed or changed its size. `registerHint`: the site's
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
  let ended = null; // { error, came }: what may be shown came to an end while something was being saved. `came`: what came of that
  let trouble = null; // { text, check, over, pin, came }: what went wrong on this screen. `over`: nothing can be saved any more. `pin`: a pin puts it right
  let missed = null; // the same, for what went wrong while the panel was closed: said when the list has been read again. `claim`: it is about the entries.
  // `done()`: an answer was lost, this one or one before; what to say when the list shows that it was done all the same
  let unsure = ""; // what a lost answer leaves open, without a name, until a list has been read: said again when the session ends before that (#503)
  let doubt = false; // an earlier answer about `chosen` was lost, and no list has settled it: then nothing may be called not done (#501)
  let stored = false; // the entries are in the tab's storage, so they outlive this page
  let sentNew = null; // the picture of the last Save of a new picture, until the list is known to have it or not
  let sentDraft = null; // the picture that went with entry.sent. After the page is loaded anew it is not known: then every picture is another one
  let asking = true; // Confirm has not been pressed for these entries
  let twin = ""; // the id of the sub-fief this member was told of, as it has the same name and place
  let note = ""; // something to know on this screen
  let moving = 0; // how many times the panel itself is changing the map right now
  let turned = false; // the member chose another map while something was being saved
  let reads = 0;
  let reading = 0; // how many of them are under way
  let onMap = new Set(); // the names of the pictures in everybody's list
  const followed = new Set(); // those of them that the member's own list was read again for
  // What is waited for may come when the member has gone on. So whatever goes on after a wait asks first: is it still the same screen (stay()), the same opening
  // of the panel and the same member (the job of during())? And it holds on to the sub-fief, the picture and the entries it began with (#497).
  let judged = null; // the pictures that wait for approval, while that screen is up: { at, one, last, pictures }
  let screens = 0;
  let visits = 0;
  const stay = () => { const began = screens; return () => open && screens === began; };
  let height = 0; // the panel's, when it was closed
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
  const marks = [opener, tab].map((place) => [place, place.textContent, h("span", { class: "fiefs-mark", "aria-hidden": "true" })]);
  rail.prepend(opener, box);
  nav.append(tab);

  const button = (text, onclick, more = {}) => h("button", { type: "button", class: "btn", onclick, ...more }, text);
  const link = (text, onclick) => h("button", { type: "button", class: "link", onclick }, text);
  // How many pictures wait for this member to approve them, on both buttons of the map.
  function paintMarks() {
    const n = mine?.toCheck ?? 0;
    for (const [place, name, mark] of marks) {
      mark.textContent = n > 99 ? "99+" : n;
      if (n) { place.append(mark); place.setAttribute("aria-label", `${name}, ${countWords(n)}`); } else { mark.remove(); place.removeAttribute("aria-label"); }
    }
  }
  const textOf = (error) => {
    const text = error?.text ?? BROKEN;
    return error?.code === "session" && entry && stored ? text.replace("Your session has ended.", `Your session has ended. ${KEPT}`) : text;
  };
  const tell = (text) => { live.textContent = ""; live.textContent = text; };
  const away = (words) => { if (!open) toast(words); }; // what came of something after the panel was closed
  const named = (name) => h("span", { class: "fiefs-name" }, name); // a name inside a title
  const entitle = (words) => { // the title is drawn in capitals, and a browser would hand those to a screen reader: the label keeps the words as they are written (#507)
    parts.heading.replaceChildren(...[words].flat());
    parts.heading.setAttribute("aria-label", parts.heading.textContent);
  };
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
  function dropEntry() { entry = null; twin = ""; asking = true; eachOf(() => picker.stop(), dropShot, keep); }
  // What is entered now that is something else than what was sent, in words: "name", "character and place", "picture" when that alone is, or "".
  function changed() {
    const { asked } = entry.sent;
    const name = register.name(entry.name).name ?? entry.name;
    const all = [entry.character !== asked.character && "character", name !== asked.name && "name", entry.pin && !samePlace(entry.pin, asked) && "place"].filter(Boolean);
    if (all.length) return all.join(", ").replace(/, (?=\w+$)/, " and ");
    return shot && shot.draft !== sentDraft ? "picture" : "";
  }
  // The answer to a claim was lost, and the list has the sub-fief: its entries are done with. Returns what to say of it, or "".
  function settle() {
    const there = !busy && entry?.sent && findClaimed(mine.fiefs, entry.sent.before, entry.sent.asked);
    if (!there) return "";
    const other = changed();
    const words = other ? `${unsaved(there.name)} ${putRight(other, there)}` : `${there.name} was saved.`;
    dropEntry();
    return words;
  }

  // Whatever call the service refuses because nobody is signed in, or because the member is blocked: who sits here next must not find the entries.
  function shutOut({ code }) {
    if (code !== "no-token" && code !== "blocked") return false;
    dropEntry(); dropSwap();
    return true;
  }

  // ---- reading what is mine ----
  // One client for the page: the token signs in once, so a second one would be signed out. A file that did not come is asked for again next time.
  let loading = null;
  const loadClient = () => (loading ??= client().catch(() => { loading = null; throw Object.assign(new Error("load"), { code: "load", text: COULD_NOT_LOAD }); }));
  // Returns whether this was the newest reading: what an older one brings is passed over, its error too, unless it says that somebody else is signed in.
  async function read() {
    const turn = ++reads;
    let next;
    reading++;
    try {
      register ??= await loadClient();
      next = await register.mine();
    } catch (error) {
      if (turn !== reads && error.code !== "other-member") return false;
      shutOut(error);
      throw error;
    } finally { reading--; }
    if (turn !== reads) return false;
    mine = next; unsure = "";
    paintMarks();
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
    const had = entry;
    try { if (!(await read())) return; } catch (error) {
      if (error.code === "other-member") { await otherMember(error); return; }
      const over = GONE.includes(error.code) && !busy; // while something is saved, that says what came of it
      if (!open || (screen !== "loading" && !over)) return;
      if (over) { if (screen !== "fault") end(error); return; } // heard() may have said it
      trouble = { text: textOf(error), code: error.code };
      go("fault");
      return;
    }
    if (!open) return;
    if (screen === "loading" || crowded()) {
      const at = crowded() ? canvas.ownerDocument.activeElement : null; // listed() has asked, not the member: who is typing somewhere else on the page goes on there
      if (had && !entry) note = NO_CHARACTER; // read() has dropped the entries
      start();
      if (at && at !== canvas.ownerDocument.body && !box.contains(at)) at.focus({ preventScroll: true });
      return;
    }
    const words = ASIDE.includes(screen) ? "" : settle(); // such a screen is about another sub-fief: the list says it, which comes after it
    if (words) { trouble = null; note = words; go("list"); } else if (!busy && !entry && STEPS.includes(screen)) { trouble = null; note = NO_CHARACTER; go("list"); }
    else if (screen === "list" && JSON.stringify(mine) !== JSON.stringify(old)) {
      note = [parts.note?.textContent, !sameList(mine.fiefs, old.fiefs) && "Your list has changed."].filter(Boolean).join(" ");
      repaint();
    } else if (screen === "saved" && !busy) {
      const now = mine.fiefs.find((f) => f.id === saved.fief.id);
      if (!now || sameList([now], [saved.fief])) return;
      saved = { ...saved, fief: now, published: saved.published || onMap.has(now.picture) };
      repaint();
    }
  }
  function repaint() {
    const held = body.contains(canvas.ownerDocument.activeElement) || foot.contains(canvas.ownerDocument.activeElement);
    paint();
    if (held) parts.heading.focus({ preventScroll: true }); // what had the keyboard is gone
  }
  // What is the member's leaves the screen and the memory. The entries stay, all but the picture: only the same member gets them back.
  function letAllGo() {
    mine = null; chosen = null; saved = null; onMap = new Set(); followed.clear();
    eachOf(paintMarks, dropJudged, () => picker.stop(), dropShot, dropSwap, ...(open ? [] : [who, body, told, live]).map((part) => () => part.replaceChildren())); // closed, it still has the last screen in it
  }
  // Nothing of the member may be shown any more. `came`: what came of what was being saved.
  function end(error, came = "") {
    const words = came || (open || missed ? unsure : ""); // closed, it is said once: the next time when the panel is opened
    letAllGo(); missed = null; note = "";
    if (!open) { screen = "list"; if (words) toast(words); return; }
    trouble = { text: [words, textOf(error)].filter(Boolean).join(" "), code: error.code, came: words, refused: error.refused };
    go("fault");
  }
  // Says, and returns, whether it came to that while something was being saved: then `came` is all that may be said of it. during() does the rest.
  function cut(came, error) {
    if (GONE.includes(error?.code)) { shutOut(error); ended = { error }; } // the newest word of it
    if (ended) ended.came = came;
    return ended !== null;
  }
  function again() { note = trouble?.came ?? ""; trouble = null; mine = null; go("loading"); return begin(); }
  const crowded = () => screen === "fault" && ["too-many", "slow-down"].includes(trouble.code); // the member's own list was refused for that
  // Everybody's list has come, so there are not too many requests any more: the member's own is read again (#505). The screen stays as it is until that is here.
  // Also when everybody's has a picture that still waits in the member's own: it has been approved (#509). Once for each picture, not with every list.
  // `list`: nothing when it has not changed.
  async function listed(list) {
    if (list) onMap = new Set(list.fiefs.map((f) => f.picture).filter(Boolean));
    if (!open || busy || reading) return; // the next list asks again
    const approved = ["list", "saved"].includes(screen) ? mine.fiefs.map((f) => f.waiting).filter((name) => onMap.has(name) && !followed.has(name)) : [];
    if (!approved.length && !crowded()) return;
    const before = mine;
    await begin();
    if (mine && mine !== before) for (const name of approved) followed.add(name); // it has been read; otherwise the next list asks again
  }
  // What the client says of who is signed in, as it happens (#501). While something is being saved it waits for the answer, which tells the member what came of it.
  function heard(code, error) {
    if (code === "in") { // they may see everything again
      ended = null;
      // When it is the member's own list that was refused, and not everybody's, it would be refused again and take everything off the page each time: Try again asks for it.
      if (open && screen === "fault" && !busy && trouble.refused !== "mine") void again();
      return;
    }
    if (code === "other-member") {
      if (busy) return; // the call is refused with this, and so is a list that is being read
      unsure = "";
      if (!open) { dropEntry(); letAllGo(); missed = null; note = ""; } else if (!reading) void otherMember(error);
      return;
    }
    shutOut(error);
    if (busy) { ended = { error }; return; }
    if (open && ((screen === "loading" && reading) || (screen === "fault" && trouble.code === error.code))) return; // what is being read is refused with this
    end(error, trouble?.came);
  }
  // The first screen: where the entries go on, or the list. With it comes what went wrong while nobody could see it.
  function start() {
    const before = missed;
    const done = before?.done?.() ?? "";
    note = done || note;
    missed = null; trouble = null; chosen = null; dropSwap();
    const words = entry && settle();
    if (words) { toList([done, words].filter(Boolean).join(" ")); return; } // and what went wrong with these entries is put right
    if (!entry || (before && !before.claim)) go("list");
    else {
      const step = resumeStep(entry, shot?.state === "ready");
      if (step !== entry.step && !shot) note = "What you entered is still here. Choose your picture again.";
      void toStep(step);
    }
    if (before && !done) setTrouble({ text: before.text, check: before.check });
  }
  // Somebody else is signed in by now: what was entered is not theirs.
  async function otherMember(error) {
    dropEntry(); letAllGo(); note = ""; unsure = "";
    missed = { text: textOf(error) };
    go("loading");
    await begin();
  }

  // ---- showing a screen ----
  function go(name) {
    screen = name; screens++;
    if (name === "loading" || name === "fault" || name === "list") live.textContent = ""; // what was said of the screen before is over
    if (!open) return;
    paint();
    if (name === "pin" && picker.active()) { canvas.focus({ preventScroll: true }); tell(`Step 3 of 3. ${parts.heading.textContent}.`); } else parts.heading.focus({ preventScroll: true }); // the map takes the keyboard, so the heading is said
    body.scrollTop = 0;
  }
  function paint() {
    const { heading, kids = [], back = null, step = 0, first = null, other = null, about = null, ...rest } = SCREENS[screen]();
    const main = trouble?.over ? ["Close", () => close()] : rest.main; // to try again would only be refused again
    parts = { ...parts, heading: h("h3", { tabindex: "-1" }) };
    entitle(heading);
    if (about) parts.heading.setAttribute("aria-describedby", about); // read out with it, as it gets the keyboard
    box.dataset.screen = screen;
    const known = mine && screen !== "loading" && screen !== "fault"; // until the service has answered, nobody knows who is looking
    who.replaceChildren(...(known ? ["Signed in as ", h("b", {}, mine.member.name)] : []));
    who.hidden = !known;
    if (screen !== "loading") box.style.height = "";
    steps.hidden = !step;
    steps.replaceChildren(...(step ? [h("span", {}, step > 3 ? "Preview" : `Step ${step} of 3`), h("span", { class: "fiefs-bars", "aria-hidden": "true" }, [1, 2, 3].map((n) => h("i", { class: n <= step ? "on" : "" })))] : []));
    const said = screen === "loading" ? "" : note; // it waits for the screen it is for
    body.replaceChildren(...[first, parts.heading, parts.note = said && h("p", { class: "fiefs-note" }, said), ...kids].flat().filter(Boolean));
    if (said) note = "";
    parts.main = main && button(main[0], () => { if (!busy) void main[1](); }, { class: `btn big ${main[2] ?? "primary"}` });
    parts.other = other && !trouble?.over && button(other[0], () => { if (!busy) void other[1](); }, { class: "btn big" });
    foot.replaceChildren(...[back && button("Back", () => { if (!busy) void back(); }, { class: "btn big" }), parts.other, parts.main].filter(Boolean));
    foot.hidden = !foot.firstChild;
    paintTrouble();
    layout();
  }
  function paintTrouble() {
    told.replaceChildren(...(trouble ? [h("p", {}, trouble.text), trouble.check && !trouble.over && link("Check my list", () => { if (!busy) void checkList(); })].filter(Boolean) : []));
  }
  function setTrouble(next) { trouble = next; paintTrouble(); layout(); }
  // What the service said. When the session is over, the button that would try again gives way to one that closes the panel.
  // An error without a code is a fault of this page, and the service may have done its part by then.
  const unclear = (error) => Boolean(error.perhaps) || !error.code;
  const troubleOf = (error) => ({ text: textOf(error), code: error.code, check: unclear(error), over: OVER.includes(error.code) });
  function fail(next) {
    if (!next.over) { setTrouble(next); return; }
    trouble = next;
    if (shutOut(next)) { mine = null; chosen = null; go("fault"); } else if (open) { paint(); parts.main.focus({ preventScroll: true }); }
  }
  // One thing at a time: while it runs its button says so, and a second press does nothing. The panel can be closed and opened again meanwhile. Then it says what it is
  // doing and nothing else can be begun, and when that is over the list is read as at any opening. `work` gets the job: here() is whether the member still is where
  // they pressed the button. That it still is the same member is the client's to know: it refuses what somebody before them asked for with "other-member" (#501).
  async function during(words, work, main = parts.main) {
    if (busy) return;
    busy = words; turned = false;
    const visit = visits;
    const job = { here: () => open && visits === visit };
    const before = main?.textContent;
    if (main) { main.textContent = words; main.setAttribute("aria-disabled", "true"); }
    tell(words);
    setTrouble(null);
    try { await work(job); } finally {
      busy = "";
      if (live.textContent === words) live.textContent = ""; // it is over: a reader that looks around must not find it
      if (main) { main.textContent = before; main.removeAttribute("aria-disabled"); }
      const over = ended; ended = null;
      if (over) end(over.error, over.came);
      else if (!open) { screen = "list"; chosen = null; dropSwap(); } // what close() left for it
      else if (!job.here() && screen === "loading") { entitle(LOADING); void begin(); }
      else if (turned && !trouble?.over) mapChanged(false, trouble);
      turned = false;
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
  // Shows a map for this screen. Returns null when nothing is to follow: it could not be shown (which is said), the member has left the screen or closed the panel,
  // or they chose another map or sietch while this one opened. `placing`: for the pin step.
  async function move(key, sietch, placing = false) {
    const still = stay();
    let there = null;
    moving++;
    try { there = await map.show(key, sietch); } catch { if (still()) { if (screen === "loading") go("list"); setTrouble({ text: BROKEN }); } } finally { moving--; }
    if (there?.left) { mapChanged(placing && still()); return null; }
    return there && still() ? there : null;
  }
  async function toPin() {
    if (!open) return; // refused after the panel was closed: the map stays where it is, and opening the panel comes back here
    screens++; // of two presses on Next the last one counts
    if (entry.pin && !whereOf(entry.pin.map)) { entry.pin = null; keep(); } // the service does not take that map any more
    const target = entry.pin?.map ?? map.key();
    const place = whereOf(target);
    if (!place) { picker.stop(); go("pin"); return; } // the map shown takes no sub-fiefs: the step says where they go
    const byKey = canvas.ownerDocument.activeElement?.matches(":focus-visible") ?? false;
    if (screen === "loading") entitle([target === "PolarCap" ? "Loading the " : "Loading ", named(map.label(target)), "…"]); // the list is there: it is the map that is waited for
    const there = await move(target, place.sietch, true);
    if (!there || !entry) return;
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
      parts.frame.replaceChildren(...(state === "ready" ? [h("img", { src: one.url, alt: mine.approval ? "Your picture" : "Your picture, as other members will see it" })] : words));
      parts.frame.classList.toggle("has", state === "ready");
      parts.frame.classList.toggle("failed", state === "failed");
      parts.choose.textContent = state === "none" ? "Choose a picture" : "Choose another picture";
      parts.choose.hidden = under;
      parts.cancel.hidden = !under;
      parts.again.hidden = !(state === "failed" && AGAIN.includes(one.error.code));
      parts.shotFault.textContent = state === "failed" ? textOf(one.error) : "";
      parts.shotHint.textContent = state === "ready" ? (mine.approval ? "When it's approved, other members will see it like this." : "This is how other members will see it.") : `JPEG, PNG or WebP, ${Math.floor(mine.limits.pictureBytes / (1024 * 1024))} MB or smaller.`;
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
    await during("Saving…", async (job) => {
      const own = entry; const picture = shot;
      if (!own || picture?.state !== "ready") return;
      asking = false; parts.calm?.remove();
      const asked = { character: own.character, name: own.name, ...own.pin, draft: picture.draft };
      try {
        await readNewest(); // what another page or an earlier try saved meanwhile is in it
        if (!entry && cut(NOT_DONE.claim)) return;
        if (!entry) { const words = `${asked.name} wasn't saved. ${NO_CHARACTER}`; away(words); note = words; if (job.here()) go("list"); return; }
        if (job.here() && map.key() !== asked.map) { asking = true; return; } // another map was chosen before anything was sent: the pin is asked for again
        const { sent } = own;
        const other = sent && changed();
        const there = sent && findClaimed(mine.fiefs, sent.before, sent.asked);
        if (there) { found(there, other, picture); return; }
        const same = mine.fiefs.find((f) => sameBase(f, asked));
        if (same && same.id !== twin) { // a duplicated tab has the same entries
          twin = same.id;
          away(`${asked.name} wasn't saved. Open My sub-fiefs to see why.`);
          if (job.here()) setTrouble({ text: TWIN }); else missed = { text: `${asked.name} wasn't saved. ${TWIN}`, claim: true };
          return;
        }
        remember(sentOf(mine.fiefs.map((f) => f.id), asked), picture.draft); // before it is sent: the page may be closed before the answer comes
        try {
          const { fief, published } = await register.claim(asked);
          if (other && !sameBase(fief, asked)) found(fief, other, picture); else finish(fief, published, "claim", picture); // the same picture is claimed once: the answer is the earlier sub-fief
        } catch (error) { if (!unclear(error)) { if (entry === own) remember(null); else delete own.sent; } throw error; }
      } catch (error) { await claimFailed(error, asked.name, own, job); }
    });
  }
  function remember(sent, draft = null) { if (!entry) return; sentDraft = draft; if (sent) entry.sent = sent; else delete entry.sent; keep(); }
  // The list has the sub-fief of a claim whose answer was lost. `other`: what has been entered since (changed()), and the service does not have that.
  function found(fief, other, picture) {
    if (!other) { finish(fief, false, "claim", picture); return; } // whether other members see it yet is not known
    if (cut("Your sub-fief was already saved, without your latest changes.")) { dropEntry(); return; }
    away(unsaved(fief.name));
    dropEntry();
    toList(`${unsaved(fief.name)} ${putRight(other, fief)}`);
  }
  async function claimFailed(error, name, own, job) {
    if (error.code === "other-member") { await otherMember(error); return; } // before anything is said: a line would name it
    const before = Boolean(own.sent); // an earlier answer about it was lost, and the list could not settle that: this refusal says nothing of it
    const came = unclear(error) || before ? UNCLEAR.claim : NOT_DONE.claim;
    if (came === UNCLEAR.claim) unsure = came;
    if (cut(came, error)) return;
    away(unclear(error) || before ? `It isn't clear whether ${name} was saved. Open My sub-fiefs to check.` : `${name} wasn't saved. Open My sub-fiefs to see why.`);
    const step = stepOf(error.code ?? "");
    const words = troubleOf(error);
    if (step === "character") try { await readNewest(); } catch (next) { // the list of characters has changed; if it cannot be read, the refusal still says what to do
      if (next.code === "other-member") { await otherMember(next); return; }
      if (cut(came, next)) return;
    }
    if (entry && entry === own) {
      if (step === "pin") { entry.pin = null; picker.stop(); }
      if (step === "details" && error.code !== "name") dropShot();
      if (step !== "check") { entry.step = step; keep(); }
    }
    if (!job.here()) {
      const text = words.check ? `It isn't clear whether ${name} was saved. Check your list before you try again.` : `${name} wasn't saved. ${words.text}`; // said after settle() has looked for it in the new list
      missed = { text, check: words.check, claim: Boolean(entry) };
      return;
    }
    if (!entry) { trouble = words; go("list"); return; }
    if (step === "check") { fail(words); return; }
    const visit = visits;
    await toStep(step);
    if (!open || visits !== visit || screen !== step) return;
    if (step === "details") (error.code === "name" ? parts.nameFault : parts.shotFault).textContent = words.text;
    else setTrouble(words);
    layout();
  }
  // `picture` is the one that was sent, whatever has been chosen since.
  function finish(fief, published, fresh, picture) {
    unsure = "";
    if (cut(DONE[fresh])) { if (fresh === "claim") dropEntry(); return; } // the picture goes with the rest
    // #509: one that waits is kept for the panel alone, and one that was not approved is not shown on. Where pictures are approved first, an approved one is read from
    // the service like everybody's, so that it is gone when it is taken off the map.
    if (picture?.url && !picture.stop.signal.aborted && !fief.refused && (fief.waiting || !mine.approval)) {
      const { uid, picture: name } = faceOf(fief);
      picture.used = true;
      keepPicture(uid, name ?? "", picture.url);
    }
    reads++; // an answer that was asked for before this does not know of it
    mine.fiefs = [...mine.fiefs.filter((f) => f.id !== fief.id), fief];
    if (fresh === "claim") dropEntry(); else if (swap === picture) dropSwap(); // a new picture for one leaves the entries of another alone
    chosen = null;
    map.showFief(fief);
    if (!open) { toast(savedWords(fief, fresh)); return; } // the member looks at something else by now: the map and the search stay as they are
    saved = { fief, published, fresh };
    const seen = map.shows(fief.map, fief.sietch); // or the member chose another map meanwhile, and that one stays as it is
    if (seen) map.reveal();
    go("saved");
    if (seen && fresh === "claim") map.flyTo(fief); // in the middle of what this smaller screen leaves free
  }
  async function checkList() {
    const on = screen; const one = chosen; const picture = swap;
    await during("Checking…", async (job) => {
      try { await readNewest(); } catch (error) { if (error.code === "other-member") await otherMember(error); else if (!cut(UNCLEAR[on] ?? UNCLEAR.claim, error) && job.here()) fail({ ...troubleOf(error), check: true }); return; }
      if (on !== "remove" && on !== "replace") {
        if (!entry) { if (job.here()) toList(NO_CHARACTER); else note = NO_CHARACTER; return; }
        const there = entry.sent && findClaimed(mine.fiefs, entry.sent.before, entry.sent.asked);
        const words = "Your list has no sub-fief with this name at this place.";
        if (there) found(there, changed(), shot);
        else if (job.here()) setTrouble({ text: `${words}${screen === "check" && !turned ? " Press Confirm to try again." : ""}` }); // entry.sent stays: what was sent may still arrive
        else missed = { text: `Your list has no sub-fief named ${entry.sent?.asked.name ?? entry.name} at this place.`, claim: true };
        return;
      }
      const now = mine.fiefs.find((f) => f.id === one.id);
      if (!now) { if (on === "remove") removed(one); else lost(one); return; }
      if (on === "remove") { if (job.here()) setTrouble({ text: `${now.name} wasn't removed. Press Remove to try again.` }); else missed = { text: `${now.name} wasn't removed.` }; return; }
      doubt = false;
      // Every new picture has a name of its own. Whether this is the one that was sent, or one from another tab, the list does not say (#501).
      const has = hasNewPicture(now, one);
      if (has && picture?.draft === sentNew) { away(newPicture(now)); toList(newPicture(now)); }
      else if (!job.here()) { if (!has) missed = { text: now.refused ? `${now.name} doesn't have your new picture.` : `The new picture of ${now.name} wasn't saved.` }; } // it may have been saved, and then not approved
      else if (has) { chosen = now; sentNew = null; setTrouble({ text: `${newPicture(now)} Press Save to use this one instead.` }); }
      else setTrouble({ text: "This sub-fief doesn't have your new picture. Press Save to try again." });
    });
  }
  async function replace() {
    if (swap?.state !== "ready") {
      if (swap?.state !== "failed") parts.shotFault.textContent = swap ? "Your picture is still uploading. Wait until it's ready, then press Save." : "Choose a picture.";
      parts.choose.focus(); return;
    }
    let one = chosen; const picture = swap; // from here on: what is on the screen may be another sub-fief's by the time of the answer
    await during("Saving…", async (job) => {
      try {
        if (sentNew && sentNew !== picture.draft) { // the one before may have been saved: from here on a new name in the list must mean this one
          await readNewest();
          const now = mine.fiefs.find((f) => f.id === one.id);
          if (!now) { lost(one); return; }
          if (chosen === one) chosen = now;
          one = now;
          doubt = false;
        }
        sentNew = picture.draft;
        const { fief, published } = await register.replace({ id: one.id, draft: picture.draft });
        finish(fief, published, "replace", picture);
      } catch (error) {
        const said = {
          unclear: `It isn't clear whether the new picture of ${one.name} was saved.`, not: `The new picture of ${one.name} wasn't saved.`, on: "replace",
          done() { const now = mine.fiefs.find((f) => f.id === one.id); return now && hasNewPicture(now, one) ? newPicture(now) : ""; }
        };
        if (!(await refusedFor(one, error, said, job))) return;
        if (stepOf(error.code ?? "") === "details") { dropSwap(); paintShot(); parts.shotFault.textContent = textOf(error); } else failed(error);
      }
    });
  }
  async function remove() {
    const one = chosen;
    await during("Removing…", async (job) => {
      let published;
      try { ({ published } = await register.relinquish(one.id)); } catch (error) {
        const said = {
          unclear: `It isn't clear whether ${one.name} was removed.`, not: `${one.name} wasn't removed.`, on: "remove",
          done() { if (mine.fiefs.some((f) => f.id === one.id)) return ""; map.hideFief(one.id); return removedWords(one.name); }
        };
        if (await refusedFor(one, error, said, job)) failed(error);
        return;
      }
      removed(one, published);
    });
  }
  const failed = (error) => fail({ ...troubleOf(error), check: doubt });
  const newPicture = ({ name, waiting }) => `${name} has a new picture now.${waiting ? " It's waiting for approval." : ""}`;
  function savedWords({ name, waiting, refused }, fresh) {
    if (fresh === "claim") return `${name} was saved.${waiting ? " Its picture is waiting for approval." : refused ? " Its picture wasn't approved." : ""}`;
    return refused ? `The new picture of ${name} wasn't approved.` : `The new picture of ${name} was saved.${waiting ? " It's waiting for approval." : ""}`;
  }
  // What the service said of one sub-fief. Returns whether the screen it was asked from is still up and has to say it; otherwise it has been said, or the list says it
  // once it has been read. `said`: the words for it: `unclear` when no answer came, `not` when it was not done, done() as in `missed`; and `on`, what was asked.
  async function refusedFor(one, error, said, job) {
    if (error.code === "other-member") { await otherMember(error); return false; }
    if (error.code === "fief") { await gone(one, job); return false; }
    doubt ||= unclear(error); // the one before may have done it, and a refusal says nothing of that
    if (doubt) unsure = UNCLEAR[said.on];
    if (cut((doubt ? UNCLEAR : NOT_DONE)[said.on], error)) return false;
    if (job.here()) return true;
    away(doubt ? `${said.unclear} Open My sub-fiefs to check.` : said.not);
    if (unclear(error)) missed = { text: `${said.unclear} Check your list.`, done: said.done };
    else if (open) missed = { text: `${said.not} ${textOf(error)}`, done: said.done }; // the new list has the last word
    return false;
  }
  // The page reads the list about once a minute; when the service could not write it yet, or its answer was lost, it may take longer.
  const removedWords = (name, published = false) => `${name} was removed. Other members may still see it for ${published ? "about a minute" : "a few minutes"}.`;
  function removed({ id, name }, published) {
    reads++; unsure = "";
    map.hideFief(id);
    if (cut(DONE.remove)) return;
    mine.fiefs = mine.fiefs.filter((f) => f.id !== id);
    away(`${name} was removed.`);
    toList(removedWords(name, published));
  }
  // The service does not have this sub-fief any more. The list is read again before anything is said.
  async function gone(one, job) {
    const text = `${one.name} doesn't exist any more. Check your list.`;
    unsure = "";
    try { await readNewest(); } catch (next) { if (next.code === "other-member") await otherMember(next); else if (cut("Your sub-fief was already removed.", next)) return; else if (job.here()) fail(troubleOf(next)); else away(text); return; }
    if (!mine.fiefs.some((f) => f.id === one.id)) { lost(one); return; }
    if (job.here()) setTrouble({ text }); else if (open) missed = { text }; else away(text);
  }
  function lost({ id, name }) { map.hideFief(id); away(`${name} was already removed.`); toList(`${name} was already removed.`); }
  function toList(words = "") { chosen = null; doubt = false; dropSwap(); trouble = null; note = words; go("list"); if (open) void begin(); }

  // ---- pictures to check, for who may approve them (#509) ----
  // `judged.pictures`: the one on the screen and the one after it, each { name, blob, error, stop }. The next one is fetched while this one is looked at.
  function dropJudged() { for (const one of judged?.pictures ?? []) one.stop.abort(); judged = null; }
  function openJudge() { trouble = null; judged = { at: "reading", one: null, last: "", pictures: [], skipped: new Set() }; go("judge"); void nextPicture(); }
  // Asks for what waits, when the part is opened and after each decision, and shows the oldest that was not skipped. `before`: one that may not wait any more, which is
  // said then; `still`, what to say when it does: the service keeps a picture waiting whose file is lost, and it can only be deleted.
  async function nextPicture(before = null, still = "") {
    const here = stay();
    let got;
    try { got = await register.waiting(); } catch (error) {
      if (!here() || GONE.includes(error.code) || error.code === "other-member") return; // heard() has said it, or the job does
      if (error.code === "approver") { noApprover(); return; }
      judged.at = "failed"; trouble = { text: textOf(error), code: error.code };
      go("judge");
      return;
    }
    if (!here()) return;
    unsure = ""; trouble = null;
    mine.toCheck = got.total; paintMarks();
    const waits = (p) => p.picture === before?.picture;
    note = !before ? "" : got.pictures.some(waits) ? still : goneWords(before); // it was among the oldest, so the list has it if it waits
    let left = got.pictures.filter((p) => !judged.skipped.has(p.picture));
    if (!left.length) { judged.skipped.clear(); left = got.pictures; } // only skipped ones are left: they come once more
    const [one = null, after] = left;
    const wanted = [one, after].filter(Boolean).map((p) => p.picture);
    for (const old of judged.pictures) if (!wanted.includes(old.name) || old.name === before?.picture) old.stop.abort();
    Object.assign(judged, { at: one ? "one" : "none", one, next: after?.picture, pictures: judged.pictures.filter((p) => wanted.includes(p.name) && p.name !== before?.picture && !p.error) });
    go("judge");
    if (one) void fetchPicture(one.picture);
  }
  const goneWords = ({ name }) => `The picture of ${name} isn't waiting for approval any more.`;
  function noApprover() { dropJudged(); delete mine.toCheck; paintMarks(); toList("You can't approve pictures any more."); }
  async function fetchPicture(name) {
    const of = judged;
    if (of.pictures.some((p) => p.name === name)) { if (name === of.one.picture && of.next) void fetchPicture(of.next); return; }
    const one = { name, blob: null, error: null, stop: new AbortController() };
    of.pictures.push(one);
    try { one.blob = await register.image(name, { signal: one.stop.signal }); } catch (error) { one.error = error; }
    if (judged !== of || one.stop.signal.aborted) return;
    if (name !== of.one?.picture) { if (one.error) of.pictures = of.pictures.filter((p) => p !== one); return; } // the next one is asked for again when it is its turn
    paintJudged();
    if (one.blob && of.next) void fetchPicture(of.next);
  }
  // Puts the picture into its frame. Only when it is seen there, whole, can it be approved.
  function paintJudged() {
    if (!open || screen !== "judge" || judged?.at !== "one" || !parts.frame?.isConnected || parts.frame.dataset.of !== judged.one.picture) return;
    if (!parts.seen) parts.main.setAttribute("aria-disabled", "true");
    const { one, pictures } = judged;
    const { blob, error } = pictures.find((p) => p.name === one.picture) ?? {};
    const broken = (words) => {
      parts.frame.classList.remove("has");
      parts.frame.replaceChildren(h("p", { role: "alert" }, words), h("div", { class: "fiefs-row" }, button("Try again", () => { if (!busy) void nextPicture(one); }),
        mine.toCheck > 1 && button("Skip for now", () => { if (!busy) { judged.skipped.add(one.picture); void nextPicture(); } })));
      layout();
    };
    if (error) { broken(error.code === "picture" ? "This picture can't be loaded." : textOf(error)); return; } // it waits all the same, so it is not gone
    if (!blob) return;
    const src = URL.createObjectURL(blob);
    const img = h("img", { alt: `Picture of ${one.name}`, decoding: "async", draggable: "false", "data-member": "" });
    img.addEventListener("error", () => { URL.revokeObjectURL(src); if (img.isConnected && judged) { judged.pictures = judged.pictures.filter((p) => p.name !== one.picture); broken("This picture can't be loaded."); } });
    img.addEventListener("load", () => {
      URL.revokeObjectURL(src);
      const { main } = parts;
      setTimeout(() => { if (img.isConnected && parts.main === main && judged?.at === "one") { parts.seen = one.picture; if (!busy) main.removeAttribute("aria-disabled"); } }, HOLD_MS);
    });
    img.src = src;
    parts.frame.classList.add("has");
    parts.frame.replaceChildren(img);
  }
  // Not to approve deletes the picture for good, so that alone asks once more, on the same button: "Approve" keeps its place and its meaning, whatever the finger does.
  function refuse() {
    if (!parts.asked) {
      parts.asked = Date.now();
      parts.other.textContent = "Delete picture"; parts.other.classList.add("danger");
      setTrouble({ text: "This deletes the picture for good. To confirm, press Delete picture." });
    } else if (Date.now() - parts.asked >= HOLD_MS) { calmDown(); void decide(false); }
  }
  function calmDown() {
    parts.asked = 0;
    parts.other.textContent = "Don't approve"; parts.other.classList.remove("danger");
    setTrouble(null);
  }
  async function decide(approve) {
    const { one } = judged;
    if (approve && parts.seen !== one.picture) return;
    await during(approve ? "Approving…" : "Deleting…", async (job) => {
      let toCheck;
      try { ({ toCheck } = await register.decide({ picture: one.picture, approve })); } catch (error) { await undecided(one, approve, error, job); return; }
      unsure = "";
      if (cut(DONE.decide)) return;
      mine.toCheck = toCheck; paintMarks();
      away(`The picture of ${one.name} was ${approve ? "approved" : "deleted"}.`);
      if (!job.here()) return;
      judged.last = approve ? "approved" : "not approved";
      await nextPicture();
    }, approve ? parts.main : parts.other);
  }
  async function undecided(one, approve, error, job) {
    if (error.code === "other-member") { await otherMember(error); return; }
    if (error.code === "approver") { if (job.here()) noApprover(); else { delete mine.toCheck; paintMarks(); away(textOf(error)); } return; }
    if (error.code === "picture") { if (job.here()) { judged.last = ""; await nextPicture(one, `This picture couldn't be ${approve ? "approved" : "deleted"}.`); } else away(`Your decision about the picture of ${one.name} wasn't saved.`); return; }
    const lost = unclear(error);
    if (lost) unsure = UNCLEAR.decide;
    const words = (lost ? UNCLEAR : NOT_DONE).decide;
    if (cut(words, error)) return;
    if (!job.here()) { away(words); missed = { text: lost ? `${words} Pictures to check shows what is still waiting.` : `${words} ${textOf(error)}` }; return; }
    if (!lost) { if (parts.seen) parts.main.removeAttribute("aria-disabled"); setTrouble({ text: textOf(error) }); return; }
    judged.at = "unclear"; trouble = { text: textOf(error) }; // no second decision before the page knows what came of this one
    go("judge");
  }
  // The entry in the list, and the screen behind it.
  const judgeEntry = () => mine.toCheck !== undefined && button([h("span", {}, "Pictures to check", h("span", { class: "sub-note" }, mine.toCheck ? "" : "Nothing to check right now")), mine.toCheck ? h("span", { class: "fiefs-mark" }, String(mine.toCheck)) : null].filter(Boolean), openJudge, { class: "btn fiefs-checks", id: "fiefs-checks" });
  function judgeScreen() {
    const { at: now, one, last } = judged;
    const back = () => { if (parts.asked) { calmDown(); parts.other.focus(); } else { dropJudged(); toList(); } };
    parts.asked = 0; parts.seen = null;
    const count = now === "one" || now === "unclear" ? countWords(mine.toCheck) : "";
    const tally = (count || last) && h("p", { class: "fiefs-tally", id: "fiefs-tally" }, h("span", {}, count), last && h("span", {}, `Last one: ${last}`));
    if (now === "reading") return { heading: "Pictures to check", kids: [h("div", { class: "fiefs-wait", "aria-hidden": "true" }, h("i"), h("i"), h("i"))], back };
    if (now === "failed") return { first: tally, heading: "Pictures to check", kids: [], back, main: ["Try again", () => openJudge()] };
    if (now === "none") return { first: tally, heading: "No pictures to check", kids: [h("p", {}, "No picture is waiting for approval right now.")], main: ["Done", () => { dropJudged(); toList(); }] };
    parts.frame = h("div", { class: "fiefs-frame fiefs-judge", "data-of": one.picture }, h("p", { class: "fiefs-hint" }, "Loading the picture…"));
    queueMicrotask(paintJudged);
    return { first: tally, heading: ["Picture of ", named(one.name)], about: "fiefs-facts fiefs-tally", back, kids: [
      h("p", { class: "fiefs-facts", id: "fiefs-facts" }, h("b", {}, fiefOwner(one) || "Unnamed member"), " ", h("span", { class: "muted" }, `${map.label(one.map)} · ${waitWords(Date.now() - one.since)}`)),
      now === "one" && parts.frame],
      ...(now === "unclear" ? { main: ["Check", () => during("Checking…", () => nextPicture(one, "This picture is still waiting for approval."))] } : { other: ["Don't approve", refuse], main: ["Approve", () => decide(true)] }) };
  }

  // ---- the screens ----
  // The picture the owner sees here: the one that waits, or the approved one. One that waits is kept under a name of its own, where the map does not find it.
  const faceOf = ({ id, picture, waiting }) => (waiting ? { uid: `waiting:${id}`, picture: waiting } : picture ? { uid: `m:${id}`, picture } : { uid: id ? `m:${id}` : "" });
  const stateLine = (fief) => { const words = pictureState(fief); return words && h("p", { class: `fiefs-state${fief.waiting ? "" : " refused"}` }, h("b", {}, `${words[0]}.`), " ", words[1]); };
  const cardOf = (fief, src) => fiefCard({ ...faceOf(fief), title: fief.name, member: fief.member, character: fief.character, ...(src ? { src } : {}) }, icon(28));
  const placeWords = (fief) => `${map.label(fief.map)}${fief.sietch ? `, ${fief.sietch}` : ""}`;
  const placedAt = ({ map: key, sietch }) => `${at(key)}${sietch ? `, ${sietch}` : ""}`;
  const canAddHere = () => openMaps().includes(map.key());
  function addPart() {
    if (!mine.characters.length) return { kids: [h("p", {}, `You haven't registered a character yet. ${registerHint || "Register one on the website this map belongs to, then open the map again."}`)] };
    if (!usable().length) return { kids: [h("p", {}, "None of your characters were found on the game server. Try again later.")] };
    if (mine.fiefs.length >= mine.limits.fiefs) return { kids: [h("p", {}, `You've reached your limit of ${mine.limits.fiefs} sub-fiefs. Remove one before you add another.`)] };
    if (!mine.maps.length) return { kids: [h("p", {}, "Sub-fiefs can't be added right now. Try again later.")] };
    if (!canAddHere()) { const [{ map: key }] = mine.maps; return { kids: [h("p", {}, `Sub-fiefs can only be added ${at(key)} right now.`)], main: [`Go to ${label(key)}`, async () => { if (!(await move(key, null))) return; if (entry) await toStep(entry.step); else go("list"); }] }; }
    return entry
      ? { kids: [h("p", {}, "You have a sub-fief that isn't saved yet. ", link("Start over", () => { dropEntry(); add(); }))], main: ["Continue", () => toStep(resumeStep(entry, shot?.state === "ready"))] }
      : { main: ["Add a sub-fief", add] };
  }
  async function toPlace(fief) {
    const there = await move(fief.map, fief.sietch ?? null);
    if (!there) return;
    if (there.missing) { setTrouble({ text: `${fief.sietch} isn't running right now. The map will show this sub-fief when it's back.` }); return; }
    map.reveal();
    map.flyTo(fief);
    if (map.narrow()) close(); else void begin();
  }
  function rowOf(fief) {
    const act = (text, more, run) => button(text, run, { "aria-label": `${text}${more}` });
    return h("li", {},
      h("div", { class: "fiefs-item" }, h("span", { class: "fiefs-thumb" }, icon(28), fiefPicture({ ...faceOf(fief), title: fief.name }, "")),
        h("div", {}, h("b", {}, fief.name), h("span", { class: "muted" }, [fief.character, placeWords(fief)].filter(Boolean).join(" · ")))),
      stateLine(fief),
      h("div", { class: "fiefs-row" },
        act("Show", ` ${fief.name} on the map`, () => { trouble = null; void toPlace(fief); }),
        act(swapWords(fief), ` ${fief.picture || fief.waiting ? "of" : "to"} ${fief.name}`, () => { chosen = fief; doubt = false; sentNew = null; dropSwap(); trouble = null; go("replace"); }),
        act("Remove", ` ${fief.name}`, () => { chosen = fief; doubt = false; trouble = null; go("remove"); })));
  }
  const SCREENS = {
    loading: () => ({ heading: busy || LOADING, kids: [h("div", { class: "fiefs-wait", "aria-hidden": "true" }, h("i"), h("i"), h("i"))] }),
    fault() {
      const { code } = trouble;
      const heading = SIGNED_OUT.includes(code) ? "You're signed out" : code === "blocked" ? "You can't add sub-fiefs" : "Your sub-fiefs can't be shown";
      return { heading, main: SIGNED_OUT.includes(code) || code === "blocked" ? ["Close", () => close()] : ["Try again", again] };
    },
    list() {
      const more = addPart();
      parts.addable = canAddHere();
      const first = judgeEntry();
      if (!mine.fiefs.length) return { first, heading: "You have no sub-fiefs yet", kids: [h("p", { class: "muted" }, "Put your base on the map with a name and a picture, so other members can find it."), ...(more.kids ?? [])], main: more.main };
      return { first, heading: `${mine.fiefs.length} of ${mine.limits.fiefs} sub-fiefs`, kids: [h("ul", { class: "fiefs-list" }, mine.fiefs.map(rowOf)), ...(more.kids ?? [])], main: more.main };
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
      const judge = () => { if (!entry) return; const fault = entry.name.trim() === "" ? "" : register.name(entry.name).fault ?? ""; parts.nameFault.textContent = fault; parts.name.setAttribute("aria-invalid", String(fault !== "")); };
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
        h("p", {}, `Every signed-in member will see this: your base, your ${mine.list === 2 ? "character and " : ""}Discord name${mine.approval ? ", and the place. They will see your picture when it's approved." : ", the place and the picture."}`),
        cardOf(fief, shot?.url), h("p", { class: "muted" }, `It will be ${placedAt(fief)}, at the pin.`),
        parts.calm = asking && !entry.sent ? h("p", { class: "fiefs-hint" }, "Nothing is published until you confirm.") : null] };
    },
    saved() {
      const { fief, published, fresh } = saved;
      const claim = fresh === "claim";
      const state = stateLine(fief);
      const it = state ? "your sub-fief" : "it";
      return { heading: !claim ? (fief.refused ? "Your new picture wasn't approved" : "Your new picture is saved") : published ? "Your sub-fief is on the map" : "Your sub-fief is saved", main: ["Done", () => toList()], kids: [
        cardOf(mine.list === 2 ? fief : { ...fief, character: "" }),
        state, (claim || !state) && h("p", {}, published ? `Other members will see ${it} in about a minute.` : `It may take a few minutes before other members see ${it}.`)] };
    },
    replace() {
      const field = shotField();
      queueMicrotask(paintShot);
      const waits = mine.approval && [
        chosen.waiting && "The new picture replaces the one that is waiting for approval.",
        chosen.picture ? "The picture on the map stays until the new one is approved. To take it off now, remove the sub-fief." : "Your new picture goes on the map when it's approved."
      ].filter(Boolean).join(" ");
      return { heading: [chosen.picture || chosen.waiting ? "Replace the picture of " : "Add a picture to ", named(chosen.name)], kids: [h("p", { class: "muted" }, "The pin and the name stay the same."), waits && h("p", {}, waits), field], back: () => toList(), main: ["Save", replace] };
    },
    judge: judgeScreen,
    remove: () => ({ heading: ["Remove ", named(chosen.name), "?"], kids: [h("p", {}, `This removes the sub-fief and its ${chosen.picture && chosen.waiting ? "pictures" : "picture"}. It can't be undone.`)], back: () => toList(), main: ["Remove", remove, "danger"] })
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
    note = "";
    visits++;
    if (height) box.style.height = `${height}px`; // the answer mostly comes at once: nothing jumps until then
    go("loading"); // nothing of the member is shown before the service has said who is signed in, and what the list is now
    if (!busy) void begin();
  }
  function close({ quiet = false } = {}) {
    if (!open) return;
    open = false;
    height = box.getBoundingClientRect().height;
    picker.stop(); dropJudged();
    box.hidden = true;
    canvas.ownerDocument.body.classList.remove("sheet-fiefs");
    if (!busy) { trouble = null; note = ""; chosen = null; dropSwap(); if (ASIDE.includes(screen)) screen = "list"; }
    paintOpener();
    layout();
    if (!quiet) (tab.offsetParent ? tab : opener.hidden ? canvas : opener).focus({ preventScroll: true });
  }
  // The map changed under the panel. `opening`: while the map of the pin step was still on its way. `words`: what the screen was saying, if it is still to be said.
  function mapChanged(opening = false, words = null) {
    paintOpener();
    if (!open || moving) return;
    const known = opening || (screen !== "loading" && screen !== "fault"); // or nobody knows yet whose entries they are
    if (!FIEF_MAPS.includes(map.key())) {
      const under = Boolean(entry) && known && !busy;
      close({ quiet: true });
      if (under) toast(`What you entered is kept. Open ${openMaps().map(label).join(" or ")} to continue.`);
      return;
    }
    if (!known) return;
    if (busy) { turned = true; return; } // the pin is being saved as it is
    const placing = opening || screen === "pin" || screen === "check";
    if (entry?.pin && entry.pin.map !== map.key()) {
      entry.pin = null; keep();
      if (!placing) toast("You changed the map, so your pin was removed. Set it again in step 3.");
      else if (whereOf(map.key())) note = `You changed the map, so set your pin again ${at(map.key())}.`;
    }
    if (placing) { picker.stop(); void toStep("pin"); if (words) setTrouble(words); }
    else if (screen === "list" && parts.addable !== canAddHere()) paint();
  }

  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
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
    mapChanged: () => mapChanged(), listed, pinChanged, close, paintPin,
    isOpen: () => open,
    box: () => (open ? box : null),
    placing: () => open && (screen === "pin" || screen === "check" || screen === "saved"),
    opener: () => opener,
    // what main.js passes on while the pin is being set
    tap: (x, y) => pinned(picker.tap(x, y)),
    key(e) {
      if (e.key === "Tab" && !e.shiftKey) { (parts.main ?? closeButton).focus(); return true; }
      if (e.key === "Escape") { if (busy) close(); else void toStep("details"); return true; } // Back
      return pinned(picker.key(e)) !== null;
    },
    // at the start, with a token that does not live long: what it says is there when the panel is opened
    warm: () => read().catch(() => {}),
    heard,
    forget: dropEntry // the page was opened signed out
  };
}
