import { test } from "node:test";
import assert from "node:assert/strict";
import { addHooks, removeHooks } from "./install.mjs";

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
