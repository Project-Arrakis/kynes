// notes.js -- the release notes panel (#465), opened from the version chip and from the version line in Help. The notes are the map's own (/api/map/notes) or those a
// page that embeds the map names on its chip (data-notes, data-notes-full); either way they are written as text, never as markup. A dot on the chip says that the
// notes of the running version have not been opened in this browser; only the version is remembered.
import { versionChip } from "./versionChip.js";

export const NOTES_KEY = "arrakisSurvey.notes";
const RELEASES = "https://github.com/Project-Arrakis/kynes/releases/tag/";
const MAX_CHARS = 20_000;
const TIMEOUT_MS = 10_000; // a request that never answers is given up on, so it can be asked again

// The address a page names in an attribute (`own`), or `fallback` when it names none. Taken: https, or the page's own origin. Anything else is null: a page that
// names an address never gets the map's own in its place.
export function safeAddress(own, fallback, page) {
  if (own === null || own === undefined) return fallback;
  if (!String(own).trim()) return null;
  let url;
  try { url = new URL(own, page); } catch { return null; }
  if (url.protocol === "https:") return url.href;
  return url.protocol === "http:" && url.origin === new URL(page).origin ? url.href : null;
}

// The text at `address`, or null when there is none there. A read that failed or took too long (the text included) throws, so it is asked again.
async function readNotes(address, ask, ms) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    const res = await ask(address, { cache: "no-cache", signal: stop.signal });
    const of = res.headers.get("x-kynes-version"); // only the map's own route says it (#468), with its "no notes" too
    if (res.status === 404) return { of, text: null };
    if (!res.ok) throw new Error(`notes ${res.status}`);
    if (/^\s*text\/html/i.test(res.headers.get("content-type") || "")) return null; // a site's "not found" page is not notes
    return { of, text: (await res.text()).slice(0, MAX_CHARS).trim() || null };
  } finally { clearTimeout(timer); }
}

// `el` finds an element of the page by id. A page of an earlier release (an embedder's copy) has no panel: it shows the version as text, as before.
export function setupNotes({ version, el, page, own, get, set, fetch: ask, beforeOpen, timeoutMs = TIMEOUT_MS }) {
  const words = versionChip(version);
  if (!words) return;
  const chip = el("ver"); const line = el("help-ver"); const panel = el("notes");
  const pressable = Boolean(panel) && chip?.tagName === "BUTTON";
  const helpButton = panel ? line?.querySelector("button") : null;
  const dot = el("ver-dot");
  if (chip) {
    (el("ver-text") || chip).textContent = words.text;
    chip.title = pressable ? `${words.title}: what is new` : words.title;
    chip.hidden = false;
  }
  if (line) {
    if (helpButton) helpButton.textContent = `${words.title}: what is new`;
    else line.textContent = words.title;
    line.hidden = false;
  }
  if (!panel) return;

  let seen = null;
  try { seen = get(NOTES_KEY); } catch { /* storage blocked: nothing is remembered */ }
  if (dot) dot.hidden = seen === version;

  const address = safeAddress(chip?.getAttribute("data-notes") ?? null, own, page);
  const fullAddress = safeAddress(chip?.getAttribute("data-notes-full") ?? null, `${RELEASES}v${version}`, page);
  const full = el("notes-full");
  if (full && fullAddress) {
    full.setAttribute("href", fullAddress);
    full.setAttribute("target", "_blank"); // beside the map: a frame that holds the map is not navigated (#143)
    full.setAttribute("rel", "noopener noreferrer");
    full.hidden = false;
  }

  const body = el("notes-text");
  let read = false; // read once; a read that failed is asked again at the next opening
  const open = async () => {
    beforeOpen();
    try { set(NOTES_KEY, version); } catch { /* storage blocked: the dot goes for this page only */ }
    if (dot) dot.hidden = true;
    el("notes-title").textContent = words.title;
    panel.showModal();
    if (read) return;
    read = true;
    body.textContent = "Reading the notes…";
    try {
      const found = address ? await readNotes(address, ask, timeoutMs) : null;
      const newer = versionChip(found?.of);
      const number = (chip) => chip.text.replace(/[-+].*$/, ""); // the notes are those of X.Y.Z, a candidate's too
      if (newer && number(newer) !== number(words)) {
        const up = number(newer).localeCompare(number(words), "en", { numeric: true }) > 0; // older: the service was rolled back
        body.textContent = up ? `The map has been updated since this page was opened. Reload the page to read what is new in ${newer.text}.` : `The map has changed to ${newer.text} since this page was opened. Reload the page to read its notes.`;
        read = false;
      } else body.textContent = found?.text ?? `There are no notes for ${words.title} here.`;
    } catch {
      body.textContent = "The notes could not be read. Close this and try again shortly.";
      read = false;
    }
  };
  if (pressable) chip.addEventListener("click", open);
  helpButton?.addEventListener("click", open);
}
