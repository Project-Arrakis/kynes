// The embedding contract (#136): reads docs/embedding.md and checks that every item it lists still exists. Pure functions, no I/O: the test passes in the files.
export const SECTIONS = ["variables", "parts", "routes", "settings", "internal"];

// The heading of each part, and the bullets under it: "- `item` - what it is". Anything else on the page is prose.
const HEADINGS = { variables: "CSS custom properties", parts: "Parts of the page", routes: "Routes", settings: "Settings", internal: "Not part of the contract" };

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

// A setting is in the example file on a line that starts with the name and "=", set or commented out (a "#" and spaces may come first).
function listsSetting(env, name) {
  return env.split("\n").some((line) => {
    let rest = line.trimStart();
    if (rest.startsWith("#")) rest = rest.slice(1).trimStart();
    return rest.startsWith(`${name}=`);
  });
}

// The problems of a list against the files ({css, html, server, env, mapDoc}): one sentence per listed item that is gone. Empty when the list is true.
export function contractMissing(items, files) {
  const problems = [];
  for (const name of items.variables) {
    if (!definesVariable(files.css, name)) problems.push(`variable ${name} is not defined in map.css`);
  }
  for (const part of items.parts) {
    const word = part.slice(1);
    if (part.startsWith("#")) {
      if (!files.html.includes(`id="${word}"`)) problems.push(`part ${part} is not in index.html`);
    } else if (!usesClass(files.css, word)) {
      problems.push(`part ${part} is not in map.css`);
    }
  }
  for (const route of items.routes) {
    const [verb, path] = route.split(" ");
    if (path.startsWith("/api/map/")) {
      const rest = path.slice("/api/map".length);
      if (!files.server.includes(`api.${verb.toLowerCase()}("${rest}"`)) problems.push(`route ${route} is not registered`);
    } else if (!files.server.includes(`app.${verb.toLowerCase()}("${path}"`)) {
      problems.push(`route ${route} is not registered`);
    }
  }
  for (const name of items.settings) {
    if (!listsSetting(files.env, name)) problems.push(`setting ${name} is not in .env.example`);
    if (!files.mapDoc.includes(`\`${name}\``)) problems.push(`setting ${name} is not in docs/map.md`);
  }
  return problems;
}
