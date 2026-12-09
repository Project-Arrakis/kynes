import assert from "node:assert/strict";
import { test } from "node:test";
import { logError, logInfo } from "../src/logger.js";

test("logInfo emits structured redacted JSON", () => {
  const lines = [];
  logInfo("security.test", {
    token: "secret-token",
    contactEmail: "operator@example.com",
    nested: {
      authorization: "Bearer secret"
    }
  }, (line) => lines.push(line));

  const entry = JSON.parse(lines[0]);
  assert.equal(entry.level, "info");
  assert.equal(entry.event, "security.test");
  assert.equal(entry.fields.token, "[REDACTED]");
  assert.equal(entry.fields.contactEmail, "[REDACTED]");
  assert.equal(entry.fields.nested.authorization, "[REDACTED]");
  assert.doesNotMatch(lines[0], /secret-token|operator@example\.com|Bearer secret/);
});

test("logError emits bounded error details without bodies", () => {
  const lines = [];
  const error = new Error("Authorization: Bearer abc.def");
  error.status = 503;
  error.route = "status";
  error.body = { token: "response-token" };

  logError("map.test_failed", error, {
    apiToken: "api-secret"
  }, (line) => lines.push(line));

  const entry = JSON.parse(lines[0]);
  assert.equal(entry.level, "error");
  assert.equal(entry.event, "map.test_failed");
  assert.equal(entry.fields.apiToken, "[REDACTED]");
  assert.equal(entry.fields.error.name, "Error");
  assert.equal(entry.fields.error.status, 503);
  assert.equal(entry.fields.error.route, "status");
  assert.match(entry.fields.error.message, /\[REDACTED\]/);
  assert.equal("body" in entry.fields.error, false);
  assert.doesNotMatch(lines[0], /abc\.def|response-token|api-secret/);
});

test("logWarn writes a warn-level redacted line", async () => {
  const { logWarn } = await import("../src/logger.js");
  const lines = [];
  logWarn("map.notice", { password: "hunter2", note: "fine" }, (line) => lines.push(line));
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.level, "warn");
  assert.equal(entry.fields.password, "[REDACTED]");
  assert.equal(entry.fields.note, "fine");
});
