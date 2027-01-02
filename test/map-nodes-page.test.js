// The page and the nodes apart (#346): the live objects are drawn as soon as the stream delivers them, the places (a few hundred) come next, the ore,
// scrap and plant nodes (tens of thousands) last, in slices, and only when something on the page needs them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createStore } from "../src/map/web/js/store.js";
import * as filters from "../src/map/web/js/filters.js";
import { MAP_RESOURCES } from "../src/map/web/js/resources.js";
import { classifyStatic } from "../src/map/web/js/names.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "Deep Desert" }];
const poi = (map, i) => ({ type: "poi", id: `${map}-p${i}`, name: "Cave", subtype: "Cave", x: i, y: i });
const ore = (map, i) => ({ type: "ore", id: `${map}-o${i}`, subtype: "BasaltOre", x: i, y: i });
const places = (map, tag, n = 2) => ({ map, rows: [poi(map, 1)], nodes: { count: n, tag, kinds: [{ type: "ore", subtype: "BasaltOre", n }] } });
const nodes = (map, tag, n = 2) => ({ map, rows: Array.from({ length: n }, (_, i) => ore(map, i)), nodes: { count: n, tag } });
const tick = () => new Promise((ok) => setImmediate(ok));
const settle = async () => { for (let i = 0; i < 60; i += 1) await new Promise((ok) => setTimeout(ok, 0)); };

function rig({ wants = true, splits = false } = {}) {
  let clock = 1_000_000;
  const asked = [];
  const streams = [];
  const answer = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, headers: { get: (n) => (n === "etag" ? `W/"${body?.nodes?.tag}-${body?.rows?.length}"` : null) } });
  const fetchImpl = (url, { headers } = {}) => {
    if (url.includes("/config")) return Promise.resolve(answer({ maps: MAPS, historyMinutes: 60, ...(splits ? { nodesApart: true } : {}) }));
    if (url.includes("/history")) return Promise.resolve(answer({ frames: [] }));
    const map = /map=([^&]+)/.exec(url)[1];
    const part = /nodes=([a-z]+)/.exec(url)?.[1] || "full";
    return new Promise((done) => asked.push({ map, part, headers: headers || {}, ok: (body) => done(answer(body)), notModified: () => done({ ok: false, status: 304, headers: { get: () => null } }), fail: () => done(answer({}, 503)), status: (code) => done(answer({}, code)) }));
  };
  class Stream {
    constructor(url) { this.url = url; this.on = {}; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    snap() { this.on.snap({ data: JSON.stringify({ objects: [{ i: 1, k: "worm", c: "BP_Crea_SandwormArrakis_C", x: 0, y: 0, z: 0 }], serverT: clock }) }); }
    close() {}
  }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => clock });
  const want = { on: wants };
  store.setWantsNodes?.(() => want.on);
  const statics = [];
  store.on("static", () => statics.push(store.s.items.length));
  const last = (part, map = "HaggaBasin") => asked.filter((a) => a.part === part && a.map === map).at(-1);
  return { store, asked, streams, statics, want, last, snap: () => streams.at(-1).snap(), advance: (ms) => { clock += ms; }, count: (part) => asked.filter((a) => a.part === part).length };
}
async function opened(opts) {
  const r = rig(opts);
  await r.store.loadConfig();
  r.store.openMap("HaggaBasin");
  return r;
}

test("the places are asked for without the nodes, shown, and the nodes follow", async () => {
  const r = await opened();
  assert.equal(r.asked.length, 1);
  assert.equal(r.asked[0].part, "apart");
  r.snap();
  assert.equal(r.store.s.snapSeen, true);
  assert.equal(r.store.s.live.size, 1, "the live objects are there before any place");
  r.asked[0].ok(places("HaggaBasin", "n1"));
  await settle();
  assert.equal(r.store.s.ready, true);
  assert.equal(r.store.s.items.length, 1);
  assert.equal(r.store.s.nodesLoading, true);
  assert.equal(r.store.s.nodes.kinds[0].item.kk, "res-basalt");
  assert.equal(r.store.s.nodes.kinds[0].n, 2);
  r.last("only").ok(nodes("HaggaBasin", "n1"));
  await settle();
  assert.equal(r.store.s.items.length, 3);
  assert.equal(r.store.s.byUid.size, 3);
  assert.equal(r.store.s.nodesLoading, false);
  assert.deepEqual(r.statics, [1, 3]);
});

test("a server that says it splits them is asked for the places and the nodes at once, one that says nothing only for the places", async () => {
  const r = await opened({ splits: true });
  assert.deepEqual(r.asked.map((a) => a.part).sort(), ["apart", "only"]);
  r.snap();
  r.last("only").ok(nodes("HaggaBasin", "n1"));
  await settle();
  assert.equal(r.store.s.items.length, 0, "the nodes wait for the places they belong to");
  r.last("apart").ok(places("HaggaBasin", "n1"));
  await settle();
  assert.equal(r.store.s.items.length, 3);
  assert.equal(r.count("only"), 1);
  assert.equal((await opened({ splits: true, wants: false })).asked.length, 1);
  assert.equal((await opened()).asked.length, 1);
});

test("asked at once and failed: the nodes are asked again when the places are in", async () => {
  const r = await opened({ splits: true });
  r.snap();
  r.last("only").fail();
  r.last("apart").ok(places("HaggaBasin", "n1"));
  await settle();
  assert.equal(r.count("only"), 2);
});

test("a server that knows nothing of the question sends everything, and nothing more is asked", async () => {
  const r = await opened();
  r.snap();
  r.asked[0].ok({ rows: [poi("HaggaBasin", 1), ore("HaggaBasin", 1)] });
  await settle();
  assert.equal(r.store.s.items.length, 2);
  assert.equal(r.store.s.nodes, null);
  assert.equal(r.asked.length, 1);
});

test("the nodes are not asked for while nothing needs them, and once when something does", async () => {
  const r = await opened({ wants: false });
  r.snap();
  r.asked[0].ok(places("HaggaBasin", "n1"));
  await settle();
  assert.equal(r.count("only"), 0);
  assert.equal(r.store.s.nodesLoading, false);
  r.want.on = true;
  r.store.ensureNodes(); r.store.ensureNodes();
  assert.equal(r.count("only"), 1);
  r.last("only").ok(nodes("HaggaBasin", "n1"));
  await settle();
  r.store.ensureNodes();
  assert.equal(r.count("only"), 1);
});

test("the nodes are read again only when their tag changes, and the old ones stay until the new are in", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").ok(nodes("HaggaBasin", "n1")); await settle();
  r.store.refreshStatic(); await tick();
  r.last("apart").notModified(); await settle();
  assert.equal(r.count("only"), 1);
  r.store.refreshStatic(); await tick();
  r.last("apart").ok(places("HaggaBasin", "n2", 3)); await settle();
  assert.equal(r.count("only"), 2);
  assert.equal(r.store.s.items.length, 3, "the two old nodes are still drawn");
  assert.equal(r.store.s.nodesLoading, false, "nothing is missing from the screen");
  r.last("only").ok(nodes("HaggaBasin", "n2", 3)); await settle();
  assert.equal(r.store.s.items.length, 4);
});

test("a nodes answer that fails is asked again at the next read", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").fail(); await settle();
  r.advance(15_000); // the next read of the places is a poll later
  r.store.refreshStatic(); await tick();
  r.last("apart").notModified(); await settle();
  assert.equal(r.count("only"), 2);
});

test("the words about the resources go when nothing needs them any more, not while a read is on its way", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.want.on = false;
  r.store.ensureNodes();
  assert.equal(r.store.s.nodesLoading, true, "a read is on its way");
  r.last("only").fail(); await settle();
  let told = 0;
  r.store.on("nodes", () => { told += 1; });
  r.store.ensureNodes();
  assert.equal(r.store.s.nodesLoading, false);
  assert.equal(told, 1);
  assert.equal(r.count("only"), 1);
});

// Review M1: a map-type view whose stream is refused never learns which copy it shows; the places then say whose they are.
const of = (body, instance) => ({ ...body, instance });

test("when the places are of another copy, the nodes of the one before are dropped, and only that copy's nodes are taken", async () => {
  const r = await opened();
  r.asked[0].ok(of(places("HaggaBasin", "n1"), 1)); await settle();
  r.last("only").ok(of(nodes("HaggaBasin", "n1"), 1)); await settle();
  assert.equal(r.store.s.items.length, 3);
  r.store.refreshStatic(); await tick();
  r.last("apart").ok(of(places("HaggaBasin", "n2", 3), 2)); await settle();
  assert.equal(r.store.s.items.length, 1, "no node of copy 1 is drawn with the places of copy 2");
  assert.equal(r.store.s.nodesLoading, true);
  r.last("only").ok(of(nodes("HaggaBasin", "n1"), 1)); await settle();
  assert.equal(r.store.s.items.length, 1, "a late answer of copy 1 is not used");
  r.store.refreshStatic(); await tick();
  r.last("apart").notModified(); await settle();
  r.last("only").ok(of(nodes("HaggaBasin", "n2", 3), 2)); await settle();
  assert.equal(r.store.s.items.length, 4);
});

// The places' entity tag does not tell copies apart: a 304 would leave the page not knowing whose places it holds, and every nodes answer refused.
test("a nodes answer of another copy than the places has the places read in full again, so they say whose they are", async () => {
  const r = await opened();
  r.asked[0].ok(places("HaggaBasin", "n1")); await settle(); // the server did not know the copy yet: the places name none
  r.last("only").ok(of(nodes("HaggaBasin", "n1"), 1)); await settle();
  r.store.refreshStatic(); await tick();
  assert.equal(r.last("apart").headers["if-none-match"], undefined, "no entity tag: a full answer");
  r.last("apart").ok(of(places("HaggaBasin", "n1"), 1)); await settle();
  r.last("only").ok(of(nodes("HaggaBasin", "n1"), 1)); await settle();
  assert.equal(r.store.s.items.length, 3);
  r.store.refreshStatic(); await tick();
  assert.ok(r.last("apart").headers["if-none-match"], "once they agree the tag is used again");
  r.last("apart").notModified(); await settle();
  assert.equal(r.count("only"), 2);
});

test("the read-ahead does not keep the nodes of another copy than its places", async () => {
  const r = await opened();
  r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  const done = r.store.prefetch();
  await tick();
  r.last("apart", "DeepDesert").ok(of(places("DeepDesert", "d1"), 8)); await settle();
  r.last("only", "DeepDesert").ok(of(nodes("DeepDesert", "d1"), 9)); await done;
  r.store.openMap("DeepDesert");
  assert.equal(r.store.s.items.length, 1);
});

// Review M2
test("one nodes read at a time: a newer tag is asked for when the read on its way is in", async () => {
  const r = await opened();
  r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.store.refreshStatic(); await tick();
  r.last("apart").ok(places("HaggaBasin", "n2", 3)); await settle();
  assert.equal(r.count("only"), 1, "no second download beside the first");
  r.last("only").ok(nodes("HaggaBasin", "n1")); await settle();
  assert.equal(r.store.s.items.length, 3, "what arrived is shown meanwhile");
  assert.equal(r.count("only"), 2);
  r.last("only").ok(nodes("HaggaBasin", "n2", 3)); await settle();
  assert.equal(r.store.s.items.length, 4);
  assert.equal(r.count("only"), 2);
});

test("a nodes answer with a tag the places do not know is not asked for again at once", async () => {
  const r = await opened();
  r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").ok(nodes("HaggaBasin", "n0")); await settle();
  assert.equal(r.count("only"), 1, "the next read of the places asks, so a stale cache in between cannot make a loop");
});

// Review M3
test("page: a short link (only=) wants the nodes only when it names a resource kind", () => {
  const about = { kinds: [{ item: { kk: "res-basalt" }, n: 3 }] };
  for (const a of [null, about]) {
    assert.equal(filters.nodesWanted({ about: a, mapKey: "HaggaBasin", off: new Set(), only: new Set(["worm", "cave"]) }), false);
    assert.equal(filters.nodesWanted({ about: a, mapKey: "HaggaBasin", off: new Set(["res-basalt"]), only: new Set(["res-basalt"]) }), true);
    assert.equal(filters.nodesWanted({ about: a, mapKey: "HaggaBasin", off: new Set(), only: new Set(), needed: true }), true);
  }
  assert.match(read("src/map/web/js/main.js"), /only: view\.pendingOnly/);
  assert.doesNotMatch(read("src/map/web/js/main.js"), /needed: Boolean\([^)]*view\.pendingOnly/);
});

test("page: a link to a place (sel=) is given up when everything is in and the place is not there", () => {
  const at = (more) => ({ byUid: new Map([["a", { uid: "a" }]]), loadedStaticOnce: true, nodes: { tag: "n1" }, nodesTag: "n1", ...more });
  assert.deepEqual(filters.linkedPlace("a", at()), { item: { uid: "a" }, sel: null });
  assert.deepEqual(filters.linkedPlace("gone", at()), { item: null, sel: null });
  assert.deepEqual(filters.linkedPlace("gone", at({ nodes: null, nodesTag: null })), { item: null, sel: null });
  assert.deepEqual(filters.linkedPlace("later", at({ nodesTag: null })), { item: null, sel: "later" }, "it may be a node");
  assert.deepEqual(filters.linkedPlace("later", at({ loadedStaticOnce: false })), { item: null, sel: "later" }, "the places failed or are not in");
  assert.deepEqual(filters.linkedPlace(null, at()), { item: null, sel: null });
  assert.match(read("src/map/web/js/main.js"), /linkedPlace\(pendingSel, store\.s\)/);
});

test("a map read before opens at once with places and nodes; a late answer of a map left behind is not used", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.store.openMap("DeepDesert");
  r.last("only").ok(nodes("HaggaBasin", "n1")); await settle();
  assert.equal(r.store.s.items.length, 0, "Hagga's nodes do not land on the Deep Desert");
  r.last("apart", "DeepDesert").ok(places("DeepDesert", "d1")); await settle();
  r.last("only", "DeepDesert").ok(nodes("DeepDesert", "d1")); await settle();
  r.store.openMap("HaggaBasin");
  r.store.openMap("DeepDesert");
  assert.equal(r.store.s.items.length, 3);
});

test("the read-ahead reads places and, when the nodes are needed, nodes", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  const done = r.store.prefetch();
  await tick();
  r.last("apart", "DeepDesert").ok(places("DeepDesert", "d1")); await settle();
  r.last("only", "DeepDesert").ok(nodes("DeepDesert", "d1")); await done;
  r.store.openMap("DeepDesert");
  assert.equal(r.store.s.items.length, 3);
});

test("thousands of nodes are read in slices, so the page can be used meanwhile", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1", 9000)); await settle();
  r.last("only").ok(nodes("HaggaBasin", "n1", 9000));
  for (let i = 0; i < 20; i += 1) await null;
  assert.equal(r.store.s.items.length, 1, "not all in one go");
  for (let i = 0; i < 100 && r.store.s.items.length < 9001; i += 1) await settle();
  assert.equal(r.store.s.items.length, 9001);
});

test("filters: the kinds are listed with their counts before the nodes are in, and switched-off ones count as not shown", () => {
  const pending = [{ item: classifyStatic({ type: "ore", subtype: "BasaltOre", id: "0", x: 0, y: 0 }), n: 40 }, { item: classifyStatic({ type: "ore", subtype: "BasaltOre", spent: true, id: "0", x: 0, y: 0 }), n: 5 }];
  const row = (off) => filters.buildTree({ pending, mapKey: "HaggaBasin", off: new Set(off) }).groups.find((g) => g.key === "resource").rows.find((x) => x.key === "res-basalt");
  assert.deepEqual([row([]).n, row([]).v, row([]).sp], [45, 45, 5]);
  assert.deepEqual([row(["res-basalt"]).n, row(["res-basalt"]).v], [45, 0]);
});

test("page: the nodes are wanted while a kind of them is on, before the server has said what there is and after", () => {
  const off = (map) => new Set(MAP_RESOURCES[map].map((s) => `res-${s}`));
  const about = { kinds: [{ item: { kk: "res-basalt" }, n: 3 }, { item: { kk: "res-something-new" }, n: 1 }] };
  for (const map of Object.keys(MAP_RESOURCES)) {
    assert.equal(filters.nodesWanted({ about: null, mapKey: map, off: new Set() }), true, map);
    assert.equal(filters.nodesWanted({ about: null, mapKey: map, off: off(map) }), false, `${map}: everything off`);
    assert.equal(filters.nodesWanted({ about: null, mapKey: map, off: off(map), needed: true }), true, "a search, a card or a link needs them");
  }
  assert.equal(filters.nodesWanted({ about, mapKey: "HaggaBasin", off: off("HaggaBasin") }), true, "a kind the server counts is on");
  assert.equal(filters.nodesWanted({ about, mapKey: "HaggaBasin", off: new Set(["res-basalt", "res-something-new"]) }), false);
  assert.match(read("src/map/web/js/main.js"), /nodesWanted\(/);
});

test("page: an open card is painted again when the nodes are in", () => {
  assert.match(read("src/map/web/js/panels.js"), /showDossier, refreshDossier,/);
  assert.match(read("src/map/web/js/main.js"), /store\.on\("nodes", \(\) => \{[^\n]*panels\.refreshDossier\(\)/);
});

test("page: the loading words say what is still to come, and the live objects are not held for the places", () => {
  const main = read("src/map/web/js/main.js");
  const source = /^function paintLoading\(\) \{\n[\s\S]*?\n\}/m.exec(main)[0];
  const words = (over) => {
    const box = { hidden: true, textContent: "" };
    const s = { mapDef: { label: "Hagga Basin" }, ready: false, snapSeen: false, loadedStaticOnce: false, noStatic: false, nodesLoading: false, ...over };
    new Function("store", "$", `${source}\nreturn paintLoading;`)({ s }, () => box)();
    return box.hidden ? "" : box.textContent;
  };
  assert.equal(words({}), "Loading Hagga Basin…");
  assert.equal(words({ snapSeen: true }), "Places are still loading…");
  assert.equal(words({ snapSeen: true, ready: true, loadedStaticOnce: true, nodesLoading: true }), "Resources are still loading…");
  assert.equal(words({ snapSeen: true, ready: true, loadedStaticOnce: true }), "");
  assert.doesNotMatch(read("src/map/web/js/render.js"), /waiting \? \[\]/);
  assert.match(main, /setWantsNodes/);
  assert.match(main, /ensureNodes/);
});

// ---- #365 ----------------------------------------------------------------------------------------------------------------
test("going back to a map whose refused resources still wait says they are loading, and asks nothing early", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").fail(); await settle();
  r.store.openMap("DeepDesert");
  r.store.openMap("HaggaBasin"); // back within the wait: the places are the held ones
  assert.equal(r.store.s.nodesLoading, true, "the words are said again");
  assert.equal(r.count("only"), 1, "nothing is asked before the wait is over");
  r.advance(11_000);
  r.store.ensureNodes();
  assert.equal(r.count("only"), 2);
  r.last("only").ok(nodes("HaggaBasin", "n1")); await settle();
  assert.equal(r.store.s.nodesLoading, false);
});

// ---- #351 ----------------------------------------------------------------------------------------------------------------
test("a failed nodes read is not tried again at once: it waits, longer each time", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").fail(); await settle();
  const again = async () => { r.store.refreshStatic(); await tick(); r.last("apart").notModified(); await settle(); };
  await r.store.ensureNodes(); // a filter change right after
  await again();
  assert.equal(r.count("only"), 1, "not asked again at once");
  r.advance(11_000); await again();
  assert.equal(r.count("only"), 2, "asked again after the wait");
  r.last("only").fail(); await settle();
  r.advance(11_000); await again();
  assert.equal(r.count("only"), 2, "the second wait is longer");
  r.advance(10_000); await again();
  assert.equal(r.count("only"), 3);
  r.last("only").ok(nodes("HaggaBasin", "n1")); await settle();
  assert.equal(r.store.s.items.length, 3);
});

test("after \"too many requests\" the nodes are left alone for a minute", async () => {
  const r = await opened();
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").status(429); await settle();
  r.advance(59_000); await r.store.ensureNodes(); await tick();
  assert.equal(r.count("only"), 1);
  r.advance(2_000); void r.store.ensureNodes(); await tick();
  assert.equal(r.count("only"), 2);
});

test("the read-ahead asks whether the OTHER map needs its nodes, not the open one", async () => {
  const r = await opened();
  const askedFor = [];
  r.store.setWantsNodes((about, map) => { askedFor.push(map ?? "open"); return map !== "DeepDesert"; });
  r.snap(); r.asked[0].ok(places("HaggaBasin", "n1")); await settle();
  r.last("only").ok(nodes("HaggaBasin", "n1")); await settle();
  const done = r.store.prefetch();
  await tick();
  r.last("apart", "DeepDesert").ok(places("DeepDesert", "d1")); await done;
  assert.equal(r.asked.filter((a) => a.map === "DeepDesert" && a.part === "only").length, 0);
  assert.ok(askedFor.includes("DeepDesert"), askedFor.join(" "));
});

test("filters: what another map will show when opened comes from its own saved filters", () => {
  const kept = new Map([["kynes.filter.v1.DeepDesert", JSON.stringify({ off: ["res-basalt"], opts: {}, open: [] })]]);
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: () => {} };
  assert.ok(filters.startOff(storage, "DeepDesert").has("res-basalt"));
  assert.ok(!filters.startOff(storage, "HaggaBasin").has("res-basalt"), "a map with nothing saved starts as the default view");
  assert.match(read("src/map/web/js/main.js"), /startOff\(/);
});
