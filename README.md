# agent-roster

Gives every Claude Code, Codex and MiniMax Code agent running under herdr-core a bird name (Wren, Kestrel…) and a role taken
from its own session title. It titles the agent's herdr-app pane `Name · role`, and before every prompt tells the
agent who it is, what to call you, and which other agents are running, what they're doing and how to reach
them with `hc send`.

- Claude Code: loaded from `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`.
- Codex: `node install.mjs` adds the hooks (Codex strips `HC_TERMINAL_ID` and runs hooks from a shared daemon, so the hook finds a Codex session's terminal by the title Codex gives it: from the session's first finished turn on) to `~/.codex/hooks.json` (`--uninstall` removes them); approve them in `/hooks`.
- MiniMax Code: `node install.mjs --agent minimax` adds the hooks to `~/.minimax/hooks.json` (`--uninstall` removes them). They work from the next turn. MiniMax hooks get no `HC_TERMINAL_ID`, so the hook finds its terminal by walking up its parent processes to the terminal's shell (about 1 s on Windows). The role is the session title MiniMax puts in the terminal title.
- What agents call you: set `AGENT_ROSTER_USER` (for Claude Code, in the `env` block of `~/.claude/settings.json`); for Codex and MiniMax, `node install.mjs [--agent minimax] --user <name>`. Unset: "the user".
- State: hc labels `roster.name`, `roster.role`, `roster.session` on each agent's terminal.
- Tests: `node --test`. Design and plan: `docs/superpowers/`.

## Install

Needs [herdr-core](https://herdr.dev) (`hc`) and Node 18+; pane titles need the herdr desktop app. At the prompt of a Claude Code session:

```
/plugin install agent-roster --marketplace JungleM0nkey/agent-roster
```

Answer `y` to add the marketplace, then pick a scope. From a shell: `claude plugin install agent-roster --marketplace JungleM0nkey/agent-roster`. In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `JungleM0nkey/agent-roster`, then Add plugin.

For Codex, clone the repository and run `node install.mjs --user <your name>` (Windows; Codex asks you to approve the hooks once). For MiniMax Code, run `node install.mjs --agent minimax --user <your name>`.
