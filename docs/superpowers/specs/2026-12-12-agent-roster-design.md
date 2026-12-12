# Agent roster: names, roles and awareness for herdr-app agents

## Intent

m0nkey runs several coding agents at once in herdr-app (today 4 Claude Code
and 2 Codex in one space, all called `claude`/`codex`, addressed only as
`t6`…`t11`). They step on each other's work and can't easily refer to each
other. Each agent should have a name and a role, its pane should show them,
and every agent should know who else is running and what they're doing, so
they can coordinate, message each other by name, and refer to the user as
**m0nkey**.

## Goals

- Every agent terminal on this computer gets a short, unique name (Wren,
  Kestrel, Heron…), assigned automatically.
- Its role is a few words on what it's doing, taken from the session title
  the agent keeps for itself, and it follows the work as the title changes.
- Its herdr-app pane is titled `Wren · garret lighting`.
- Before every prompt, the agent is told who it is, that the user is
  m0nkey, and who else is running, doing what, and how to message them.

## Non-goals (v1)

- Agents on other machines (podbox). The roster is this computer's core only.
- Names or roles set by hand (option "C"); can come later.
- Renaming tabs: one tab holds several agents (tab 1 holds four today), so a
  tab title can't speak for one agent.
- A new messaging system: `hc send` already delivers to Claude Code and Codex.

## Anti-goals

- A roster so long it crowds the agent's context: keep it to one line per
  agent.
- Slowing every prompt noticeably: the hook must finish well under a second.
- Breaking an agent's prompt when anything fails (no hc, herdr-app closed,
  odd transcript): the hook then prints nothing and exits 0.
- Extra model calls or cost to work out roles.

## Approaches considered

1. **The agents' hooks hold the names; display is a side effect (picked).**
   A hook in each agent claims a name, records name and role as hc labels on
   its own terminal, prints the roster, and renames its pane. Works with
   herdr-app closed and in the TUI; each part small.
2. **A herdr-app mod does everything.** One place to change, but names stop
   when the app is closed and agents elsewhere get nothing.

How agents learn the roster, also decided: **injected automatically on every
prompt** (not fetched on demand, which agents forget to do).

Names and roles: **automatic** (not user-assigned).

## Design

One Node script (no dependencies, Node 24 is installed), `roster.mjs`, run by
the hooks of both agents. It lives in `~/.claude/mods/agent-roster/`, a Claude
Code plugin (the user's rule for mods: develop there, add to
`CLAUDE_CODE_PLUGIN_DIRS`, keep runtime data out of git, pass
`claude plugin validate` and `claude plugin test`). Codex gets the same
commands in `~/.codex/hooks.json` (pwsh syntax: `& node "<path>" …`).

**Which terminal am I.** `HC_TERMINAL_ID` (set by herdr-core in every
terminal it runs). Unset → not under herdr-core → print nothing, exit 0.

**Events.**
- `SessionStart` (also fires after compaction in Claude Code): claim a name,
  print the roster.
- `UserPromptSubmit`: refresh the role, print the roster.
- `Stop`: refresh the role and the pane title only (the agent's title is
  often written during the first turn).

**Name.** Stored as hc label `roster.name` on the agent's terminal
(`hc label t9 roster.name=Wren`). If the terminal already has one, keep it
(the same shell running a new agent keeps its name). Otherwise take
`POOL[n % POOL.length]` where `n` is the number in the address (`t9` → 9),
skipping names a live terminal already holds. The pool is ~48 short,
distinct bird names in the script. The address-based first choice means two
agents starting together almost never pick the same name; on a collision,
the lower address keeps it and the other re-picks on its next event.

**Role.** Stored as hc label `roster.role`.
- Claude Code: from the hook input's `transcript_path`, the last
  `custom-title` record, else the last `ai-title` record (the same records
  `~/herdr-auto-title/internal/claude/transcript.go` reads).
- Codex: `thread_name` for the hook's `session_id` in
  `~/.codex/session_index.jsonl` (as `~/herdr-auto-title/internal/codex/session.go`).
- Fallback: the working folder's name, plus the branch when it isn't the
  default.
- Trimmed to about 40 characters.

**Pane title.** `herdr-app ls` maps the terminal to its pane; then
`herdr-app do pane.rename --pane <id> --name "Wren · garret lighting"`.
Only when the title would change. Skipped quietly when herdr-app isn't
running.

**Roster text.** Built from `hc ls --json` (live terminals, their agent and
status) and each agent's `roster.*` labels. Only terminals running an agent
are listed. Printed as the hook's added context:

```
<roster>
You are Wren (t9, Claude Code), working on: herdr agent roster. The user is m0nkey.
Other agents on this computer:
- Kestrel (t10, Codex, working): Create inventory Figma mockups
- Heron (t6, Claude Code, working): Meshy MCP and skills setup
- Plover (t11, Codex, idle): Create attached garret room
Refer to agents by name. To message one: hc send <address> "<text>", starting with who you are.
</roster>
```

## Settled after review (builder's calls, marked as such)

- **Pane titles have one owner.** herdr-auto-title is a herdr *server* plugin;
  herdr-app's panes belong to herdr-core, which auto-title never sees (no herdr
  server runs on this computer). So `roster.mjs` is the only thing renaming
  herdr-app panes. "Works in the TUI" means the names and roster (hc labels),
  not pane titles; TUI pane titles are out of scope.
- **A name belongs to the terminal (the pane), not the session** (my call:
  m0nkey identifies agents by pane). A new agent in the same terminal keeps
  the name; its `SessionStart` immediately replaces the role, so no stale
  "Wren is doing the old job" outlives that event.
- **Subagents and nested runs are ignored** (my call). A hook call whose input
  carries an `agent_id` (a subagent) does nothing. Otherwise only the session
  recorded in the terminal's `roster.session` label writes the role:
  `SessionStart` with `source` `startup` or `resume` sets it, and other
  sessions' prompt and stop events in that terminal are ignored.
- **Local only, like `~/.claude/mods/session-board`** (my call): no git remote;
  a `.gitignore` keeps runtime data out if it's ever put in git. Codex hooks
  are added by a small idempotent `install.mjs` (also removes them with
  `--uninstall`), not by hand.

## Verified facts this rests on

- `hc label <t> k=v` sets labels on a live terminal; `hc get <t>` shows them.
- `hc ls --json` lists live terminals with `address`, `agent`, `status`, `cwd`.
- `herdr-app ls` gives each terminal's `pane`; `pane.rename {pane, name}` exists.
- Codex reads user hooks from `~/.codex/hooks.json` in Claude's format
  (`SessionStart`, `UserPromptSubmit`, `Stop`); `hooks = true` is on.

## Left to the builder

- Whether `hc send` accepts a label-set name. If it does, the roster can say
  `hc send Wren`; if not, keep addresses as above.
- Whether reading labels needs one `hc get` per agent, and if that's too slow
  (budget: whole hook under ~500 ms with 10 agents), cache the roster.
- Exact bird list, trimming rules, the hook output format each agent expects
  for added context.
- Tests: `node --test` for name choice, role extraction from sample
  transcript/index lines, and roster formatting.
