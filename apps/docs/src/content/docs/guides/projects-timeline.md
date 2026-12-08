---
title: Projects & timeline
description: Browse projects and your work timeline.
---

Your work is organized into **workspaces** and **projects**, and surfaced as a
**timeline** of your work entries. This page covers how to move around that
structure.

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

- **Period** — the range Home covers: the last 30 days by default, this or last week, this or
  last month, or any range you pick.
- **Summary** — your work time for the period, with the number of entries and of days you
  logged, and the tokens of each of your agents (input and output), each with a small line of its
  day-by-day trend. Tokens are shown per agent and never added up across agents; an agent whose
  usage was not reported reads **Unknown**, never 0.
- **Daily** — work time per day, or switch to **Tokens** for one bar per agent (grouped into
  weeks from Monday when daily bars would be too many to read).
- **By project** — your work time per project, or pick an agent to see its tokens per project.
- **Timeline** — your work entries grouped by day, each naming the agents whose activity it is
  linked to and its GitHub issues and pull requests. Switch to **Agents** for one column per agent
  with its sessions; each shows the work time of the work entries it is linked to, and its GitHub
  issues and pull requests (or its branch). Open an entry or a session to see its details in the
  side panel — a session's panel lists its linked work entries and its GitHub issues and pull
  requests.
- **Filter** — narrow the timeline by project and by agent. Filtering by an agent keeps only the
  work entries linked to that agent's activity.
- **Daily report** — the button beside each day in the timeline starts a daily report for that
  day.

A session that runs past midnight counts on the day it started, in your timezone.

![Home: the summary, the daily and per-project charts, and the
timeline.](../../../assets/projects-timeline/02-dashboard-stats.png)

## Project pages

Open a project from the workspace navigation to see only that project's
entries, with a **Filter** control for member and tag. Projects have a name, a
color, and a status (active or archived); archived projects are hidden from
pickers but keep their history.

![A project detail page showing the project's entries and
filters.](../../../assets/projects-timeline/03-project.png)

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
