# Agent Roster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Claude Code and Codex agent under herdr-core gets a bird name and a role, its herdr-app pane shows `Name · role`, and before every prompt it is told who it is, that the user is m0nkey, and who else is running.

**Architecture:** One Node script, `roster.mjs`, run as a command hook by both agents. Pure logic in `lib.mjs` (tested); `roster.mjs` does the I/O: reads the hook's stdin JSON, reads/writes hc labels, renames the pane through `herdr-app do`, prints the roster as added context. A Claude Code plugin wires it for Claude; `install.mjs` wires it into `~/.codex/hooks.json` for Codex.

**Tech Stack:** Node 24, ES modules, no dependencies, `node --test`. CLIs: `hc` (herdr-core), `herdr-app`, `git`.

**Spec:** `C:\Users\ilya9\.claude\mods\agent-roster\docs\superpowers\specs\2026-12-12-agent-roster-design.md`

## Global Constraints

- Folder: `C:\Users\ilya9\.claude\mods\agent-roster\` (the only copy). Local only: no git remote. `.gitignore` lists runtime data.
- No dependencies; Node 18+ syntax is enough.
- Any failure (no `HC_TERMINAL_ID`, `hc` missing, herdr-app closed, unreadable transcript): print nothing, exit 0. Never block a prompt.
- Whole hook under ~500 ms with 10 agents.
- The user is called **m0nkey** in the roster.
- Labels: `roster.name`, `roster.role`, `roster.session` on the agent's own terminal.
- Pane title: `` `${name} · ${role}` ``. Tabs are never renamed.
- This computer's core only (`hc ls` without machines).
- Hook output: `{"hookSpecificOutput":{"hookEventName":"<event>","additionalContext":"<text>"}}` on stdout for `SessionStart` and `UserPromptSubmit`; nothing for `Stop`.

## Review Focus

1. Not under herdr-core (`HC_TERMINAL_ID` unset) or `hc`/`herdr-app` failing → no output, exit 0 (Task 2 test).
2. A long transcript whose only title is near the top, or no title yet → role is still the title, or the folder fallback (Task 1 tests).
3. A title with newlines, `<`/`>`, or 200 characters → one line, no angle brackets, ≤ 40 chars, so it can't break the `<roster>` block in other agents' context (Task 1 test).
4. Two live agents whose addresses map to the same pool slot → the second gets the next free name (Task 1 test).
5. A subagent's hook call (`agent_id` in input), or another session's prompt in the same terminal → writes nothing (Task 1 test of `shouldWrite`).

---

### Task 1: Pure logic (`lib.mjs`)

**Files:**
- Create: `lib.mjs`
- Test: `lib.test.mjs`

**Interfaces:**
- Produces:
  - `POOL: string[]` — 48 short distinct bird names, first three `Wren`, `Kestrel`, `Heron`.
  - `pickName(address: string, taken: Set<string>): string` — start at `POOL[n % POOL.length]` (`n` = digits in the address, `t9` → 9), step forward past taken names; if all taken, `` `${POOL[i]}-${n}` ``.
  - `cleanRole(text: string): string` — collapse whitespace to single spaces, drop `<` `>`, trim, cut to 40 chars with `…` when cut.
  - `claudeTitle(transcript: string): string | null` — the last `custom-title` record's `customTitle`, else the last `ai-title` record's `aiTitle` (JSONL; field names exactly these). Search from the end of the text so a big transcript isn't parsed line by line.
  - `codexTitle(index: string, sessionId: string): string | null` — last line of `session_index.jsonl` with `id === sessionId`, its `thread_name`.
  - `fallbackRole(cwd: string, branch: string | null): string` — basename of cwd, plus `` ` › ${branch}` `` unless branch is null, `main` or `master`.
  - `appName(agent: string): string | null` — `claude-code` → `Claude Code`, `codex` → `Codex`; anything else (shell paths, `.exe`) → null (not an agent).
  - `shouldWrite(input: {event, source?, agent_id?, session_id}, recordedSession: string | null): {write: boolean, claim: boolean}` — `agent_id` present → no write. `SessionStart` with source `startup`/`resume`, or no recorded session → write and claim (set `roster.session`). Otherwise write only when `session_id === recordedSession`.
  - `formatRoster(self: Agent, others: Agent[]): string` where `Agent = {name, address, app, status, role}` — exact copy:

```
<roster>
You are ${self.name} (${self.address}, ${self.app}), working on: ${self.role}. The user is m0nkey.
Other agents on this computer:
- ${name} (${address}, ${app}, ${status}): ${role}
Refer to agents by name. To message one: hc send <address> "<text>", starting with who you are.
</roster>
```
    With no others, the middle two lines become `No other agents are running on this computer.`

- [ ] **Step 1: Write the failing tests** in `lib.test.mjs` (`node:test`, `node:assert/strict`):
  - `pickName('t9', new Set())` → `POOL[9]`; `pickName('t9', new Set([POOL[9]]))` → `POOL[10]`; `pickName('t57', new Set([POOL[9]]))` → `POOL[10]` (57 % 48 = 9).
  - `cleanRole('Fix <b>login</b>\n  now')` → `'Fix blogin/b now'`; a 200-char string → length 40, ends with `…`.
  - `claudeTitle` on three lines `{"type":"ai-title","aiTitle":"Old"}`, 5000 `{"type":"user"}` lines, `{"type":"ai-title","aiTitle":"New"}` → `'New'`; with a `{"type":"custom-title","customTitle":"Mine"}` line before them → `'Mine'`; on `{"type":"user"}` only → `null`.
  - `codexTitle` with two lines for `s1` (`"A"`, then `"B"`) and one for `s2` → `'B'` for `s1`, `null` for `s3`.
  - `fallbackRole('C:\\Users\\x\\dnd-campaign-project', 'main')` → `'dnd-campaign-project'`; with `'feat/roster'` → `'dnd-campaign-project › feat/roster'`.
  - `appName('claude-code')` → `'Claude Code'`; `appName('C:\\...\\pwsh.exe')` → `null`.
  - `shouldWrite`: `{event:'UserPromptSubmit', agent_id:'a1', session_id:'s1'}`, `'s1'` → write false; `{event:'SessionStart', source:'startup', session_id:'s2'}`, `'s1'` → write true, claim true; `{event:'UserPromptSubmit', session_id:'s2'}`, `'s1'` → write false; `{event:'Stop', session_id:'s1'}`, `'s1'` → write true, claim false; `{event:'UserPromptSubmit', session_id:'s1'}`, `null` → write true, claim true.
  - `formatRoster` with one other agent matches the exact copy above; with none contains `No other agents are running on this computer.`
- [ ] **Step 2:** `node --test` in the folder → FAIL (module not found).
- [ ] **Step 3:** Implement `lib.mjs` with the signatures above.
- [ ] **Step 4:** `node --test` → all PASS.

### Task 2: The hook (`roster.mjs`) and the Claude Code plugin

**Files:**
- Create: `roster.mjs`, `.claude-plugin/plugin.json`, `hooks/hooks.json`, `.gitignore` (`*.log`)
- Test: `roster.test.mjs`

**Interfaces:**
- Consumes: everything in Task 1.
- Produces: CLI `node roster.mjs <SessionStart|UserPromptSubmit|Stop> [--agent claude|codex]` (default `claude`), hook JSON on stdin.

Flow: no `HC_TERMINAL_ID` → exit 0. `hc get $HC_TERMINAL_ID --json` → own labels. `shouldWrite` → if not writing, still print the roster for `SessionStart`/`UserPromptSubmit` (a subagent's or nested session's context benefits too) but change no labels or pane. Name: existing `roster.name`, else `pickName` against names of live agents (from `hc ls --json` + `hc get` per agent, in parallel), then `hc label`. Role: `claudeTitle(transcript_path)` or `codexTitle(~/.codex/session_index.jsonl, session_id)`, else `fallbackRole(cwd, git -C cwd branch --show-current)`, through `cleanRole`. Write `roster.role` only when changed. Pane: find own terminal in `herdr-app ls` (JSON: `spaces[].tabs[].terminals[]` with `terminal`, `pane`), `herdr-app do pane.rename --pane <id> --name "<title>"` only when `roster.role` or name changed. Spawn every CLI with a 2 s timeout via `execFile`; any error → treat as absent.

- [ ] **Step 1: Write the failing test** `roster.test.mjs`: spawn `node roster.mjs UserPromptSubmit` with `HC_TERMINAL_ID` removed from env and `{}` on stdin → exit code 0, empty stdout.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implement `roster.mjs`. Plugin files: `plugin.json` `{ "name": "agent-roster", "version": "0.1.0", "description": "Names herdr-core agents, tells each who else is running, titles their herdr-app panes" }`; `hooks/hooks.json` with `SessionStart`, `UserPromptSubmit`, `Stop`, each one command hook `node "${CLAUDE_PLUGIN_ROOT}/roster.mjs" <Event>`, timeout 5.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5: Live check from this session's terminal:** `echo '{"session_id":"<this session id>","transcript_path":"<this transcript>","cwd":"C:\\Users\\ilya9\\dnd-campaign-project"}' | node roster.mjs UserPromptSubmit` → JSON with a `<roster>` listing every live agent from `hc ls`; `hc get $HC_TERMINAL_ID --json` shows `roster.name`/`roster.role`; this pane's title in herdr-app reads `Name · role` (`herdr-app shot`). Time it: under 500 ms (`Measure-Command`); if not, cache `hc get` results for 5 s in `$TMP/agent-roster-<terminal>.json` and remeasure.

### Task 3: Codex wiring (`install.mjs`)

**Files:**
- Create: `install.mjs`
- Test: `install.test.mjs`

**Interfaces:**
- Produces: `addHooks(config: object, command: (event) => string): object` and `removeHooks(config: object): object` (exported, pure); CLI `node install.mjs [--uninstall] [--file <path>]` (default `~/.codex/hooks.json`), writes atomically, keeps every existing entry and key.
- The Codex command per event: `& "C:\Program Files\nodejs\node.exe" "C:\Users\ilya9\.claude\mods\agent-roster\roster.mjs" <Event> --agent codex` (Codex runs hooks via `pwsh -NoProfile -Command`). Entries are recognised by containing `agent-roster\roster.mjs`.

- [ ] **Step 1: Write failing tests:** `addHooks` on the shape of the current `~/.codex/hooks.json` (a `PostToolUse` entry and a `SessionStart` entry) keeps both and adds one entry per event; running it twice adds nothing more; `removeHooks` then leaves exactly the original.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5:** Back up `~/.codex/hooks.json` to the scratchpad, run `node install.mjs`, diff: only the three roster entries added. Codex will ask to approve the new hooks in `/hooks`; tell m0nkey.

### Task 4: Turn it on and verify end to end

**Files:**
- Modify: `C:\Users\ilya9\.claude\settings.json` (`env.CLAUDE_CODE_PLUGIN_DIRS`: append `;C:\Users\ilya9\.claude\mods\agent-roster`, keep `session-board`)

- [ ] **Step 1:** Edit settings; `claude plugin validate C:\Users\ilya9\.claude\mods\agent-roster` and `claude plugin test C:\Users\ilya9\.claude\mods\agent-roster` → both pass.
- [ ] **Step 2:** Start a fresh Claude Code agent in a new herdr-app tab (`herdr-app do tab.new --argv '["claude"]' --task "Who else is running? Answer from your roster only." --focus false`); `hc read` it → it names other agents and m0nkey from the roster; its pane title is `Name · role`.
- [ ] **Step 3:** Same with Codex (after m0nkey approves the hooks): its pane gets a name and its answer lists the Claude agents.
- [ ] **Step 4:** Message test: from this session `hc send <new agent's address> "<from me>: reply with hc send <my address> ok"` → reply arrives.
- [ ] **Step 5:** Close the two test tabs; report criteria pass/fail with evidence.
