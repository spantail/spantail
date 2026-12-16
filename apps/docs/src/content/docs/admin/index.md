---
title: Admin Guide overview
description: Find your role, and the pages that cover what you manage.
---

After this page you know which of the three admin roles you have, and which pages to read.

This guide is for the people who run Spantail for others. Logging work and making reports are in the
[User Guide](/guides/). Installing and upgrading are in the [Setup Guide](/self-hosting/).

## Find your role

Open **Settings**, the cog at the bottom of the sidebar. What you see there tells you your role. One person
can have more than one.

| Role | How you can tell | What you manage |
|---|---|---|
| **Workspace admin** | Your role is **Owner** or **Admin** in the **Workspaces** column beside the Workspace pages. | That workspace: its name, members, projects, and linked repositories. |
| **Template author** | **Report templates** is under **Instance**. | The report templates everyone uses. |
| **Instance admin** | **Users**, **Email & sign-in**, and more are under **Instance**. | Everything: users, sign-in, GitHub, apps, templates, and every workspace. |

The label at the top right of each page says who can change it.

![Settings, opened as a workspace admin: the Workspaces column shows this person's role in each
workspace.](../../../assets/admin/general.png)

### How you get a role

- **Instance admin** — the first person to sign up, and anyone an instance admin gives the role to.
- **Template author** — given by an instance admin.
- **Workspace owner** — the instance admin who created the workspace. An owner can do all an admin can, and
  can also delete the workspace.
- **Workspace admin** — chosen when the person is added to the workspace.

## Workspace admins

- [Workspace settings](/admin/workspace-settings/) — name, logo, color, archive, and delete.
- [Members](/admin/members/) — add and remove people.
- [Projects](/admin/projects/) — create, edit, and archive projects, and choose who is in them.
- [GitHub repositories](/admin/github-repositories/) — send the work in a repository to a project.

## Template authors

- [Managing templates](/admin/report-templates/) — the list, and the default.
- [Editing templates](/admin/editing-templates/) — how to write one, and the data you can use.

## Instance admins

- [Users and workspaces](/admin/users/) — invite people, give permissions, and create a workspace for a team.
- [Email & sign-in](/admin/email-sign-in/) — send email, and choose how people sign in.
- [GitHub App](/admin/github-app/) — connect this Spantail to GitHub.
- [OAuth apps](/admin/oauth-apps/) — register the tools that use the API.

Instance admins can also do all that workspace admins and template authors do.

## What admins can't do

Work entries, reports, devices, and account settings belong to each person. An admin can read the work in
what they manage, but can't change another person's entries or reports, or revoke their devices. Agent
activity in **Other** is visible only to the person it belongs to.
