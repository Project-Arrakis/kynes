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

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The problems of a list against the files ({css, html, server, env, mapDoc}): one sentence per listed item that is gone. Empty when the list is true.
export function contractMissing(items, files) {
  const problems = [];
  for (const name of items.variables) {
    if (!new RegExp(`${escapeRe(name)}\\s*:`).test(files.css)) problems.push(`variable ${name} is not defined in map.css`);
  }
  for (const part of items.parts) {
    const word = part.slice(1);
    if (part.startsWith("#")) {
      if (!files.html.includes(`id="${word}"`)) problems.push(`part ${part} is not in index.html`);
    } else if (!new RegExp(`\\.${escapeRe(word)}(?![\\w-])`).test(files.css)) {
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
    if (!new RegExp(`^#?\\s*${escapeRe(name)}=`, "m").test(files.env)) problems.push(`setting ${name} is not in .env.example`);
    if (!files.mapDoc.includes(`\`${name}\``)) problems.push(`setting ${name} is not in docs/map.md`);
  }
  return problems;
}
