---
title: Home & project pages
description: See your own work on Home and everyone's work on a project's page.
---

Your work is organized into **workspaces** and **projects**. In each workspace, **Home** shows
your own work, and each project has a page that shows what everyone did in it. This page covers
both, and the detail panel they share.

## Switch workspaces

You can belong to several workspaces. Use the **workspace switcher** at the top
of the sidebar to change the active one — the navigation and Home all
update to that workspace.

![The workspace switcher open at the top of the sidebar, listing the workspaces
you belong to.](../../../assets/projects-timeline/01-switcher.png)

## Home

**Home** shows your own work in the current workspace: your work entries and your agent
activity. Nobody else's entries appear here, and activity in **Other** — which belongs to no
workspace — is not shown or counted (see it on the **Agent activity** page).

The **period** in the header — the last 30 days by default, this or last week, this or last
month, or any range you pick — covers everything on Home. Below it:

- **Summary** — your work time for the period, with the number of entries and of days you
  logged, and the tokens of each of your agents (input and output), each with a small line of its
  day-by-day trend. Tokens are shown per agent and never added up across agents; an agent whose
  usage was not reported reads **Unknown**, never 0.
- **Daily** — work time per day, or switch to **Tokens** for one bar per agent (grouped into
  weeks from Monday when daily bars would be too many to read).
- **By project** — your work time per project, or pick an agent to see its tokens per project.

![Home: the summary, the daily and per-project charts, and the Work entries, Sessions, and GitHub
tabs.](../../../assets/projects-timeline/02-dashboard-stats.png)

### Work entries, Sessions, and GitHub

Under the charts, three tabs list your work in the period. Each tab shows how many items it
lists.

- **Work entries** — your work entries grouped by day, newest first. Each day shows its total
  work time and a button that starts a daily report for that day. Each entry shows its project,
  its start and end times when they were entered, the agents whose activity it is linked to, its
  GitHub issues and pull requests, and its tags. Within a day, entries with a time come first,
  the latest first.
- **Sessions** — your sessions, one column per agent, side by side. A column's heading names the
  agent and its total tokens. Each session shows its title and tokens; when it started, its
  project, and its input and output tokens; then its issues and pull requests (or its branch),
  its agent time, and its bot. When the columns do not fit the width, slide them sideways.
- **GitHub** — the issues and pull requests your own work entries and sessions in this workspace
  point at, newest activity first. Each shows its title with `owner/repo #N`, its state, when it
  was last updated, and your work time and tokens on it (any date, not only the period). Titles
  and states come from the GitHub App; without it, items are named by number.

A session that runs past midnight counts on the day it started, in your timezone.

**Filter**, at the right end of the tabs, narrows the tab you are on, never the summary or the
charts. Each tab has its own fields:

| Tab | Filter by |
|---|---|
| Work entries | Project and tag |
| Sessions | Project and agent |
| GitHub | Project |

The project stays when you switch tabs; the tag and the agent are cleared. Each filter in use
shows as a chip beside **Filter**; remove one with its ×, or clear them all from the filter.

## Project pages

Open a project from **Projects** in the sidebar to see what everyone did in it. The header shows
the project's name and description, and the **period** the page covers. Project settings are not
on this page: open them from **Settings** at the bottom of the sidebar.

At the top, three charts cover the period:

- **Daily** — the project's work time per day, or its tokens (input + output). Here tokens may
  add up across agents, since the chart shows a trend; everywhere else they stay per agent.
- **Work time** and **Tokens** — each member's share. Tokens can be shown as the total, input,
  or output. A member's tokens include their own bots'.

![A project page: the daily chart, work time and tokens per member, and the Work entries tab with
a column per member.](../../../assets/projects-timeline/03-project.png)

### Work entries, Sessions, and GitHub

Below the charts, three tabs list the project's work in the period, each with how many items it
lists.

- **Work entries** — one column per member, most work time first, with a row per day giving each
  member's time that day.
- **Sessions** — the project's sessions, one column per member (their bots' sessions included),
  most tokens first, with each member's tokens per day. Each session names its agent, its bot,
  and its pull request, issue, or branch.
- **GitHub** — the issues and pull requests the period's work entries and sessions point at,
  newest activity first, each with its state, its work time, and its tokens with the input and
  output split (its whole total in the project, any date; like the work time, every member's
  agents together). Titles and states come from the GitHub App; without it, items are named by
  number.

When the member columns do not fit the width, slide them sideways.

**Filter**, at the right end of the tabs, narrows the tabs, never the charts above them. Each
tab has its own fields:

| Tab | Filter by |
|---|---|
| Work entries | Member and tag |
| Sessions | Member and agent |
| GitHub | Member |

The member stays when you switch tabs; the tag and the agent are cleared. The agent can be
picked once a member is: the list holds that member's agents in this project, and picking
another member clears it. Bots are not listed as members: a member's sessions include their
bots'.

When a tab is empty, the page says why — nothing yet, nothing matches the filter, nothing
from that member, or nothing in the period, with a link to the 30 days up to the nearest day that
has some — and offers to clear the filter when the filter is what leaves it empty.
Projects have a name, a color, and a status (active or archived); archived projects are hidden
from pickers but keep their history.

## The detail panel

Open a work entry, a session, or an issue or pull request — on Home or on a project page — to
see it in a panel on the right. While it is open, <kbd>↑</kbd> / <kbd>↓</kbd> move through the
tab's list (see [Keyboard shortcuts](/guides/keyboard-shortcuts/)).

The card at the top of the panel sums the item up: an entry's date and work time, a session's
tokens and agent time, or an issue's or pull request's `owner/repo #N`, work time, and tokens.
Hover an icon in the card to see what its figure is.

- **Work entry** — on a project page, the panel names the member who logged it, you included; on
  Home, your own entries name nobody. You can edit or delete only your own entries. See
  [The entry panel](/guides/logging-work/#the-entry-panel).
- **Session** — on a project page, the panel names whose session it is. You can delete only your
  own sessions, your bots' included: **Delete** removes the session's record for good, and the work
  entries you logged from it stay.
- **Issue or pull request** — its state when GitHub reports one, then its work entries and sessions, each tab with how
  many it lists. On Home it holds only your own work: **By agent** gives your tokens on it per
  agent (left out when no session points at it), and the entries name nobody. On a project page,
  **Members** gives each member's work time and their agents' tokens, and the entries and
  sessions name their member. When your own work entries or sessions link to it, **Delete**
  removes your link to it; the issue or pull request on GitHub and other members' links stay.

## What you can see

Visibility follows workspace and project membership:

- You always see **your own** entries.
- **Project members** see each other's entries within that project.
- **Workspace admins** can read all entries in the workspace.

Editing stays with the author — seeing an entry doesn't mean you can change it.
For the full role-by-resource model, see the
[Admin Guide](/admin/).

## Agent activity

An entry linked to agent activity shows it in its detail panel. To dig
into one agent's sessions, token usage, and per-project breakdown, open its
activity page — see [Capturing agent activity](/guides/capturing-agents/).
