---
name: doctor
description: Diagnose why this device's Claude Code sessions are not reaching
  Spantail, or land in the wrong workspace or project.
disable-model-invocation: true
allowed-tools: [Bash]
---

Report whether this device sends its agent activity to Spantail, and what
to fix.

1. Check that the Spantail CLI is installed: `command -v spantail`. If it is
   missing, nothing is sent — the agents' hooks and their telemetry both
   run it. Tell the user to install it (`npm install --global spantail`)
   and run `spantail signin` in a terminal; stop here.
2. Run `spantail status`. It prints the device's sign-in (instance, user,
   device name, workspaces) and, for Claude Code and Codex, whether their
   settings send to Spantail, whether their hooks are set up, and whether
   what the hooks last sent arrived. The hooks send a session's title,
   branch, and pull requests, and fill in the model calls the telemetry lost.
   Never print a token; the command shows none.
   The same sign-in also runs the plugin's MCP server (`spantail mcp`) that
   the skills and agents use.
3. Turn each problem into the next step:
   - `Sign-in: not signed in` — run `spantail signin` in a terminal (it shows
     a code; the user allows the sign-in in the browser). A revoked sign-in needs the same.
   - `Claude Code: not set up` — run `spantail signin` again.
   - `Claude Code: sends elsewhere` — OpenTelemetry already goes to another
     destination; the user's organization can send a copy to Spantail from
     its collector, or the user re-runs `spantail signin` and confirms
     replacing settings that only they added.
   - `Hooks: missing` — run `spantail signin` again. `Hooks: set up, but
     turned off by …` — the named setting keeps the agent from running them;
     in a managed file, only the user's administrator can change it.
   - `Last send: failed at …` — the line says why. A rejected token needs a
     new `spantail signin`; a server that could not be reached or answered
     with an error needs nothing on this device: the session's next hook
     sends what is missing. A session that has ended sends it once resumed.
   - `Last send: none since signing in` — no hook has run yet. In Codex, the
     user runs `/hooks` once and trusts Spantail's.
   - Settings were written but nothing arrives — restart Claude Code: the
     settings apply to sessions started afterwards.
4. If sessions arrive but land in Other or the wrong place, check this
   repository's link (`.spantail/config.local.json`, else
   `.spantail/config.json`, at the repository root) and the
   `SPANTAIL_WORKSPACE_ID` / `SPANTAIL_PROJECT_ID` environment variables,
   which win over the link. Without either, the repository's mapping in
   Spantail decides; `/spantail:link` names a destination for this
   repository.
5. If this repository's `.claude/settings.local.json` sets
   `OTEL_LOGS_EXPORTER` or `OTEL_METRICS_EXPORTER` to `none`, the repository
   is excluded on purpose: nothing from it is sent.
