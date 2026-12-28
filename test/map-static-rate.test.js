import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { createMapApp, isLocalSocket } from "../src/map/server.js";

// The tests connect over loopback, which the budget exempts, so a small wrapper server stands in for the network:
// it sets the socket's remote and local address from two test-only headers before the app sees the request. The
// app itself reads only req.socket, never those headers.
const FAKE_REMOTE = "x-test-remote";
const FAKE_LOCAL = "x-test-local";
const OUTSIDE = { [FAKE_REMOTE]: "203.0.113.7", [FAKE_LOCAL]: "10.0.0.5" };

const tempDirs = [];
after(() => { for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true }); });

function baseConfig(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-assets-"));
  tempDirs.push(dir);
  writeFileSync(join(dir, "a.png"), "x");
  return { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 10, ...extra };
}

async function start(config, clock, extra = {}) {
  const app = createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, now: () => clock.t, ...extra });
  const server = createServer((req, res) => {
    for (const [header, prop] of [[FAKE_REMOTE, "remoteAddress"], [FAKE_LOCAL, "localAddress"]]) {
      const value = req.headers[header];
      if (value) Object.defineProperty(req.socket, prop, { value, configurable: true });
      else delete req.socket[prop]; // a kept-alive socket goes back to its real address
    }
    app(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  // Plain node:http, because fetch() would tidy a path such as /auth/../x before sending it.
  const get = (path, headers = OUTSIDE, method = "GET") => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: { get: (name) => res.headers[name.toLowerCase()] ?? null }, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
  const stop = () => { server.closeAllConnections?.(); server.close(); };
  return { get, stop };
}

const CASES = [["a page script", "/js/main.js"], ["a marker icon", "/icons/cave.webp"], ["a picture", "/assets/a.png"], ["/healthz", "/healthz"], ["the page", "/"]];

for (const [label, path] of CASES) {
  test(`static budget: ${label} answers 429 with Retry-After 30 over the budget, and the window resets after 60 s`, async () => {
    const clock = { t: 100_000 }; // past the 30 s picture-list cache start
    const s = await start(baseConfig(), clock);
    try {
      for (let i = 0; i < 10; i += 1) assert.equal((await s.get(path)).status, 200, `request ${i + 1}`);
      const over = await s.get(path);
      assert.equal(over.status, 429);
      assert.equal(over.headers.get("retry-after"), "30");
      assert.equal(over.headers.get("cache-control"), "no-store");
      assert.match(over.headers.get("content-type"), /^text\/plain/);
      assert.equal(over.headers.get("x-content-type-options"), "nosniff");
      assert.equal(over.text, "Slow down.");
      clock.t += 59_000;
      assert.equal((await s.get(path)).status, 429, "still inside the window");
      clock.t += 1_000;
      assert.equal((await s.get(path)).status, 200, "a new window");
    } finally { s.stop(); }
  });
}

test("static budget: each address has its own allowance (trusted header)", async () => {
  const clock = { t: 100_000 };
  const s = await start(baseConfig({ clientIpHeader: "x-forwarded-for" }), clock);
  const from = (ip) => ({ ...OUTSIDE, "x-forwarded-for": ip });
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz", from("198.51.100.1"))).status, 200);
    assert.equal((await s.get("/healthz", from("198.51.100.1"))).status, 429);
    assert.equal((await s.get("/healthz", from("198.51.100.2"))).status, 200, "another address is not affected");
    // a forged first value changes nothing: the last entry (the proxy's) is the key
    assert.equal((await s.get("/healthz", from("198.51.100.9, 198.51.100.1"))).status, 429);
    // one IPv6 address and its neighbour in the same /64 share a budget
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz", from("2001:db8::1"))).status, 200);
    assert.equal((await s.get("/healthz", from("2001:db8::2"))).status, 429);
  } finally { s.stop(); }
});

test("static budget: without a trusted header, forged headers do not buy a fresh allowance", async () => {
  const s = await start(baseConfig(), { t: 100_000 });
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz", { ...OUTSIDE, "x-forwarded-for": `198.51.100.${i}` })).status, 200);
    assert.equal((await s.get("/healthz", { ...OUTSIDE, "x-forwarded-for": "198.51.100.99" })).status, 429);
  } finally { s.stop(); }
});

test("static budget: the API and sign-in paths neither use nor reset it, and keep their own", async () => {
  const s = await start(baseConfig(), { t: 100_000 });
  try {
    // exhaust the static budget
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz")).status, 200);
    assert.equal((await s.get("/healthz")).status, 429);
    // the API still has all of its own 240
    for (let i = 0; i < 240; i += 1) assert.equal((await s.get("/api/map/status")).status, 200, `api request ${i + 1}`);
    const apiOver = await s.get("/api/map/status");
    assert.equal(apiOver.status, 429);
    assert.equal(apiOver.headers.get("retry-after"), "30");
    assert.equal(JSON.parse(apiOver.text).error, "slow down");
    // the API traffic did not touch the static budget: it is still exhausted, not reset and not further charged
    assert.equal((await s.get("/healthz")).status, 429);
  } finally { s.stop(); }

  // and the other way: API requests first do not eat the static budget
  const t = await start(baseConfig(), { t: 100_000 });
  try {
    for (let i = 0; i < 100; i += 1) await t.get("/api/map/status");
    for (let i = 0; i < 10; i += 1) assert.equal((await t.get("/healthz")).status, 200, `static request ${i + 1}`);
    assert.equal((await t.get("/healthz")).status, 429);
    // path case does not matter to routing, so it does not matter to the exemption either
    const u = await start(baseConfig(), { t: 100_000 });
    try {
      for (let i = 0; i < 30; i += 1) assert.equal((await u.get("/API/Map/status")).status, 200);
      for (let i = 0; i < 10; i += 1) assert.equal((await u.get("/healthz")).status, 200);
      assert.equal((await u.get("/healthz")).status, 429);
    } finally { u.stop(); }
  } finally { t.stop(); }
});

function authStub() {
  return {
    beginLogin: () => ({ location: "/steam", setCookie: "s=1; Path=/" }),
    finishLogin: async () => ({ setCookie: "s=2; Path=/" }),
    clearState: () => "s=; Max-Age=0",
    clearCookies: () => "s=; Max-Age=0",
    session: () => null,
    allowsLogout: () => false,
    revoke: () => {}
  };
}

test("static budget: a path with a .. segment is refused, never served and never exempt", async () => {
  const s = await start(baseConfig(), { t: 100_000 });
  const paths = [
    "/auth/../healthz", "/auth/%2e%2e/index.html", "/auth/%2E%2E/index.html", "/auth/..%2fjs/main.js", "/auth/%2e%2e%2fjs/main.js",
    "/api/map/../healthz", "/api/map/%2e%2e/%2e%2e/index.html", "/api/map/..", "/assets/../index.html", "/js/..%5cmain.js", "/js/../js/main.js", "/.."
  ];
  try {
    // from outside and from the machine itself, over and over: always 400, only the fixed text, no file
    for (const headers of [OUTSIDE, {}]) {
      for (let round = 0; round < 3; round += 1) {
        for (const path of paths) {
          const res = await s.get(path, headers);
          assert.equal(res.status, 400, path);
          assert.equal(res.text, "Bad request", path);
          assert.match(res.headers.get("content-type"), /^text\/plain/);
          assert.equal(res.headers.get("cache-control"), "no-store");
        }
      }
    }
    // they did not use the budget, and the budget is intact
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz")).status, 200);
    assert.equal((await s.get("/healthz")).status, 429);
    // a name that only contains two dots is a normal name
    assert.equal((await s.get("/assets/a..png", {})).status, 404);
  } finally { s.stop(); }
});

for (const [label, extra] of [["sign-in off", {}], ["sign-in on", { auth: authStub() }]]) {
  test(`static budget (${label}): unknown paths under /auth/ and look-alikes of /api/map are counted like any other file request`, async () => {
    for (const path of ["/auth/nothing", "/auth/steam/other", "/auth/logout", "/auth", "/apix/map/status", "/api/mapx/status", "//api/map/status"]) {
      const s = await start(baseConfig(), { t: 100_000 }, extra);
      try {
        for (let i = 0; i < 10; i += 1) assert.equal((await s.get(path)).status, 404, `${path} request ${i + 1}`);
        const over = await s.get(path);
        assert.equal(over.status, 429, path);
        assert.equal(over.headers.get("retry-after"), "30");
      } finally { s.stop(); }
    }
  });
}

test("static budget: with sign-in off, even the Steam paths are plain unknown paths and are counted", async () => {
  const s = await start(baseConfig(), { t: 100_000 });
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/auth/steam/login")).status, 404);
    assert.equal((await s.get("/auth/steam/return")).status, 429);
  } finally { s.stop(); }
});

test("static budget: the real sign-in routes use their own budget (20 a minute), not the static one, and are not counted twice", async () => {
  const s = await start(baseConfig(), { t: 100_000 }, { auth: authStub() });
  try {
    const variants = ["/auth/steam/login", "/auth/steam/login/", "/AUTH/Steam/Login", "/auth/steam/return"];
    const codes = [];
    for (let i = 0; i < 25; i += 1) codes.push((await s.get(variants[i % variants.length])).status);
    // The static budget is 10: if it applied, the 11th would already be 429. The sign-in budget is 20, shared by both routes.
    assert.deepEqual(codes, [...Array(20).fill(302), ...Array(5).fill(429)]);
    // sign-out has no budget of its own and is not charged to the static one either
    for (let i = 0; i < 25; i += 1) assert.equal((await s.get("/auth/logout", OUTSIDE, "POST")).status, 403);
    // the static budget is untouched by all of that
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz")).status, 200);
    assert.equal((await s.get("/healthz")).status, 429);
  } finally { s.stop(); }
});

test("static budget: the real API routes use their own budget (240 a minute), not the static one", async () => {
  const s = await start(baseConfig({ staticRate: 10 }), { t: 100_000 });
  try {
    const variants = ["/api/map/status", "/API/MAP/status", "/api/map/config"];
    for (let i = 0; i < 240; i += 1) assert.equal((await s.get(variants[i % variants.length])).status, 200, `api request ${i + 1}`);
    assert.equal((await s.get("/api/map/status")).status, 429);
    // the bare mount point is the router's too (it answers 429 from the API budget once that is used up)
    assert.equal((await s.get("/api/map")).status, 429);
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz")).status, 200);
    assert.equal((await s.get("/healthz")).status, 429);
  } finally { s.stop(); }
});

test("static budget: a trusted header that is not an address falls back to the socket address as the key", async () => {
  const s = await start(baseConfig({ clientIpHeader: "x-forwarded-for" }), { t: 100_000 });
  const as = (remote, value) => ({ [FAKE_REMOTE]: remote, [FAKE_LOCAL]: "10.0.0.5", ...(value === undefined ? {} : { "x-forwarded-for": value }) });
  try {
    // different junk values from one socket are one visitor
    const junk = ["abc", "999.1.1.1", "1.1.1.1, evil", "x".repeat(100), "unknown", "203.0.113.7:80", "198.51.100.1/24"];
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz", as("203.0.113.7", junk[i % junk.length]))).status, 200);
    assert.equal((await s.get("/healthz", as("203.0.113.7", "another junk"))).status, 429);
    // that visitor is the socket address itself: a valid header naming it, or no header, shares the bucket
    assert.equal((await s.get("/healthz", as("203.0.113.7", "203.0.113.7"))).status, 429);
    assert.equal((await s.get("/healthz", as("203.0.113.7"))).status, 429, "no header at all");
    // another socket with junk has its own bucket
    assert.equal((await s.get("/healthz", as("203.0.113.8", "abc"))).status, 200);
    // a valid header from the same socket is a different visitor
    assert.equal((await s.get("/healthz", as("203.0.113.7", "198.51.100.77"))).status, 200);
  } finally { s.stop(); }
});

test("static budget: a connection from the machine itself is exempt, a forged header does not earn that", async () => {
  const s = await start(baseConfig({ clientIpHeader: "x-forwarded-for" }), { t: 0 });
  try {
    const locals = [
      {}, // the real loopback socket of this test
      { [FAKE_REMOTE]: "127.0.0.1", [FAKE_LOCAL]: "127.0.0.1" },
      { [FAKE_REMOTE]: "127.4.5.6", [FAKE_LOCAL]: "10.0.0.5" },
      { [FAKE_REMOTE]: "::1", [FAKE_LOCAL]: "::1" },
      { [FAKE_REMOTE]: "::ffff:127.0.0.1", [FAKE_LOCAL]: "::ffff:10.0.0.5" },
      { [FAKE_REMOTE]: "10.0.0.5", [FAKE_LOCAL]: "10.0.0.5" } // the machine's own address
    ];
    for (const headers of locals) {
      for (let i = 0; i < 30; i += 1) assert.equal((await s.get("/healthz", headers)).status, 200, JSON.stringify(headers));
    }
    // Not local: a header that says 127.0.0.1 (or the machine's own address) does not help.
    for (const forged of ["127.0.0.1", "::1", "10.0.0.5", "::ffff:127.0.0.1"]) {
      const headers = { ...OUTSIDE, "x-forwarded-for": forged };
      const codes = [];
      for (let i = 0; i < 11; i += 1) codes.push((await s.get("/healthz", headers)).status);
      assert.equal(codes[10], 429, `forged ${forged}`);
    }
    // Also not local: the remote address only looks similar.
    for (const remote of ["203.0.113.7", "128.0.0.1", "::2"]) {
      const headers = { [FAKE_REMOTE]: remote, [FAKE_LOCAL]: "10.0.0.5", "x-forwarded-for": `198.51.100.${remote.length}` };
      for (let i = 0; i < 10; i += 1) await s.get("/healthz", headers);
      assert.equal((await s.get("/healthz", headers)).status, 429, remote);
    }
  } finally { s.stop(); }
});

test("static budget: a missing staticRate falls back to the default, not to unlimited", async () => {
  const config = baseConfig();
  delete config.staticRate;
  const s = await start(config, { t: 100_000 });
  try {
    let over = 0;
    for (let i = 0; i < 601; i += 1) if ((await s.get("/healthz")).status === 429) over += 1;
    assert.equal(over, 1);
  } finally { s.stop(); }
});

test("isLocalSocket: loopback, mapped loopback and a connection to the machine's own address are local; the rest is not", () => {
  for (const [remote, local] of [
    ["127.0.0.1", undefined], ["127.255.255.254", "10.0.0.5"], ["::1", "2001:db8::5"], ["::ffff:127.0.0.1", undefined], ["::FFFF:127.9.9.9", undefined],
    ["10.0.0.5", "10.0.0.5"], ["2001:db8::5", "2001:db8::5"], ["::ffff:10.0.0.5", "10.0.0.5"], ["10.0.0.5", "::ffff:10.0.0.5"], ["fe80::1%eth0", "fe80::1"]
  ]) assert.equal(isLocalSocket(remote, local), true, `${remote} / ${local}`);
  for (const [remote, local] of [
    ["203.0.113.7", "10.0.0.5"], ["128.0.0.1", "10.0.0.5"], ["126.255.255.255", "10.0.0.5"], ["2001:db8::1", "2001:db8::5"], ["::2", "::1"],
    ["::ffff:203.0.113.7", "10.0.0.5"], ["10.0.0.6", "10.0.0.5"],
    ["203.0.113.7", undefined], [undefined, undefined], [undefined, "10.0.0.5"], ["", ""], ["unknown", "unknown"], ["127.0.0.1.evil", undefined], ["localhost", undefined]
  ]) assert.equal(isLocalSocket(remote, local), false, `${remote} / ${local}`);
});

test("the marker icons are served by the page itself: 200 with an image type, the strict image rule of the CSP, and a manifest next to them", async () => {
  const s = await start(baseConfig({ staticRate: 100 }), { t: 100_000 });
  try {
    const icon = await s.get("/icons/cave.webp");
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get("content-type"), "image/webp");
    assert.match(icon.headers.get("content-security-policy") || "", /img-src 'self'/);
    assert.equal(icon.headers.get("x-content-type-options"), "nosniff");
    const glyph = await s.get("/icons/hazard_fire.png");
    assert.equal(glyph.headers.get("content-type"), "image/png");
    const manifest = await s.get("/icons/MANIFEST.json");
    assert.equal(manifest.status, 200);
    assert.ok(JSON.parse(manifest.text).files.length >= 60);
    assert.equal((await s.get("/icons/nothing-here.png")).status, 404);
    assert.equal((await s.get("/icons/../server.js")).status, 400, "a path with .. is refused");
  } finally { s.stop(); }
});

// #8: a loopback or self connection is exempt only when the request carries no trusted client-address header value. A same-host proxy sends the visitor's address
// in the trusted header, so it is limited under that address; a health check sends none and stays exempt; a header can only remove the exemption, never grant one.
const LOCAL = { [FAKE_REMOTE]: "127.0.0.1", [FAKE_LOCAL]: "127.0.0.1" };

test("static budget (#8): a same-host proxy over loopback with a trusted header is limited per visitor address", async () => {
  const s = await start(baseConfig({ clientIpHeader: "x-forwarded-for" }), { t: 100_000 });
  const via = (ip) => ({ ...LOCAL, "x-forwarded-for": ip });
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz", via("198.51.100.1"))).status, 200);
    assert.equal((await s.get("/healthz", via("198.51.100.1"))).status, 429, "the visitor behind the proxy is limited");
    assert.equal((await s.get("/healthz", via("198.51.100.2"))).status, 200, "another visitor behind the same proxy is not affected");
    // a connection to the machine's own address counts the same way
    const self = { [FAKE_REMOTE]: "10.0.0.5", [FAKE_LOCAL]: "10.0.0.5", "x-forwarded-for": "198.51.100.1" };
    assert.equal((await s.get("/healthz", self)).status, 429, "a self connection with a trusted header is limited too");
  } finally { s.stop(); }
});

test("static budget (#8): a health check from the same machine with no header stays exempt, and so does one whose header is not an address", async () => {
  const s = await start(baseConfig({ clientIpHeader: "x-forwarded-for" }), { t: 100_000 });
  try {
    for (let i = 0; i < 40; i += 1) assert.equal((await s.get("/healthz", LOCAL)).status, 200, `no header, request ${i}`);
    for (const junk of ["", "not-an-ip", "198.51.100.1, nonsense", "999.1.1.1", "x".repeat(60)]) {
      for (let i = 0; i < 12; i += 1) assert.equal((await s.get("/healthz", { ...LOCAL, "x-forwarded-for": junk })).status, 200, `header "${junk.slice(0, 12)}" is not a trusted value`);
    }
  } finally { s.stop(); }
});

test("static budget (#8): with no trusted header configured, a header never changes the exemption of a local connection", async () => {
  const s = await start(baseConfig(), { t: 100_000 });
  try {
    for (let i = 0; i < 40; i += 1) assert.equal((await s.get("/healthz", { ...LOCAL, "x-forwarded-for": "198.51.100.1" })).status, 200);
  } finally { s.stop(); }
});

test("static budget (#8): a forged header from a non-local socket never grants an exemption", async () => {
  const s = await start(baseConfig({ clientIpHeader: "x-forwarded-for" }), { t: 100_000 });
  try {
    for (let i = 0; i < 10; i += 1) assert.equal((await s.get("/healthz", { ...OUTSIDE, "x-forwarded-for": "127.0.0.1" })).status, 200);
    assert.equal((await s.get("/healthz", { ...OUTSIDE, "x-forwarded-for": "127.0.0.1" })).status, 429, "an outside caller claiming to be loopback is limited under 127.0.0.1");
    assert.equal((await s.get("/healthz", { ...OUTSIDE })).status, 200, "its own socket address has its own allowance, which is limited the same way");
  } finally { s.stop(); }
});
