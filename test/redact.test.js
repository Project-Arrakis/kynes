import assert from "node:assert/strict";
import { test } from "node:test";
import { redactSecrets } from "../src/redact.js";

test("redactSecrets removes nested credential-like keys", () => {
  const redacted = redactSecrets({ ok: true, token: "abc", nested: { apiKey: "def", status: "running" } });
  assert.deepEqual(redacted, { ok: true, token: "[REDACTED]", nested: { apiKey: "[REDACTED]", status: "running" } });
});

test("redactSecrets removes personal and game identity keys", () => {
  const redacted = redactSecrets({
    contactEmail: "operator@example.com",
    playerSteamId: "76561198000000000",
    profile: { firstName: "Jane", fullName: "Jane Doe", serviceName: "server-gateway" }
  });
  assert.deepEqual(redacted, {
    contactEmail: "[REDACTED]",
    playerSteamId: "[REDACTED]",
    profile: { firstName: "[REDACTED]", fullName: "[REDACTED]", serviceName: "server-gateway" }
  });
});

test("redactSecrets removes sensitive values from free text, including Console API keys", () => {
  const out = redactSecrets({
    message: "Authorization: Bearer abc.def steam=76561198000000000 key dak_0123abcd_SecretPart token=shh owner=operator@example.com",
    note: "serviceName=server-gateway"
  });
  assert.doesNotMatch(out.message, /abc\.def|76561198000000000|dak_0123abcd_SecretPart|shh|operator@example\.com/);
  assert.match(out.message, /\[REDACTED\]/);
  assert.equal(out.note, "serviceName=server-gateway");
});

test("redactSecrets survives circular structures and keeps a Map a Map", () => {
  const a = { name: "x" };
  a.self = a;
  assert.equal(redactSecrets(a).self, "[Circular]");
  const m = redactSecrets(new Map([["token", "t"], ["ok", "fine"]]));
  assert.ok(m instanceof Map);
  assert.equal(m.get("token"), "[REDACTED]");
  assert.equal(m.get("ok"), "fine");
});

test("redactSecrets leaves non-object values alone", () => {
  assert.equal(redactSecrets(42), 42);
  assert.equal(redactSecrets(null), null);
  assert.deepEqual(redactSecrets(["a", { password: "p" }]), ["a", { password: "[REDACTED]" }]);
});
