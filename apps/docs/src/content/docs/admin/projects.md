---
title: Projects
description: Create projects, choose who is in them, and archive or delete them.
---

After this page you can set up the projects your team logs work to, and choose who can see each one's work.

Open **Settings → Projects** and pick the workspace in the **Workspaces** column. Workspace admins can make
changes; members can only view.

![The Projects page: each project with its icon, members, and
status.](../../../assets/admin/projects-list.png)

## Create a project

Choose **New project**, fill in the form, and choose **Create**.

- **Name** — shown across the app.
- **URL name (slug)** — used in the project's address. Lowercase letters, digits, and hyphens.
- **Icon** — a PNG, JPEG, or WebP image up to 1 MB. Without one, the icon is the project's initial on its color.
- **Color** — used for the icon and in charts.
- **Description** — optional.
- **Members** — who can see the project's work. You can add people later.

![The New project form.](../../../assets/admin/project-new.png)

To change any of these later, choose **Edit…** in the project's **⋯** menu.

## Choose who is in a project

Only a project's members and the workspace's admins can see the work entries and agent activity in it. Other
members of the workspace see the project's name, but not its work.

Choose **Edit…** in the project's **⋯** menu, then select people under **Members**. Only people who are
already [members of the workspace](/admin/members/) are listed. There are no roles inside a project.

## Send a repository's work to a project

Link a GitHub repository to the project, and the work in it arrives there by itself. See
[GitHub repositories](/admin/github-repositories/).

## Archive a project

Archive a project that has ended. Choose **Archive…** in its **⋯** menu. Its work stays readable, but no new
work entries can go to it. **Restore** brings it back.

## Delete a project

Delete only a project made by mistake; to end one, archive it. Archive the project first, then choose
**Delete…**. Deleting can't be undone.

The work entries and agent activity in it are not deleted. They stay in the workspace without a project, and
who can see them changes: every member of the workspace can see the work entries, but only the person it belongs to
and the workspace's admins can see the agent activity.
