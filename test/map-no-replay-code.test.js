// #156: the page has had no replay bar or position readout since the bottom bar change (#135). This keeps the code of them gone: nothing in a script names a scrub or the
// readout, the store has no way to replay, and the recorded history still does what the page uses it for (the trails of worms and storms, the clock of a breach).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createStore } from "../src/map/web/js/store.js";

const web = new URL("../src/map/web/", import.meta.url);
const scripts = readdirSync(new URL("js/", web)).filter((f) => f.endsWith(".js")).sort();
const read = (rel) => readFileSync(new URL(rel, web), "utf8").replace(/\r\n/g, "\n");

test("no script of the page mentions a scrub, a replay of the recording or the readout", () => {
  for (const f of scripts) {
    const text = read(`js/${f}`);
    assert.doesNotMatch(text, /scrub/i, `${f} mentions a scrub`);
    assert.doesNotMatch(text, /readout/i, `${f} mentions the readout`);
    assert.doesNotMatch(text, /breachMarks|setScrub|readoutText|framesAround|breachIndex/, `${f} holds a name of the replay code`);
  }
});

test("the store has no state or method for a replay, and the page no dead class", () => {
  const store = createStore({ fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) }), EventSourceImpl: class { addEventListener() {} close() {} }, now: () => 0 });
  assert.ok(!("scrub" in store.s), "no scrub state");
  for (const name of ["setScrub", "span", "breachMarks"]) assert.equal(store[name], undefined, `${name} is gone`);
  for (const name of ["drawable", "trail", "trailTimed", "followTrail", "breachAge", "livePos"]) assert.equal(typeof store[name], "function", `${name} stays`);
  assert.doesNotMatch(read("index.html"), /class="fit"/, "the zoom-fit button has no class that no rule styles");
});
