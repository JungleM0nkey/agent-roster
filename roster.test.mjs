import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./roster.mjs", import.meta.url));

test("outside herdr-core the hook prints nothing and succeeds", () => {
  const env = { ...process.env };
  delete env.HC_TERMINAL_ID;
  const r = spawnSync(process.execPath, [script, "UserPromptSubmit"], { input: "{}", env, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("a terminal hc doesn't know prints nothing and succeeds", () => {
  const env = { ...process.env, HC_TERMINAL_ID: "t999999" };
  const r = spawnSync(process.execPath, [script, "UserPromptSubmit"], { input: '{"session_id":"x"}', env, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("bad stdin prints nothing and succeeds", () => {
  const env = { ...process.env, HC_TERMINAL_ID: "t999999" };
  const r = spawnSync(process.execPath, [script, "SessionStart"], { input: "not json", env, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});
