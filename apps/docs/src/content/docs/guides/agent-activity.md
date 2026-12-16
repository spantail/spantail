---
title: Agent activity
description: See what your AI agents did across all your workspaces, and sort the activity that landed in Other.
---

After this page you can see everything your AI agents did, whichever workspace it belongs to, and put
the activity that landed in **Other** where it belongs.

Activity appears here once you have [signed in on the computer](/guides/capturing-agents/) your agents
run on.

## See all your activity

Choose **Agent activity** at the top right. The page shows only your own activity, across all your
workspaces, and only you can open it.

![The Agent activity dashboard: one card per workspace, then one per
agent.](../../../assets/agent-activity/01-dashboard.png)

Each card shows the tokens used in the period (↓ input, ↑ output) and their trend:

- **Workspaces** — where your agents worked, with **Other** for activity that belongs to no workspace.
- **Agents** — each [agent](/guides/glossary/) you used.
- **Bots** — agents that ran on their own for you. They appear when a bot gives its name.

When several agents worked in one place, the card shows one at a time; switch between them at its top
right. Tokens are not added up across agents.

Choose a card, or a name in the sidebar, to see what is inside and the list of sessions. A workspace
opens into its projects.

![A workspace's page: cards per project, agent, and bot, with the sessions
below.](../../../assets/agent-activity/02-drill-down.png)

## Read a session

A **session** is one run of an agent. Choose one to see what it used and what came of it.

![A session's panel: its agent, tokens, agent time, the work entry logged from it, and its pull
request.](../../../assets/agent-activity/03-session-panel.png)

- **Agent time** is how long the agent spent generating and running tools. Time it waited for you is not
  counted for Claude Code. For Codex, waiting for an approval is included.
- **Work entries** are the ones you logged from this session. A session that has one is marked
  **Logged** in the list.
- **Unknown** means the agent did not report the figure. It does not mean zero.

Spantail does not keep the conversation, the code, or the commands. See
[What is recorded](/guides/capturing-agents/#what-is-recorded).

**Delete** removes your session for good. Work entries you logged from it stay. The same panel opens from
Home and project pages.

## Sort activity in Other

**Other** holds activity that no workspace claimed — for example, work in a repository nobody has linked
to a project. Only you can see it, and it can stay there. To move it, open the session in **Other**:

![A session in Other, with Link this repository and Assign only this session at the
bottom.](../../../assets/agent-activity/04-other-panel.png)

- **Link this repository** — the repository's sessions go to the project you choose from now on, for
  everyone. Your own sessions from it that are already in Other move too. Only an admin of the workspace
  or of the instance can do this.
- **Assign only this session** — moves this one session to one of your workspaces.

To choose where a repository's sessions go without an admin, see
[Where sessions go](/guides/capturing-agents/#where-sessions-go).
