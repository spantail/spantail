---
title: Workspace settings
description: Rename a workspace, change its URL, set its logo, and archive or delete it.
---

**Settings → Workspace → General.** The workspace **owner** and **admins** change it; members see
it read-only.

Each workspace has its own identity — a name, a URL slug, a logo, and a theme color — shared by
everyone in it. The **Workspaces** column beside these pages picks which workspace they
edit.

![The General page: the workspace card with the logo, and the theme
color, beside the Workspaces column.](../../../assets/admin/general.png)

## Name and URL

- **Name** — the workspace's display name, shown in the workspace switcher and throughout the UI.
- **URL** — the slug used in workspace links (`/w/<slug>/…`). Lowercase letters, digits, and
  hyphens only, up to 50 characters.

Changing the slug rewrites the workspace's URLs. Existing bookmarks to the old slug stop
resolving, so change it deliberately and let your members know.

Edit either field and choose **Save**.

## Logo

The logo appears on the workspace switcher in the sidebar. When no logo is set, Spantail shows a
generated initials avatar instead.

- **Upload** — choose a **PNG, JPEG, or WebP** file, up to **1 MB**.
- **Remove** — clears the logo and returns to the initials avatar (shown once a logo is set).

## Theme color

Pick a **theme color** for the workspace. It recolors highlights, charts, and surfaces across
the app for everyone in the workspace, with a preview beside it, and saves at once. **None** is
the default neutral theme.

## Archiving

The **Archive** card archives the workspace, and the **Restore** card brings it back. An archived workspace is
**read-only**: nobody can log work, capture agent activity, or change its projects, members, or
settings until it is restored. Existing data stays readable, and reports can still cover it.

Archived workspaces disappear from the workspace switcher in the sidebar. To restore one, pick it
in the **Workspaces** column in Settings — it stays listed there marked archived — and choose **Restore**.

## Delete workspace

**Delete workspace** permanently removes the workspace with everything in it: projects,
members, work entries, and captured agent activity. This cannot be undone.

Deletion is limited to the **workspace owner** (and instance admins). To confirm, type the
workspace's slug in the dialog — the delete button stays disabled until it matches. To delete an
archived workspace, restore it first.

Next: organize work with [Projects](/admin/projects), or manage who belongs to the workspace in
[Members & roles](/admin/members).
