// A small browser model for the sign-in end-to-end test (#184): real TLS requests and a cookie jar that applies the
// cookie rules a browser applies (RFC 6265bis as the major browsers ship it), with no dependency.
//
// What the jar honours, and the test relies on:
// - Secure: a Secure cookie is stored only from an https response and sent only over https.
// - The __Secure- and __Host- prefixes: __Secure- needs Secure from https; __Host- also needs Path=/ and no Domain.
// - Domain: without it the cookie is host-only (sent to that exact host); with it, only to that domain and below.
// - Path: sent only where the request path matches the cookie path; the default is the request's directory.
// - Max-Age and Expires (Max-Age wins; zero or less deletes), against the browser's own clock.
// - HttpOnly: hidden from page script (scriptCookies), still sent on requests.
// - SameSite (Lax when not given): Strict only on same-site requests; Lax also on a cross-site top-level navigation
//   with a safe method (GET), never on a cross-site fetch or a cross-site form POST; None only with Secure.
// "Site" is schemeful: the scheme plus the last two labels of the host name (all hosts here are made-up .test names).
import https from "node:https";

export function siteOf(url) {
  if (!url) return null;
  const u = new URL(url);
  return `${u.protocol}//${u.hostname.split(".").slice(-2).join(".")}`;
}

function defaultPath(pathname) {
  if (!pathname.startsWith("/")) return "/";
  const i = pathname.lastIndexOf("/");
  return i <= 0 ? "/" : pathname.slice(0, i);
}

function pathMatches(requestPath, cookiePath) {
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  return cookiePath.endsWith("/") || requestPath[cookiePath.length] === "/";
}

function domainMatches(host, domain) {
  return host === domain || (host.endsWith(`.${domain}`) && !/^[\d.]+$/.test(host));
}

export class CookieJar {
  constructor(clock = () => Date.now()) {
    this.clock = clock;
    this.cookies = [];
    this.refused = []; // { line, reason }: what the jar would not store, so a test can see why
  }

  // Store the Set-Cookie lines of one response for `url`.
  store(url, lines) {
    const u = new URL(url);
    const secureOrigin = u.protocol === "https:";
    for (const line of [].concat(lines || [])) {
      const refuse = (reason) => this.refused.push({ line, reason });
      const parts = line.split(";");
      const first = parts.shift();
      const eq = first.indexOf("=");
      if (eq < 1) { refuse("no name"); continue; }
      const c = { name: first.slice(0, eq).trim(), value: first.slice(eq + 1).trim(), domain: u.hostname, hostOnly: true, path: null, secure: false, httpOnly: false, sameSite: "lax", expires: Infinity };
      let maxAge = null;
      let expiresAttr = null;
      let domainAttr = null;
      for (const raw of parts) {
        const i = raw.indexOf("=");
        const key = (i < 0 ? raw : raw.slice(0, i)).trim().toLowerCase();
        const val = i < 0 ? "" : raw.slice(i + 1).trim();
        if (key === "secure") c.secure = true;
        else if (key === "httponly") c.httpOnly = true;
        else if (key === "path") c.path = val.startsWith("/") ? val : null;
        else if (key === "domain") domainAttr = val.replace(/^\./, "").toLowerCase();
        else if (key === "max-age" && /^-?\d+$/.test(val)) maxAge = Number(val);
        else if (key === "expires") expiresAttr = Date.parse(val);
        else if (key === "samesite") c.sameSite = ["strict", "lax", "none"].includes(val.toLowerCase()) ? val.toLowerCase() : "lax";
      }
      if (c.path === null) c.path = defaultPath(u.pathname);
      if (domainAttr) {
        if (!domainMatches(u.hostname, domainAttr)) { refuse("domain does not match the host"); continue; }
        c.domain = domainAttr; c.hostOnly = false;
      }
      const now = this.clock();
      if (maxAge !== null) c.expires = maxAge <= 0 ? -Infinity : now + maxAge * 1000;
      else if (Number.isFinite(expiresAttr)) c.expires = expiresAttr;
      if (c.secure && !secureOrigin) { refuse("Secure from a non-https response"); continue; }
      if (c.sameSite === "none" && !c.secure) { refuse("SameSite=None without Secure"); continue; }
      if (c.name.startsWith("__Secure-") && !(c.secure && secureOrigin)) { refuse("__Secure- without Secure over https"); continue; }
      if (c.name.startsWith("__Host-") && !(c.secure && secureOrigin && c.hostOnly && c.path === "/")) { refuse("__Host- needs Secure, https, no Domain and Path=/"); continue; }
      // A response that is not https may not overwrite a Secure cookie.
      if (!secureOrigin && this.cookies.some((o) => o.secure && o.name === c.name && domainMatches(u.hostname, o.domain))) { refuse("would overwrite a Secure cookie"); continue; }
      this.cookies = this.cookies.filter((o) => !(o.name === c.name && o.domain === c.domain && o.hostOnly === c.hostOnly && o.path === c.path));
      if (c.expires > now) this.cookies.push(c);
    }
  }

  // The cookies a request to `url` carries. ctx.sameSite: is the request same-site with its initiator;
  // ctx.topLevel: a top-level navigation; ctx.method: the HTTP method.
  matching(url, { sameSite = true, topLevel = false, method = "GET" } = {}) {
    const u = new URL(url);
    const now = this.clock();
    this.cookies = this.cookies.filter((c) => c.expires > now);
    return this.cookies
      .filter((c) => (c.hostOnly ? u.hostname === c.domain : domainMatches(u.hostname, c.domain)))
      .filter((c) => pathMatches(u.pathname, c.path))
      .filter((c) => !c.secure || u.protocol === "https:")
      .filter((c) => {
        if (sameSite) return true;
        if (c.sameSite === "strict") return false;
        if (c.sameSite === "lax") return topLevel && (method === "GET" || method === "HEAD");
        return true;
      })
      .sort((a, b) => b.path.length - a.path.length);
  }

  header(url, ctx) {
    return this.matching(url, ctx).map((c) => `${c.name}=${c.value}`).join("; ");
  }

  // What document.cookie would show a page at `url`.
  scriptCookies(url) {
    return this.matching(url).filter((c) => !c.httpOnly);
  }
}

// One HTTPS request to a made-up host name: the connection goes to this machine, the TLS name is the host name and
// the certificate is checked against the test's own authority (`ca`). No redirect is followed here.
export function tlsRequest(ca, url, { method = "GET", headers = {}, body } = {}) {
  const u = new URL(url);
  if (u.protocol !== "https:") return Promise.reject(new Error(`not https: ${url}`));
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: "127.0.0.1", port: Number(u.port), path: `${u.pathname}${u.search}`, method, servername: u.hostname, ca, agent: false,
      headers: { host: u.host, ...headers, ...(body ? { "content-length": Buffer.byteLength(body) } : {}) }
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, rawHeaders: res.rawHeaders, body: text }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

export class Browser {
  constructor({ ca }) {
    this.ca = ca;
    this.skew = 0; // the browser's clock, moved forward to let cookies expire
    this.jar = new CookieJar(() => Date.now() + this.skew);
    this.seen = []; // every response: url, status, raw headers and body, so a test can look for anything that leaked
  }

  async #send(url, { method, headers, body, sameSite, topLevel }) {
    const cookie = this.jar.header(url, { sameSite, topLevel, method });
    const res = await tlsRequest(this.ca, url, { method, body, headers: { ...headers, ...(cookie ? { cookie } : {}) } });
    this.jar.store(url, res.headers["set-cookie"]);
    this.seen.push({ url, status: res.status, rawHeaders: res.rawHeaders, body: res.body });
    return { ...res, url, sentCookie: cookie };
  }

  // A top-level navigation started by a page at `initiator` (null: typed in the address bar), following redirects.
  // A request in a redirect chain is same-site only if the initiator and every URL so far are on one site.
  // follow: false stops after the first response, so a test can look at the jar between hops.
  async navigate(url, { initiator = null, method = "GET", form = null, follow = true } = {}) {
    const hops = [];
    let crossed = false;
    let current = url;
    let m = method;
    let body = form ? new URLSearchParams(form).toString() : undefined;
    for (let i = 0; i < 10; i += 1) {
      if (initiator !== null && siteOf(initiator) !== siteOf(current)) crossed = true;
      const headers = {};
      if (m === "POST") {
        headers.origin = initiator ? new URL(initiator).origin : "null";
        headers["content-type"] = "application/x-www-form-urlencoded";
      }
      const res = await this.#send(current, { method: m, headers, body, sameSite: !crossed, topLevel: true });
      hops.push(res);
      if (!follow || ![301, 302, 303, 307, 308].includes(res.status)) return { hops, final: res };
      // A redirect: the next request is a new hop of the same navigation (303 and 302 turn a POST into a GET, as browsers do).
      if (res.status === 303 || res.status === 302) { m = "GET"; body = undefined; }
      if (initiator === null) initiator = current; // the chain's site is the first URL's site
      current = new URL(res.headers.location, current).href;
    }
    throw new Error("too many redirects");
  }

  // fetch() from a page at `page` with credentials: "include" (a cross-site request sends cookies only if their SameSite allows).
  async fetch(page, url, { method = "GET", headers = {}, body } = {}) {
    const pageOrigin = new URL(page).origin;
    const sameSite = siteOf(page) === siteOf(url);
    const crossOrigin = pageOrigin !== new URL(url).origin;
    const h = { ...headers };
    if (method !== "GET" && method !== "HEAD") h.origin = pageOrigin;
    else if (crossOrigin) h.origin = pageOrigin;
    return this.#send(url, { method, headers: h, body, sameSite, topLevel: false });
  }
}
