import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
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

function baseConfig(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-assets-"));
  writeFileSync(join(dir, "a.png"), "x");
  return { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 10, ...extra };
}

async function start(config, clock) {
  const app = createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, now: () => clock.t });
  const server = createServer((req, res) => {
    for (const [header, prop] of [[FAKE_REMOTE, "remoteAddress"], [FAKE_LOCAL, "localAddress"]]) {
      const value = req.headers[header];
      if (value) Object.defineProperty(req.socket, prop, { value, configurable: true });
      else delete req.socket[prop]; // a kept-alive socket goes back to its real address
    }
    app(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path, headers = OUTSIDE) => {
    const res = await fetch(base + path, { headers });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };
  const stop = () => { server.closeAllConnections?.(); server.close(); };
  return { get, stop };
}

const CASES = [["a page script", "/js/main.js"], ["a picture", "/assets/a.png"], ["/healthz", "/healthz"], ["the page", "/"]];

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
      for (let i = 0; i < 30; i += 1) assert.equal((await u.get("/auth/steam/login")).status, 404, "sign-in is off here; the path is not charged");
      for (let i = 0; i < 10; i += 1) assert.equal((await u.get("/healthz")).status, 200);
      assert.equal((await u.get("/healthz")).status, 429);
    } finally { u.stop(); }
  } finally { t.stop(); }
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
