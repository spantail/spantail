---
title: Logging work
description: Record work entries in the web UI.
---

A **work entry** is a record of something you did: a date, how long it took, a
short description, and optional notes and tags. It can also carry GitHub issues
and pull requests, and be linked to the [agent activity](/guides/capturing-agents/)
that worked alongside you. Your entries appear on the workspace's **Home**, newest
first.

## Your entries on Home

Open a workspace from the sidebar to land on its **Home**. Summary cards and a
**period** selector sit at the top, and the **Work entries** tab below lists your
recent entries; scroll to load more (50 at a time). To see everyone's work in a
project, by member or tag, open the project from the sidebar — see
[Home & project pages](/guides/projects-timeline/).

![Home: the summary cards and period selector at the top, and the Work entries tab
below.](../../../assets/logging-work/01-dashboard.png)

## Create an entry

Click the **+** button on the dashboard, or press <kbd>C</kbd> (when you're not
typing in a field). The entry dialog opens.

![The new-entry dialog with the date, duration, description, project, and tag
fields.](../../../assets/logging-work/02-log-work-dialog.png)

Fill in:

- **Date** — defaults to today, in your timezone. Set
  [your timezone](/guides/account-preferences/) so dates land on the right day.
- **Duration** — minutes, or an hours/minutes form. All of these are valid:
  `90`, `90m`, `1.5h`, `2h`, `1h30m`.
- **Description** — what you worked on.
- **Project** *(optional)* — assign the entry to a project, or leave it blank to
  keep it workspace-wide. If you opened the dialog from a project page, that
  project is preselected.
- **Note** *(optional)* — longer free-form context, written in
  [Markdown](/guides/keyboard-shortcuts/#formatting-markdown).
- **Tags** *(optional)* — labels you can later filter and report on.
- **GitHub issues and pull requests** *(optional)* — type `owner/repo#123` or
  paste the URL of an issue or pull request, then press <kbd>Enter</kbd> or
  **Add**. An entry can carry several; they are separate from tags.
Save to add the entry.

The dialog does not link [agent sessions](/guides/capturing-agents/). An entry is
linked to sessions when you log work from inside a coding agent (the MCP `log_work`
tool links the session you are in, and both `log_work` and `log_work_github` take
the ids of further sessions to link), when you log work from GitHub (matching
sessions are linked for you), or by id afterwards: MCP `update_entry`, the CLI's
`spantail entries edit --session` (ids from `spantail sessions list`), or the API
(`agentSessionIds` on [creating or updating an entry](/api/work-entries/)). Your time stays on the entry
and the agent's time stays on its sessions: linking adds nothing up. A link never
lets anyone see activity they could not see before.

### Logging several entries in a row

Turn on **Keep entering** in the dialog to log a batch without reopening it. When
it's on, saving adds the entry and keeps the dialog open with the **project** and
**date** preserved, clearing the duration, description, note, and tags for the next
one, along with its GitHub issues and pull requests. The
toggle appears only when creating an entry, not when editing.

![The Log work dialog with the "Keep entering" toggle in the
footer.](../../../assets/logging-work/03-keep-entering-dialog.png)

### Project-scoped vs. workspace-wide

An entry with a project belongs to that project; an entry without one is
workspace-wide. Both show on Home — the project assignment
only changes where else the entry appears and who can see it through project
membership.

## The entry panel

Click an entry on Home or a project page to open it in a panel on the right. The
panel starts with who logged it — on a project page always, elsewhere when it is a
teammate's entry. It then shows, in order:

- The project, the date, and the work time, with the start and end times under it
  when they were entered.
- The tags and the note.
- **GitHub** — the entry's issues and pull requests, each with a link to GitHub and
  the work logged on it in total: the time and the number of entries, counting the
  entries you can read in this workspace.
- **Sessions** — the linked sessions you can read, one row per session with its
  agent, when it started, and its tokens (input and output).
  Open one to see the session in the same panel; **Back to work entry** returns.

The panel of a session lists the other way round: the **Work entries**
linked to it that you can read, which open the same way.

## Edit or delete an entry

You can edit and delete **your own** entries from the entry panel. Teammates' and
agents' entries are read-only to you. Workspace admins can read everyone's
entries but do not edit them on your behalf.

Editing an entry also changes its GitHub issues and pull requests: add or remove
them at any time after the entry was created. Editing leaves its linked sessions as
they are; change those through the API.

## Other ways to log work

The web UI is one of several clients of the same API. You can also log work from:

- The [CLI](/guides/tools/cli/): `spantail log "Fixed the build" --project website --duration 1h30m`
- An AI client over [MCP](/guides/tools/mcp/) using the `log_work` tool, which
  can also take GitHub issues and pull requests.
- A GitHub issue or pull request — see
  [GitHub integration](/guides/tools/github-integration/).
