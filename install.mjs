// Adds the roster hook to Codex's ~/.codex/hooks.json or MiniMax Code's ~/.minimax/hooks.json, or takes it out with
// --uninstall. Keeps every other entry.
// Usage: node install.mjs [--agent codex|minimax] [--uninstall] [--file <path>] [--user <what agents call you>]

import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const EVENTS = ["SessionStart", "UserPromptSubmit", "Stop"];
const ours = (entry) => entry.hooks?.some((h) => /agent-roster[\\/]roster\.mjs/.test(String(h.command)));

export function removeHooks(config) {
  for (const event of EVENTS) {
    const kept = (config.hooks?.[event] ?? []).filter((e) => !ours(e));
    if (kept.length) config.hooks[event] = kept;
    else if (config.hooks) delete config.hooks[event];
  }
  return config;
}

/** The hook command for one event. Codex runs hook commands with `pwsh -NoProfile -Command`, where a quoted program
 *  needs the `&` call operator; MiniMax runs them in cmd.exe or sh, where `node` on PATH is enough. */
export function commandFor(agent, script, user, node = process.execPath) {
  const who = user ? ` --user "${user.replace(/"/g, "")}"` : "";
  const run = agent === "codex" ? `& "${node}"` : "node";
  return (event) => `${run} "${script}" ${event} --agent ${agent}${who}`;
}

export function addHooks(config, command) {
  removeHooks(config);
  config.hooks ??= {};
  for (const event of EVENTS)
    (config.hooks[event] ??= []).push({ hooks: [{ type: "command", command: command(event), timeout: 10 }] });
  return config;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : null; };
  const agent = arg("--agent") ?? "codex";
  if (!["codex", "minimax"].includes(agent)) throw new Error(`--agent must be codex or minimax, not ${agent}`);
  const file = arg("--file") ?? join(homedir(), agent === "codex" ? ".codex" : ".minimax", "hooks.json");
  const script = join(fileURLToPath(new URL(".", import.meta.url)), "roster.mjs");
  // MiniMax runs no hook from its user file unless the file says "enabled": true.
  const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : agent === "minimax" ? { enabled: true, hooks: {} } : { hooks: {} };
  const out = process.argv.includes("--uninstall") ? removeHooks(config) : addHooks(config, commandFor(agent, script, arg("--user")));
  writeFileSync(file + ".tmp", JSON.stringify(out, null, 2) + "\n");
  renameSync(file + ".tmp", file);
  console.log(`${process.argv.includes("--uninstall") ? "Removed from" : "Added to"} ${file}`);
}
