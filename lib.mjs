// Pure logic for the agent roster: names, roles, who writes, and the text agents read.

import { openSync, fstatSync, readSync, closeSync } from "node:fs";

export const POOL = [
  "Wren", "Kestrel", "Heron", "Plover", "Finch", "Lark", "Robin", "Swift",
  "Tern", "Merlin", "Osprey", "Raven", "Egret", "Ibis", "Crane", "Dunlin",
  "Martin", "Linnet", "Siskin", "Thrush", "Shrike", "Pipit", "Avocet", "Curlew",
  "Godwit", "Gannet", "Puffin", "Petrel", "Kite", "Harrier", "Hobby", "Owl",
  "Jay", "Rook", "Starling", "Warbler", "Bunting", "Dipper", "Nuthatch", "Oriole",
  "Sparrow", "Swallow", "Teal", "Wigeon", "Grebe", "Rail", "Sanderling", "Stilt",
];

const DEFAULT_BRANCHES = new Set(["main", "master"]);
const APPS = { "claude-code": "Claude Code", codex: "Codex", mcode: "MiniMax Code" };
const ROLE_MAX = 40;

/** A free name, starting at the address's slot so agents starting together rarely collide. */
export function pickName(address, taken) {
  const n = Number(String(address).replace(/\D/g, "")) || 0;
  for (let k = 0; k < POOL.length; k++) {
    const name = POOL[(n + k) % POOL.length];
    if (!taken.has(name)) return name;
  }
  return `${POOL[n % POOL.length]}-${n}`;
}

/** One line, no angle brackets (they'd break the <roster> block), at most 40 chars. */
export function cleanRole(text) {
  const line = String(text).replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  return line.length > ROLE_MAX ? line.slice(0, ROLE_MAX - 1) + "…" : line;
}

// The last JSONL record of `type` with a non-empty `field`, searched from the end.
function lastRecord(text, type, field) {
  const marker = `"type":"${type}"`;
  for (let i = text.lastIndexOf(marker); i !== -1; i = text.lastIndexOf(marker, i - 1)) {
    const start = text.lastIndexOf("\n", i) + 1;
    let stop = text.indexOf("\n", i);
    if (stop === -1) stop = text.length;
    try {
      const value = JSON.parse(text.slice(start, stop))[field];
      if (value) return value;
    } catch {}
    if (i === 0) break;
  }
  return null;
}

/** Claude Code's session title: the user's own name for it, else the one it generated. */
export function claudeTitle(transcript) {
  return lastRecord(transcript, "custom-title", "customTitle") ?? lastRecord(transcript, "ai-title", "aiTitle");
}

/** Codex's thread name for a session, from session_index.jsonl. */
export function codexTitle(index, sessionId) {
  let name = null;
  for (const line of index.split("\n")) {
    try {
      const r = JSON.parse(line);
      if (r.id === sessionId && r.thread_name) name = r.thread_name;
    } catch {}
  }
  return name;
}

export function fallbackRole(cwd, branch) {
  const folder = String(cwd).split(/[\\/]/).filter(Boolean).pop() ?? "";
  return branch && !DEFAULT_BRANCHES.has(branch) ? `${folder} › ${branch}` : folder;
}

/** The display name of an agent hc reports, or null for anything that isn't one. */
export function appName(agent) {
  return APPS[agent] ?? null;
}

/** A Codex session's terminal. Codex strips HC_TERMINAL_ID and runs hooks from a shared daemon, so the hook can't
 *  ask the environment or its parent processes (see terminalFor). The terminal already holding the session wins; else the one whose
 *  title Codex set to the session's thread name ("<thread> | <folder>", maybe behind a spinner), if only one is. */
export function codexTerminal(terminals, sessionId, threadName) {
  const held = terminals.find((t) => t.session && t.session === sessionId);
  if (held) return held.address;
  if (!threadName) return null;
  const thread = (title) => String(title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").split(" | ")[0];
  const titled = terminals.filter((t) => thread(t.title) === threadName);
  return titled.length === 1 ? titled[0].address : null;
}

/** The hook's terminal. Claude Code: HC_TERMINAL_ID. Codex and MiniMax: never that. Codex's shared hook daemon
 *  carries the HC_TERMINAL_ID of whichever terminal started it, and MiniMax passes none; `lookup` finds it instead. */
export function terminalFor(agent, envTerminal, lookup) {
  return agent === "codex" || agent === "minimax" ? lookup() : envTerminal ?? null;
}

/** The terminal whose shell is the nearest of `ancestors` (pids, nearest first), or null. For MiniMax, which runs
 *  each session's hooks from that session's own process inside its terminal (Codex does not: see codexTerminal). */
export function terminalFromAncestors(ancestors, terminals) {
  for (const pid of ancestors) {
    const hit = terminals.find((t) => t.pid === pid);
    if (hit) return hit.address;
  }
  return null;
}

/** The session title in MiniMax's terminal title, "<status> | <title> | MCode", or null. */
export function minimaxTitle(title) {
  const parts = String(title ?? "").split(" | ");
  return parts.length >= 3 && parts.at(-1) === "MCode" ? parts.slice(1, -1).join(" | ") : null;
}

/** Whether this hook call may set the terminal's labels, and whether it claims the terminal for its session.
 *  The last session to start or take a prompt owns the terminal: that covers /clear (a new session id) and takes it
 *  back from a nested `claude -p`/`codex exec` on the real agent's next prompt. A Stop only counts from the owner. */
export function shouldWrite(input, recordedSession) {
  if (input.agent_id) return { write: false, claim: false };
  if (input.event !== "Stop" || !recordedSession) return { write: true, claim: true };
  return { write: input.session_id === recordedSession, claim: false };
}

/** The role to record: the agent's title, else the role it already has, else the folder. Never empty. */
export function chooseRole(title, existing, fallback) {
  return cleanRole(title ?? "") || existing || cleanRole(fallback);
}

/** The last `bytes` of a file as text ("" if unreadable): transcripts reach 100+ MB, and titles recur near the end. */
export function readTail(path, bytes) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The roster text. Every name and role is cleaned here, since other terminals' labels can hold anything. */
export function formatRoster(self, others, user) {
  const c = (v) => cleanRole(v ?? "");
  self = { ...self, name: c(self.name), role: c(self.role) };
  others = others.map((o) => ({ ...o, name: c(o.name), role: c(o.role) }));
  const lines = [
    "<roster>",
    `You are ${self.name} (${self.address}, ${self.app}), working on: ${self.role}. The user is ${c(user) || "the user"}.`,
  ];
  if (others.length) {
    lines.push("Other agents on this computer:");
    for (const o of others) lines.push(`- ${o.name} (${o.address}, ${o.app}, ${o.status}): ${o.role}`);
  } else {
    lines.push("No other agents are running on this computer.");
  }
  lines.push('Refer to agents by name. To message one: hc send <address> "<text>", starting with who you are.', "</roster>");
  return lines.join("\n");
}
