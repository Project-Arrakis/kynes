// Records the store's answers for a fixed feed and Console, so a later version can be checked against what an earlier one answered (#273, the setting off must be byte for byte).
// The constructors are given by the caller: the version under test, or an earlier one (scripts/record-resource-answers.mjs loads them from another checkout).
// To make test/fixtures/resource-answers-0.4.2.json again from the tag: `git archive v0.4.2 src | tar -x -C <empty directory>`, then
// `node scripts/record-resource-answers.mjs --src <that directory> --out test/fixtures/resource-answers-0.4.2.json --label "v0.4.2 (f7ec52a)"`.
// What it covers: the first load only (every look at one fixed moment, a feed that answers, or one that is down) -- not the freshness cadences, the stale path or a refresh.
const T0 = 1_796_618_507_000;
const ore = (id, x = 20, y = 20, sp = 0) => ({ i: id, t: "ore", s: "IronOre", x, y, z: 0, sp });
const flora = (id, x, y) => ({ i: id, t: "flora", s: "Saguaro", x, y, z: 0, sp: 0 });
const LISTS = {
  untagged: [ore("u1"), ore("u2", 40, 40, 1), flora("p1", 5000, 5000), flora("p2", 6000, 6000)],
  tagged: { 1: [ore("a1"), flora("pa", 7000, 7000)], 37: [ore("b1"), ore("b2", 50, 50)] }
};
const consoleRows = [
  { id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 },
  { id: "c2", type: "flora", subtype: "Saguaro", x: 11, y: 11 },
  { id: "c3", type: "poi", subtype: "Cave", name: "Cave", x: 100, y: 100 }
];
const spiceRows = [
  { id: "a1", type: "spice_active", subtype: "large", x: 1, y: 1, partition_id: 1 },
  { id: "a2", type: "spice_active", subtype: "large", x: 2, y: 2, partition_id: 37 }
];

export const OPTION_SETS = [
  {}, { plants: "area" }, { partition: 1, untagged: true }, { partition: 37, untagged: false, multi: true },
  { partition: 1, untagged: false, multi: true }, { plants: "area", partition: 37, untagged: false, multi: true }
];

export async function recordAnswers({ createStaticStore, createResourceSource, feedMode }) {
  // feedMode: "plain" (the feed's plain list) or "down" (no feed answer at all)
  const asks = [];
  const feed = {
    getJsonConditional: async (path, query) => {
      asks.push({ path, query: { ...query } });
      if (feedMode === "down") throw Object.assign(new Error("down"), { status: 503, route: path });
      return { body: { map: query.map, rows: LISTS.untagged, complete: true, omitted: 0 }, etag: '"v1"' };
    }
  };
  const resources = createResourceSource({ client: feed, now: () => T0, log: () => {} });
  const client = { getJson: async (path) => (path === "/api/map/poi" ? { rows: consoleRows } : { rows: spiceRows }) };
  const store = createStaticStore({ client, publicTypes: new Set(["ore", "flora", "poi", "spice_active"]), now: () => T0, resources });
  const answers = [];
  for (const opts of OPTION_SETS) answers.push({ opts, answer: await store.get("HaggaBasin", opts) });
  const plants = await store.plants("HaggaBasin", { partition: 1, untagged: true });
  return { asks, answers, plants: plants ? { tag: plants.tag, count: plants.count } : null, states: store.resourceStates().HaggaBasin };
}
