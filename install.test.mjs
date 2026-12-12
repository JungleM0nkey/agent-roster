import { test } from "node:test";
import assert from "node:assert/strict";
import { addHooks, removeHooks, commandFor } from "./install.mjs";

const original = {
  description: "existing",
  hooks: {
    PostToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "other.ps1 record", timeout: 3 }] }],
    SessionStart: [{ hooks: [{ type: "command", command: "herdr-agent-state.ps1 session", timeout: 10 }] }],
  },
};
const command = (event) => `& "node.exe" "C:\\x\\agent-roster\\roster.mjs" ${event} --agent codex`;

test("addHooks keeps existing entries and adds one per event", () => {
  const out = addHooks(structuredClone(original), command);
  assert.equal(out.description, "existing");
  assert.deepEqual(out.hooks.PostToolUse, original.hooks.PostToolUse);
  assert.equal(out.hooks.SessionStart.length, 2);
  assert.deepEqual(out.hooks.SessionStart[0], original.hooks.SessionStart[0]);
  for (const event of ["SessionStart", "UserPromptSubmit", "Stop"])
    assert.equal(out.hooks[event].at(-1).hooks[0].command, command(event));
});

test("addHooks twice adds nothing more", () => {
  const once = addHooks(structuredClone(original), command);
  assert.deepEqual(addHooks(structuredClone(once), command), once);
});

test("removeHooks restores the original exactly", () => {
  const added = addHooks(structuredClone(original), command);
  assert.deepEqual(removeHooks(added), original);
});

test("MiniMax's user hooks file keeps enabled and other entries, and uninstalls cleanly", () => {
  const mm = { enabled: true, hooks: { PreToolUse: [{ matcher: "bash", hooks: [{ type: "command", command: "x" }] }] } };
  const cmd = (event) => `node "C:/x/agent-roster/roster.mjs" ${event} --agent minimax`;
  const out = addHooks(structuredClone(mm), cmd);
  assert.equal(out.enabled, true);
  assert.equal(out.hooks.Stop[0].hooks[0].command, cmd("Stop"));
  assert.deepEqual(addHooks(structuredClone(out), cmd), out);
  assert.deepEqual(removeHooks(out), mm);
});

test("commandFor: Codex runs hooks in pwsh (needs &), MiniMax in its shell with node on PATH", () => {
  assert.equal(commandFor("codex", "C:/r/roster.mjs", "m0nkey", "C:/n/node.exe")("Stop"),
    '& "C:/n/node.exe" "C:/r/roster.mjs" Stop --agent codex --user "m0nkey"');
  assert.equal(commandFor("minimax", "C:/r/roster.mjs", null, "C:/n/node.exe")("SessionStart"),
    'node "C:/r/roster.mjs" SessionStart --agent minimax');
  assert.equal(commandFor("minimax", "C:/r/roster.mjs", 'a"b', "x")("Stop"), 'node "C:/r/roster.mjs" Stop --agent minimax --user "ab"');
});
