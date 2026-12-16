---
title: Logging work
description: Record what you did in the app, and edit or delete it later.
---

After this page you can record your work in the app, log several entries in a row, and change or
delete an entry later.

A **work entry** is one thing you did: a date, how long it took, and a short description.

## Log an entry

Choose **Log work** at the top of the app, or press <kbd>C</kbd>.

![The Log work dialog filled in: project, date, description, duration, tags, and
note.](../../../assets/logging-work/02-log-work-dialog.png)

- **Project** — where the entry belongs. On a project page, that project is already chosen.
- **Date** — today, unless you change it.
- **Description** — what you worked on.
- **Duration** — minutes or hours: `90`, `1h30m`, and `1.5h` are the same.
- **Start time** and **End time** — fill in both and the duration is calculated. Change the duration
  and the end time follows.
- **Tags** — separate them with commas. You can filter and report by tag later.
- **GitHub issues and pull requests** — type `owner/repo#123` or paste a URL, then choose **Add**.
  One entry can have several.
- **Note** — anything longer, in [Markdown](/guides/keyboard-shortcuts/#formatting-markdown).

Only the project, the date, the description, and the duration are required. Choose **Log work** to save. The
entry appears on **Home**, under **Work entries**.

### Log several in a row

Turn on **Keep entering** at the bottom of the dialog. Each time you save, the dialog stays open
with the same project and date, ready for the next entry.

## Read an entry

Choose an entry on Home or on a project page. Its details open on the right.

![A work entry's panel: its project, date, and work time, then its tags, note, GitHub issue, and the
linked session.](../../../assets/logging-work/04-entry-panel.png)

- **GitHub** shows each issue or pull request with the total work time logged on it, counting every
  entry you can see in this workspace.
- **Sessions** shows the agent activity linked to the entry. Spantail links it when you log work
  [from Claude Code](/guides/tools/claude-plugin/) or
  [from a GitHub comment](/guides/tools/github-integration/), not in this dialog. Your own work time and
  the agent's time stay separate.

Press <kbd>↑</kbd> and <kbd>↓</kbd> to step through the list while the panel is open.

## Edit or delete an entry

Open the entry and choose **Edit** or **Delete**. You can change only your own entries. Nobody else
can change them, not even an admin.

## Other ways to log work

- [From a GitHub comment](/guides/tools/github-integration/)
- [From Claude Code](/guides/tools/claude-plugin/), or [another AI client](/guides/tools/mcp/)
- [From the terminal](/guides/tools/cli/)
