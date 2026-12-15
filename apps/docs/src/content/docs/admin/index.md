---
title: Admin Guide overview
description: Who administers Spantail, and how to reach the settings that this guide covers.
---

This guide is for the people who run a Spantail instance and its workspaces: **instance
admins** who manage the whole deployment, and **workspace owners and admins** who manage a
single workspace and its projects and members.

Everything here is done from **Settings**. Day-to-day usage — logging work, viewing
Home and project pages, and composing reports — lives in the [User Guide](/guides/). Installing and
deploying the instance lives in the [Setup Guide](/self-hosting/).

## Who can administer what

Spantail separates **instance** administration from **workspace** administration. A person can
hold both.

| Role | Where it comes from | What it manages |
|---|---|---|
| **Instance admin** | The first signed-up user, plus anyone later granted the flag | Users, email, social login, and any workspace's settings/projects/members. Instance-scoped. |
| **Template author** | A per-user capability | Instance-wide report templates, without being an instance admin. |
| **Workspace owner** | The user who created the workspace | Everything an admin can, and cannot be removed or demoted below the last admin. |
| **Workspace admin** | A workspace role | That workspace's settings, projects, and members. |
| **Workspace member** | A workspace role | Nothing administrative — can read the workspace and log work. |

Admins manage the **containers** (workspaces, projects, members, instance settings), never a
user's own data. Reports, signed-in devices, agents, and account settings are self-service: even
an instance admin cannot edit another user's reports or revoke their devices. Secrets are never shown to anyone.

## Reaching the settings

Open the **Settings** cog pinned at the bottom of the sidebar. Settings groups every page in its
left rail:

- **Account** — Profile, Sign-in, GitHub account, Agents, Devices & apps (self-service)
- **Workspace** — General, Projects, Members, GitHub repositories. The switcher at the top of the
  group picks which workspace these pages edit; it does not change the workspace open in the app.
  Members see them read-only; an instance admin can pick any workspace.
- **Instance** — Users, Email & sign-in, GitHub App, OAuth apps (instance admin only), and Report
  templates (instance admin or template author)
- **About Spantail** — at the foot of the rail, visible to everyone

Each page's header says who can change it.

![Settings with its left rail grouping every page; the workspace switcher at the top of the
Workspace group.](../../../assets/admin/general.png)

## What this guide covers

**Workspace administration** — manage a single workspace:

- [Workspace settings](/admin/workspace-settings) — name, URL, and logo
- [Projects](/admin/projects) — create, edit, archive, and staff projects
- [Members & roles](/admin/members) — add members and set their role

**Report administration** — the instance-wide report formats (instance admin or template author):

- [Managing templates](/admin/report-templates) — manage the list, the starter, and the default
- [Editing templates](/admin/editing-templates) — write a template's Markdown + Liquid body

**Instance administration** — manage the whole deployment (instance admin):

- [User management](/admin/users) — create or invite users and grant capabilities
- [System settings](/admin/system-settings) — Email & sign-in, and About Spantail

First-time deployment — provisioning Cloudflare, configuring secrets, and creating the first
admin — is covered separately in the [Setup Guide](/self-hosting/).
