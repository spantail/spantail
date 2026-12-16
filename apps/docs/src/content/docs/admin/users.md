---
title: User management
description: Create or invite users, grant capabilities, and disable or delete accounts.
---

**Settings → Users.** Instance admin only.

This is the instance-wide list of every user. From here you onboard new people, grant or revoke
capabilities, and lock or remove accounts. (Workspace membership is separate — see
[Members & roles](/admin/members).)

![The Users page: the invite card above the user list, with each user's sign-in methods and
permissions.](../../../assets/admin/users.png)

## Adding users

How you add a user depends on whether [email](/admin/system-settings#email) is configured:

- **Email on — Invite someone.** Enter the person's email and **Send invitation**. They receive
  a link (valid for 7 days), open it, join with Google or GitHub or set a name and
  password, and their account is ready.
- **Email off — Add someone.** Enter an email and name and Spantail creates the account
  immediately, showing a **password once**. Pass it to the person through a secure channel — it
  is never shown again.

While [password sign-in is off](/admin/system-settings#turn-off-password-sign-in), nobody gets a
password:

- **Email on** — the invitation link opens a page with only the Google and GitHub buttons. They join
  with the account of the invited email, and their name comes from that account.
- **Email off** — Spantail creates the account and no invitation is sent. Tell the person they can
  sign in with the Google or GitHub account of the same email.

You can also grant capabilities up front with the **Instance admin** and **Template author**
checkboxes (see below).

## Capabilities

Two capabilities can be granted to any user, on creation or later:

- **Instance admin** — full instance administration (this page, system settings, and every
  workspace's containers).
- **Template author** — may author instance-wide [report templates](/admin/report-templates)
  without being an instance admin. Instance admins manage templates already, so this is offered
  only for non-admins.

## Managing existing users

The list shows each user's email and workspaces, how they sign in (password, Google, GitHub), and
their permissions. While password sign-in is off, passwords are not listed, and someone who has not
signed in with either provider shows **No Google or GitHub yet**. Each other user's ⋯ menu lets you:

- **Grant or revoke instance admin.** You cannot revoke your own admin, and the **last** instance
  admin cannot be removed — the instance always keeps at least one.
- **Grant or revoke template author** (non-admins only).
- **Stop or allow sign-in.** Stopping locks the user out of every path — web session, signed-in
  devices (their ingest and device API tokens), approved apps, and MCP — and drops their active
  sessions immediately. It is reversible: **Allow sign-in** restores access. You cannot stop
  yourself or the last admin.
- **Delete.** Permanent. You cannot delete yourself or the last admin, and a user who **owns a
  workspace** cannot be deleted until ownership is resolved.

Reach for **Stop sign-in** to off-board someone while preserving their data; reserve **delete** for
accounts created in error.

## Pending invitations

Sent-but-not-yet-accepted invitations are listed with their email and when they were sent.
**Cancel invitation** invalidates its link before it is accepted.

For how the very first admin account comes to exist on a new instance, see
[Initial setup wizard](/self-hosting/setup-wizard/) in the Setup Guide.
