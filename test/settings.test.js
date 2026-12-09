import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resolveSettings, SETTING_NAMES, NEW_PREFIX, OLD_PREFIX } from "../src/map/env.js";
import { loadMapConfig } from "../src/map/config.js";
import { createSecretReader } from "../src/map/secretFile.js";

const KEY = "dak_00000000_fake";
function keyFile() {
  const dir = mkdtempSync(join(tmpdir(), "kynes-set-"));
  const key = join(dir, "key");
  writeFileSync(key, `${KEY}\n`);
  return key;
}

test("settings: a setting given only under its old MENTAT_MAP_ name is used and reported as deprecated", () => {
  const key = keyFile();
  const c = loadMapConfig({ MENTAT_MAP_CONSOLE_URL: "http://127.0.0.1:8088", MENTAT_MAP_API_KEY_FILE: key, MENTAT_MAP_PORT: "4321", MENTAT_MAP_PUBLIC_KINDS: "worm,storm" });
  assert.equal(c.port, 4321);
  assert.deepEqual(c.publicKinds, ["worm", "storm"]);
  assert.equal(c.apiKey, KEY);
  assert.deepEqual([...c.deprecatedSettings].sort(), ["MENTAT_MAP_API_KEY_FILE", "MENTAT_MAP_CONSOLE_URL", "MENTAT_MAP_PORT", "MENTAT_MAP_PUBLIC_KINDS"]);
});

test("settings: the new KYNES_ name wins when both are set, and an empty new value counts as not given", () => {
  const key = keyFile();
  const base = { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: key };
  const both = loadMapConfig({ ...base, MENTAT_MAP_PORT: "1111", KYNES_PORT: "2222" });
  assert.equal(both.port, 2222);
  assert.deepEqual(both.shadowedSettings, ["MENTAT_MAP_PORT"]);
  assert.deepEqual(both.deprecatedSettings, []);
  const empty = loadMapConfig({ ...base, MENTAT_MAP_PORT: "1111", KYNES_PORT: "" });
  assert.equal(empty.port, 1111);
  const none = loadMapConfig(base);
  assert.equal(none.port, 3102);
  assert.deepEqual(none.deprecatedSettings, []);
});

test("settings: the old and the new names give the same configuration", () => {
  const key = keyFile();
  const oldEnv = {}; const newEnv = {};
  const values = { CONSOLE_URL: "http://127.0.0.1:8088", API_KEY_FILE: key, HOST: "0.0.0.0", PORT: "3300", PUBLIC_KINDS: "worm", PUBLIC_TYPES: "spice,ore", CLIENT_IP_HEADER: "cf-connecting-ip", CLIENT_IP_HEADER_OVERWRITTEN: "1", PUSH_HZ: "3", MAX_VIEWERS: "50", MAX_VIEWERS_PER_IP: "2", MAX_OBJECTS: "900", STORM_RADIUS_UU: "50000", WORM_RING_UU: "15000", DD_LAYOUT: "6", HOME_URL: "https://example.org/", ASSETS_DIR: "/srv/assets" };
  for (const [k, v] of Object.entries(values)) { oldEnv[OLD_PREFIX + k] = v; newEnv[NEW_PREFIX + k] = v; }
  const a = loadMapConfig(oldEnv);
  const b = loadMapConfig(newEnv);
  const strip = ({ deprecatedSettings, shadowedSettings, ...rest }) => rest; // eslint-disable-line no-unused-vars
  assert.deepEqual(strip(a), strip(b));
  assert.equal(a.deprecatedSettings.length, Object.keys(values).length);
  assert.equal(b.deprecatedSettings.length, 0);
});

test("settings: the age identity names work in both spellings", () => {
  const deps = { statSync: () => ({ isFile: () => true, mode: 0o100400 }), realpathSync: (p) => p, execFileSync: () => `${KEY}\n` };
  for (const prefix of [OLD_PREFIX, NEW_PREFIX]) {
    const read = createSecretReader({ [`${prefix}AGE_IDENTITY_FILE`]: "/x/id/identity", [`${prefix}AGE_BIN`]: "/usr/bin/age" }, deps);
    assert.equal(read("/etc/k/api.key.age"), `${KEY}\n`);
  }
});

test("settings: resolveSettings does not touch the input and ignores unrelated names", () => {
  const input = { MENTAT_MAP_PORT: "1", MENTAT_MAP_NOT_A_SETTING: "x", OTHER: "y" };
  const { env, deprecated } = resolveSettings(input);
  assert.equal(env.KYNES_PORT, "1");
  assert.equal(env.KYNES_NOT_A_SETTING, undefined);
  assert.equal(input.KYNES_PORT, undefined);
  assert.deepEqual(deprecated, ["MENTAT_MAP_PORT"]);
});

test("settings: .env.example lists every setting the code knows, and the code reads nothing else", () => {
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  const listed = new Set([...example.matchAll(/^#?\s*(KYNES_[A-Z_]+)=/gm)].map((m) => m[1]));
  for (const name of SETTING_NAMES) assert.ok(listed.has(NEW_PREFIX + name), `.env.example is missing ${NEW_PREFIX}${name}`);
  for (const name of listed) assert.ok(SETTING_NAMES.includes(name.slice(NEW_PREFIX.length)), `.env.example lists an unknown setting ${name}`);
  // every KYNES_ name used in the source is a known setting
  const dir = new URL("../src/map/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    for (const m of readFileSync(new URL(file, dir), "utf8").matchAll(/\bKYNES_[A-Z_]+\b/g)) {
      if (m[0] === "KYNES_") continue;
      assert.ok(SETTING_NAMES.includes(m[0].slice(NEW_PREFIX.length)), `${file} uses an unknown setting ${m[0]}`);
    }
  }
});

test("settings: a blank (spaces only) value counts as not given, like an empty one", () => {
  const { env, deprecated, shadowed } = resolveSettings({ KYNES_PORT: "   ", MENTAT_MAP_PORT: "1234", MENTAT_MAP_HOST: "   " });
  assert.equal(env.KYNES_PORT, "1234");
  assert.deepEqual(deprecated, ["MENTAT_MAP_PORT"]);
  assert.deepEqual(shadowed, []);
  assert.equal(env.KYNES_HOST, undefined);
});

test("settings: KYNES_STATIC_RATE defaults to 600 and takes a whole number from 10 to 100000", () => {
  const base = { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: keyFile() };
  assert.equal(loadMapConfig(base).staticRate, 600);
  for (const [raw, want] of [["10", 10], ["600", 600], [" 1200 ", 1200], ["100000", 100000]]) {
    assert.equal(loadMapConfig({ ...base, KYNES_STATIC_RATE: raw }).staticRate, want, raw);
  }
});

test("settings: KYNES_STATIC_RATE cannot be turned off; 0, off, words, leading zeros and out-of-range values stop the start", () => {
  const base = { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: keyFile() };
  for (const bad of ["0", "off", "abc", "5", "9", "100001", "-1", "1.5", "1e3", "0x20", "0600", "00010", "+600", "600 requests", "unlimited", "false", "NaN", "Infinity", "99999999999"]) {
    assert.throws(() => loadMapConfig({ ...base, KYNES_STATIC_RATE: bad }), /KYNES_STATIC_RATE must be a whole number from 10 to 100000/, JSON.stringify(bad));
  }
});

test("settings: a blank KYNES_STATIC_RATE counts as not given, like every other setting: the default, or the old name's value", () => {
  const base = { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: keyFile() };
  for (const blank of ["", "   "]) {
    assert.equal(loadMapConfig({ ...base, KYNES_STATIC_RATE: blank }).staticRate, 600, "blank is the default, never unlimited");
    assert.equal(loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "700", KYNES_STATIC_RATE: blank }).staticRate, 700);
    assert.throws(() => loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "off", KYNES_STATIC_RATE: blank }), /MENTAT_MAP_STATIC_RATE must be a whole number/);
  }
});

test("settings: the old MENTAT_MAP_STATIC_RATE name works, the new name wins, and an error names the setting that was written", () => {
  const base = { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: keyFile() };
  const old = loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "1500" });
  assert.equal(old.staticRate, 1500);
  assert.deepEqual(old.deprecatedSettings, ["MENTAT_MAP_STATIC_RATE"]);
  const both = loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "1500", KYNES_STATIC_RATE: "300" });
  assert.equal(both.staticRate, 300);
  assert.deepEqual(both.shadowedSettings, ["MENTAT_MAP_STATIC_RATE"]);
  // a bad old value is a start error too, under the old name: the alias is no way around the check
  assert.throws(() => loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "off" }), /MENTAT_MAP_STATIC_RATE must be a whole number/);
  assert.throws(() => loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "5" }), (e) => !/KYNES_STATIC_RATE/.test(e.message));
  // when the new name is given, it is the one that is read and the one that is named
  assert.throws(() => loadMapConfig({ ...base, MENTAT_MAP_STATIC_RATE: "700", KYNES_STATIC_RATE: "0" }), /^(?!.*MENTAT).*KYNES_STATIC_RATE must be a whole number/);
});
