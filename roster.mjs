// Agent roster hook, run by Claude Code, Codex and MiniMax Code:
// `node roster.mjs <SessionStart|UserPromptSubmit|Stop> [--agent claude|codex|minimax]`,
// with the hook's JSON on stdin. Names this terminal's agent, keeps its role current, titles its herdr-app pane, and
// (on SessionStart and UserPromptSubmit) prints who else is running as added context. Any failure: no output, exit 0.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pickName, claudeTitle, codexTitle, fallbackRole, appName, shouldWrite, formatRoster, chooseRole, readTail, codexTerminal, terminalFor, terminalFromAncestors, minimaxTitle } from "./lib.mjs";

const SELF_APP = { claude: "Claude Code", codex: "Codex", minimax: "MiniMax Code" };

function run(cmd, args) {
  return new Promise((resolve) =>
    execFile(cmd, args, { timeout: 2000, windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout) => resolve(err ? null : stdout)));
}

async function json(cmd, args) {
  const out = await run(cmd, args);
  try { return out ? JSON.parse(out) : null; } catch { return null; }
}

async function stdin() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

/** This process's ancestor pids, nearest first. */
async function ancestors() {
  const table = process.platform === "win32"
    ? await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | % { \"$($_.ProcessId) $($_.ParentProcessId)\" }"])
    : await run("ps", ["-A", "-o", "pid=,ppid="]);
  const parent = new Map((table ?? "").trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number)));
  const chain = [];
  for (let pid = parent.get(process.pid); pid && chain.length < 32 && !chain.includes(pid); pid = parent.get(pid)) chain.push(pid);
  return chain;
}

const addressNumber = (a) => Number(String(a).replace(/\D/g, "")) || 0;

const codexIndex = () => join(process.env.CODEX_HOME || join(homedir(), ".codex"), "session_index.jsonl");

const TAIL_BYTES = 4 << 20; // titles recur through a transcript; the end holds the latest one

async function role(agent, input, cwd, existing) {
  let title = null;
  if (agent === "minimax") {
    title = minimaxTitle(input.terminalTitle);
  } else if (agent === "codex" && input.session_id) {
    title = codexTitle(await readFile(codexIndex(), "utf8").catch(() => ""), input.session_id);
  } else if (input.transcript_path) {
    title = claudeTitle(readTail(input.transcript_path, TAIL_BYTES));
  }
  if (title || existing) return chooseRole(title, existing, "");
  return chooseRole(null, null, fallbackRole(cwd, (await run("git", ["-C", cwd, "branch", "--show-current"]))?.trim() || null));
}

async function renamePane(terminal, title) {
  const app = await json("herdr-app", ["ls"]);
  for (const space of app?.spaces ?? [])
    for (const tab of space.tabs ?? [])
      for (const t of tab.terminals ?? [])
        if (t.terminal === terminal && t.pane) // ls has no pane name to compare with; a repeat rename is harmless
          await run("herdr-app", ["do", "pane.rename", "--pane", t.pane, "--name", title]);
}

async function main() {
  const event = process.argv[2];
  const flag = process.argv.indexOf("--agent");
  const agent = flag > 0 ? process.argv[flag + 1] : "claude";
  const userFlag = process.argv.indexOf("--user");
  const user = userFlag > 0 ? process.argv[userFlag + 1] : process.env.AGENT_ROSTER_USER;
  if (!event || (!process.env.HC_TERMINAL_ID && agent === "claude")) return;
  const input = { ...JSON.parse(await stdin()), event };

  const ls = await json("hc", ["ls", "--json"]);
  if (!ls) return;
  const agents = (ls.terminals ?? []).filter((t) => t.state === "live" && appName(t.agent));
  const details = new Map(await Promise.all(agents.map(async (t) => [t.address, await json("hc", ["get", t.address, "--json"])])));
  // Before a Codex session has a thread name, no terminal is known yet.
  const codexIndexText = agent === "codex" ? await readFile(codexIndex(), "utf8").catch(() => "") : "";
  // MiniMax runs each session's hooks from that session's own process, a child of its terminal's shell.
  const mcodeShells = agents.filter((t) => t.agent === "mcode").map((t) => ({ address: t.address, pid: details.get(t.address)?.pid }));
  const terminal = agent === "minimax"
    ? terminalFromAncestors(mcodeShells.length ? await ancestors() : [], mcodeShells)
    : terminalFor(agent, process.env.HC_TERMINAL_ID, () => codexTerminal(
      agents.filter((t) => t.agent === "codex").map((t) => ({ address: t.address, title: details.get(t.address)?.title,
        session: details.get(t.address)?.labels?.["roster.session"] })),
      input.session_id, codexTitle(codexIndexText, input.session_id)));
  if (!terminal) return;
  const me = details.get(terminal) ?? (await json("hc", ["get", terminal, "--json"]));
  if (!me) return;
  const labels = me.labels ?? {};
  input.terminalTitle = me.title;
  const others = agents.filter((t) => t.address !== terminal).map((t) => {
    const l = details.get(t.address)?.labels ?? {};
    return { name: l["roster.name"] ?? "unnamed", address: t.address, app: appName(t.agent), status: t.status ?? "unknown",
      role: l["roster.role"] ?? fallbackRole(t.cwd ?? "", null) };
  });

  // Keep the name unless a lower address already holds it (two agents that started together).
  const clash = (n) => others.some((o) => o.name === n && addressNumber(o.address) < addressNumber(terminal));
  let name = labels["roster.name"];
  if (!name || clash(name)) name = pickName(terminal, new Set(others.map((o) => o.name)));

  const cwd = input.cwd || me.cwd || process.cwd();
  const { write, claim } = shouldWrite(input, labels["roster.session"] ?? null);
  const self = { name, address: terminal, app: SELF_APP[agent] ?? agent, role: labels["roster.role"] ?? fallbackRole(cwd, null) };

  if (write) {
    self.role = await role(agent, input, cwd, labels["roster.role"]);
    const set = { "roster.name": name, "roster.role": self.role };
    if (claim && input.session_id) set["roster.session"] = input.session_id;
    const changed = Object.entries(set).filter(([k, v]) => labels[k] !== v).map(([k, v]) => `${k}=${v}`);
    if (changed.length) await run("hc", ["label", terminal, ...changed]);
    await renamePane(terminal, `${name} · ${self.role}`);
  }

  if (event === "SessionStart" || event === "UserPromptSubmit")
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: formatRoster(self, others, user) } }));
}

main().catch(() => {}).finally(() => { process.exitCode = 0; });
