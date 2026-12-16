---
title: GitHub repositories
description: Link a GitHub repository to a project, so the work in it goes there.
---

After this page the work done in a repository goes to the right project by itself, for your whole team.

Open **Settings → GitHub repositories** and pick the workspace in the **Workspaces** column. Workspace admins
can make changes; members can only view.

![The GitHub repositories page: linked repositories with their projects, and the form to link
another.](../../../assets/admin/github-repositories.png)

## What a link does

- **Agent activity** — sessions that members of the workspace run in the repository go to the project. Nobody
  has to set anything on their computer.
- **Work logged from GitHub** — `@spantail 2h` on an issue or pull request, and `#123` in the Claude plugin, go
  to the project.

A repository links to one project across the whole Spantail. If another workspace has already linked it, it
can't be linked again until they unlink it.

Someone who is not a member of the workspace keeps their sessions in **Other**, where only they see them. A
person can also choose a different destination for a repository; see
[Where sessions go](/guides/capturing-agents/#where-sessions-go).

## Link a repository

- **From the list** — **Repositories the GitHub App can reach** shows the ones not linked yet. Choose a project
  beside the repository, then **Link**.
- **By name** — under **Linked repositories**, enter `owner/repo`, choose a **Project**, then **Link**.

The list needs the [GitHub App](/admin/github-app/), which an instance admin registers. Linking by name works
without it, and agent activity goes to the project all the same. Only the `@spantail` comments need the app to
be installed on the repository.

The link applies to sessions that start after it. Earlier sessions stay where they are.

## Unlink a repository

Choose **Unlink…** in the repository's **⋯** menu. Work already recorded stays in the project. From then on, new
sessions in the repository go to each person's **Other**.

To move a repository to another project, unlink it, then link it to the new one.

## Next

Each member adds their own GitHub account once before commenting `@spantail`. Send them to
[Logging work from GitHub](/guides/tools/github-integration/).
