---
title: Projects
description: Create, edit, archive, and staff the projects in a workspace.
---

**Settings → Workspace → Projects.** The workspace **owner** and **admins** change it; members see
the list read-only.

Projects organize the work inside a workspace. Members assign work entries and agent activity to
a project, and reports can be scoped to one. Project membership also controls who can read a
project's entries.

![The Projects list with each project's icon, member avatars, and
status.](../../../assets/admin/projects-list.png)

## Create a project

Choose **New project** and set:

- **Name** — the project's display name.
- **URL name (slug)** — used in project links. Lowercase letters, digits, and hyphens.
- **Icon** — optionally upload an image (PNG, JPEG, or WebP, up to 1 MB). Without one, the icon
  is the project's initial on its color, the same way a workspace without a logo shows its
  initials. The icon tells projects apart across the app.
- **Color** — the project's color. It fills the project icon and marks the project in charts.
- **Description** — optional, shown alongside the project.
- **Members** — optionally pick the initial members from the workspace's members.

![The New project dialog with the name, slug, icon, color, description, and members
fields.](../../../assets/admin/project-new.png)

## Edit a project

Choose **Edit…** in a project's ⋯ menu to change its name, URL name, icon, color, description, or
members at any time.
**Remove** an uploaded image to go back to the initial on the project color.

## Members

Project membership is binary — a user is either a member of a project or not; there is no
per-project role, and workspace admins manage it. Only project members (and workspace admins) can read that project's entries.
Manage a project's members in its **Edit…** dialog; the chips list the workspace's members.

To add someone to a project, they must already be a member of the workspace — see
[Members & roles](/admin/members).

## Archive and restore

**Archive…** a project to retire it without losing its history. Archived projects drop out of the
active pickers but keep all their entries, and you can **Restore** them later.

## Delete a project

Only an archived project can be deleted: archive it first, then choose **Delete…**. Deleting is
permanent. Its work entries and AI agent sessions (shown in the app as agent activity) are **not** deleted — they become
unassigned (their project link is cleared) and remain in the workspace. A confirmation step
spells this out before you proceed.

Prefer **archive** when you only want to retire a project; reserve **delete** for projects
created by mistake.
