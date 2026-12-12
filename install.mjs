// Adds the roster hook to Codex's ~/.codex/hooks.json, or takes it out with --uninstall. Keeps every other entry.
// Usage: node install.mjs [--uninstall] [--file <path>] [--user <what agents call you>]

import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const EVENTS = ["SessionStart", "UserPromptSubmit", "Stop"];
const MARK = "agent-roster\\roster.mjs";
const ours = (entry) => entry.hooks?.some((h) => String(h.command).includes(MARK));

export function removeHooks(config) {
  for (const event of EVENTS) {
    const kept = (config.hooks?.[event] ?? []).filter((e) => !ours(e));
    if (kept.length) config.hooks[event] = kept;
    else if (config.hooks) delete config.hooks[event];
  }
  return config;
}

export function addHooks(config, command) {
  removeHooks(config);
  config.hooks ??= {};
  for (const event of EVENTS)
    (config.hooks[event] ??= []).push({ hooks: [{ type: "command", command: command(event), timeout: 5 }] });
  return config;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--file");
  const file = at > 0 ? process.argv[at + 1] : join(homedir(), ".codex", "hooks.json");
  const script = join(fileURLToPath(new URL(".", import.meta.url)), "roster.mjs");
  // Codex runs hook commands with `pwsh -NoProfile -Command` and strips HC_TERMINAL_ID, so the command hands the
  // hook the pids above it (at most 12), from which it finds its terminal.
  const pids = "$env:ROSTER_PIDS = (& { $p = (Get-Process -Id $PID).Parent; for ($i = 0; $p -and $i -lt 12; $i++) { $p.Id; $p = $p.Parent } }) -join ','; ";
  const u = process.argv.indexOf("--user");
  const user = u > 0 ? ` --user "${process.argv[u + 1].replace(/"/g, "")}"` : "";
  const command = (event) => `${pids}& "${process.execPath}" "${script}" ${event} --agent codex${user}`;
  const config = JSON.parse(readFileSync(file, "utf8"));
  const out = process.argv.includes("--uninstall") ? removeHooks(config) : addHooks(config, command);
  writeFileSync(file + ".tmp", JSON.stringify(out, null, 2) + "\n");
  renameSync(file + ".tmp", file);
  console.log(`${process.argv.includes("--uninstall") ? "Removed from" : "Added to"} ${file}`);
}
