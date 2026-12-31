// The embedding contract (#136): reads docs/embedding.md and checks that every item it lists still exists. Pure functions, no I/O: the test passes in the files.
export const SECTIONS = ["variables", "parts", "routes", "settings", "messages", "internal"];

// The heading of each part, and the bullets under it: "- `item` - what it is". Anything else on the page is prose.
const HEADINGS = { variables: "CSS custom properties", parts: "Parts of the page", routes: "Routes", settings: "Settings", messages: "Messages", internal: "Not part of the contract" };

export function contractItems(doc) {
  const out = Object.fromEntries(SECTIONS.map((s) => [s, []]));
  let part = null;
  for (const line of String(doc).split(/\r?\n/)) {
    const h = /^## (.*?)\s*$/.exec(line);
    if (h) { part = SECTIONS.find((s) => HEADINGS[s] === h[1]) || null; continue; }
    const m = /^- `([^`]+)`/.exec(line);
    if (part && m) out[part].push(m[1]);
  }
  return out;
}

// Where a listed class lives (#150), from the mark after its name in "Parts of the page": "- `.lk-dark` (script) - ...". (markup): written in index.html; (script): set by the
// page's own script (the skin and mode classes on body, for one); (markup, script): both. Only classes are marked, an id is always in the markup. Returns { ".class": ["markup"|"script", ...] }.
const KINDS = { "markup": ["markup"], "script": ["script"], "markup, script": ["markup", "script"] };
export function contractKinds(doc) {
  const out = {};
  let part = null;
  for (const line of String(doc).split(/\r?\n/)) {
    const h = /^## (.*?)\s*$/.exec(line);
    if (h) { part = SECTIONS.find((s) => HEADINGS[s] === h[1]) || null; continue; }
    const m = /^- `(\.[^`]+)` \((markup|script|markup, script)\)(?: |$)/.exec(line);
    if (part === "parts" && m) out[m[1]] = KINDS[m[2]];
  }
  return out;
}

// The checks read the code, not its comments: block comments are cut out of the style sheet, and a line of the server file that starts with // is left out.
function withoutBlockComments(text, start = "/*", end = "*/") {
  let out = "";
  let at = 0;
  for (;;) {
    const open = text.indexOf(start, at);
    if (open === -1) return out + text.slice(at);
    out += text.slice(at, open);
    const close = text.indexOf(end, open + start.length);
    if (close === -1) return out;
    at = close + end.length;
  }
}
const withoutLineComments = (js) => js.split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");

// An attribute is in the markup where its name is not the tail of a longer one (data-id is not id), with either kind of quote.
function hasAttribute(html, name, word) {
  for (const quote of ['"', "'"]) {
    const needle = `${name}=${quote}${word}${quote}`;
    for (let at = html.indexOf(needle); at !== -1; at = html.indexOf(needle, at + 1)) {
      if (!isNameChar(html[at - 1])) return true;
    }
  }
  return false;
}

const isNameChar = (c) => c !== undefined && /[\w-]/.test(c);
const isSpace = (c) => c === " " || c === "\t" || c === "\n" || c === "\r";

// Plain string searches, no pattern is built from a name. A custom property is defined where the whole name (nothing name-like before it) is followed by optional spaces and a colon.
function definesVariable(css, name) {
  for (let at = css.indexOf(name); at !== -1; at = css.indexOf(name, at + 1)) {
    if (isNameChar(css[at - 1])) continue;
    let i = at + name.length;
    while (isSpace(css[i])) i++;
    if (css[i] === ":") return true;
  }
  return false;
}

// A class is used where ".word" is not followed by more of a name (so .foo is not .foo-bar).
function usesClass(css, word) {
  const needle = `.${word}`;
  for (let at = css.indexOf(needle); at !== -1; at = css.indexOf(needle, at + 1)) {
    if (!isNameChar(css[at + needle.length])) return true;
  }
  return false;
}

// A class is in the markup where a class attribute holds it as a whole word (class="a foo b"); data-class or an id of that name is not one.
function markupHasClass(html, word) {
  for (const quote of ['"', "'"]) {
    const open = `class=${quote}`;
    for (let at = html.indexOf(open); at !== -1; at = html.indexOf(open, at + 1)) {
      if (isNameChar(html[at - 1])) continue;
      const end = html.indexOf(quote, at + open.length);
      if (end !== -1 && html.slice(at + open.length, end).split(/\s+/).includes(word)) return true;
    }
  }
  return false;
}

// A class is set by a script where a string literal of the code holds it as a whole word ("foo", 'btn foo', `foo`). The scanner knows the three quote marks only; a line of
// code ends a ' or " string (a stray quote in a pattern cannot carry over), a template string may run over lines. A name outside a string, a comment or a longer name is not a use.
function scriptSetsClass(js, word) {
  let quote = null;
  let text = "";
  const held = () => text.split(/\s+/).includes(word);
  for (let i = 0; i < js.length; i++) {
    const c = js[i];
    if (quote === null) {
      if (c === '"' || c === "'" || c === "`") { quote = c; text = ""; }
    } else if (c === "\\") {
      text += js[i + 1] === undefined ? "" : js[i + 1]; i++;
    } else if (c === quote) {
      if (held()) return true;
      quote = null;
    } else if (c === "\n" && quote !== "`") {
      quote = null;
    } else {
      text += c;
    }
  }
  return false;
}

// A setting is in the example file on a line that starts with the name and "=", set or commented out (a "#" and spaces may come first).
function listsSetting(env, name) {
  return env.split("\n").some((line) => {
    let rest = line.trimStart();
    if (rest.startsWith("#")) rest = rest.slice(1).trimStart();
    return rest.startsWith(`${name}=`);
  });
}

// A setting is read where its whole name is in the configuration code (comments left out).
function readByCode(config, name) {
  const code = withoutLineComments(withoutBlockComments(config || ""));
  for (let at = code.indexOf(name); at !== -1; at = code.indexOf(name, at + 1)) {
    if (!isNameChar(code[at - 1]) && !isNameChar(code[at + name.length])) return true;
  }
  return false;
}

function registered(server, router, verb, path) {
  for (const q of ['"', "'"]) {
    const needle = `${router}.${verb.toLowerCase()}(${q}${path}${q}`;
    for (let at = server.indexOf(needle); at !== -1; at = server.indexOf(needle, at + 1)) {
      if (!isNameChar(server[at - 1])) return true;
    }
  }
  return false;
}

// What the previous page listed and this one no longer does, in listing order. `prev` and `now` are contractItems() results; null (no earlier page) leaves nothing to compare.
// The part "Not part of the contract" is not a list of promises, so it never counts.
export function removedItems(prev, now) {
  if (!prev) return [];
  const kept = new Set(SECTIONS.filter((s) => s !== "internal").flatMap((s) => (now && now[s]) || []));
  return SECTIONS.filter((s) => s !== "internal").flatMap((s) => prev[s]).filter((item) => !kept.has(item));
}

// The problems of a list against the files ({css, html, server, env, mapDoc}): one sentence per listed item that is gone. Empty when the list is true.
export function contractMissing(items, rawFiles, kinds = {}) {
  const files = { ...rawFiles, css: withoutBlockComments(rawFiles.css), html: withoutBlockComments(rawFiles.html, "<!--", "-->"), server: withoutLineComments(withoutBlockComments(rawFiles.server)), config: rawFiles.config , scripts: withoutLineComments(withoutBlockComments(rawFiles.scripts || "")) };
  const problems = [];
  for (const name of items.variables) {
    if (!definesVariable(files.css, name)) problems.push(`variable ${name} is not defined in map.css`);
  }
  for (const part of items.parts) {
    const word = part.slice(1);
    if (part.startsWith("#")) {
      if (!hasAttribute(files.html, "id", word)) problems.push(`part ${part} is not in index.html`);
    } else {
      if (!usesClass(files.css, word)) problems.push(`part ${part} is not in map.css`);
      // a class with a mark is also read in the file where it lives; one with no mark is read in the style sheet only
      const where = kinds[part] || [];
      if (where.includes("markup") && !markupHasClass(files.html, word)) problems.push(`part ${part} is not in index.html`);
      if (where.includes("script") && !scriptSetsClass(files.scripts, word)) problems.push(`part ${part} is not set by the page's script`);
    }
  }
  for (const route of items.routes) {
    const [verb, path] = route.split(" ");
    if (path.startsWith("/api/map/")) {
      const rest = path.slice("/api/map".length);
      if (!registered(files.server, "api", verb, rest)) problems.push(`route ${route} is not registered`);
    } else if (!registered(files.server, "app", verb, path)) {
      problems.push(`route ${route} is not registered`);
    }
  }
  for (const name of items.settings) {
    if (!readByCode(files.config, name)) problems.push(`setting ${name} is not read by the code`);
    if (!listsSetting(files.env, name)) problems.push(`setting ${name} is not in .env.example`);
    if (!files.mapDoc.includes(`\`${name}\``)) problems.push(`setting ${name} is not in docs/map.md`);
  }
  // a message is in the page's script where its type is written or compared (the names are plain words, so the word alone would not do)
  for (const name of items.messages || []) {
    if (!files.scripts.includes(`type: "${name}"`) && !files.scripts.includes(`type !== "${name}"`)) problems.push(`message ${name} is not in the page's script`);
  }
  return problems;
}
