// fiefToken.js -- the sign-in token of a sub-fief register (#479): it is taken out of the page's address, and handed on once. Every page runs this, also one without
// a register: an address with a token in it must not be kept, copied or shared. No DOM.

const TOKEN_KEY = "fief-token"; // in the address: #map=HaggaBasin&fief-token=...
const MAX_TOKEN = 4096;
const LOCAL = new Set(["localhost", "127.0.0.1"]);

// The token in the page's address, or null. Whatever stands there is taken out of the address, and out of this entry of the browser's history, at once; the rest of
// the link stays as it is. Call this before anything else reads or writes the link.
//
// It is used only in a frame (the site around the map put it there, and the server says which sites may frame the map) or on a local address. Otherwise a link
// could sign its reader in as its sender, and what the reader then adds would be the sender's. Of two tokens in one address, one is somebody else's: none is used.
export function takeToken(win) {
  const { location, history } = win;
  const isToken = (part) => new URLSearchParams(part).has(TOKEN_KEY);
  const parts = location.hash.replace(/^#/, "").split("&");
  const found = parts.filter(isToken);
  if (!found.length) return null;
  const rest = parts.filter((part) => !isToken(part)).join("&");
  history.replaceState(history.state, "", `${location.href.split("#")[0]}${rest ? `#${rest}` : ""}`);
  if (found.length > 1 || (win.parent === win && !LOCAL.has(location.hostname))) return null;
  const token = new URLSearchParams(found[0]).get(TOKEN_KEY);
  return token && token.length <= MAX_TOKEN ? token : null;
}

// How the page gets a token: this one, once, then none. Another way to sign in later replaces this function and nothing else.
export function signInWith(token) {
  let left = token;
  return async () => { const one = left; left = null; return one; };
}
