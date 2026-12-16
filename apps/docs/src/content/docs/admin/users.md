---
title: Users and workspaces
description: Invite people, give them permissions, stop their access, and create a workspace for a team.
---

After this page you can bring people into your Spantail, hand a workspace to its admin, and end someone's access.

Open **Settings → Users**. Only instance admins see it.

![The Users page: Invite someone, then everyone with how they sign in and their
permissions.](../../../assets/admin/users.png)

## Add a user

The page shows one of two forms, depending on whether [email](/admin/email-sign-in/#email) is on.

- **Invite someone** (email is on) — enter their email and choose **Send invitation**. They open the link in the
  email and set their own name and password, or join with Google or GitHub. The link works for 7 days.
- **Add someone** (email is off) — enter their email and name and choose **Add**. Spantail shows a password once.
  Give it to them in a safe way; it can't be shown again.

When [password sign-in is off](/admin/email-sign-in/#turn-off-password-sign-in), nobody gets a password. They sign in
with the Google or GitHub account of the same email. If email is off too, tell them so yourself.

Invitations not accepted yet are under **Pending invitations**. **Cancel invitation** stops the link from working.

A new user can sign in but sees no workspace. Add them to one in [Members](/admin/members/), or ask its admin to.

## Create a workspace for a team

Only an instance admin can create a workspace.

1. Open the workspace switcher at the top of the sidebar and choose **Create workspace**.
2. Enter the name and slug, and choose **Create**. You become its owner.
3. Open **Settings → Members**, pick the new workspace, and add the person who will run it, with the role
   **Admin**.

They can take it from there: [settings](/admin/workspace-settings/), [members](/admin/members/),
[projects](/admin/projects/), and [GitHub repositories](/admin/github-repositories/). You stay its owner, which
can't be changed.

## Give permissions

Select a permission when you add someone, or use their **⋯** menu later.

- **Instance admin** — can do everything in this guide, in every workspace.
- **Template author** — can manage [report templates](/admin/report-templates/). Instance admins already can.

You can't remove the role from yourself.

## End someone's access

When someone leaves, choose **Stop sign-in…** in their **⋯** menu. They are signed out everywhere at once, and their
devices and apps stop too. Their work stays. **Allow sign-in** lets them back in.

**Delete user…** is for accounts made by mistake. It deletes the person's work entries and reports for good. Someone
who owns a workspace can't be deleted until that workspace is deleted.

You can't stop or delete yourself.
