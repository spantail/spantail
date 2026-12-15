---
title: Managing templates
description: Manage the instance-wide report templates — the list, the starter catalog, and the default.
---

**Settings → Report templates.** Open to **instance admins** and users with the
**template-author** capability.

A template is a **presentation format** — nothing more. It is independent of any workspace,
project, user, or period: when someone composes a report they freely pair any template with any
scope and date range. Templates are instance-wide, so every workspace draws from the same list.

![The Report templates list: each template's name, its default badge, its default period, and
whether it is in use.](../../../assets/admin/templates-list.png)

## Starter templates

When the first user signs up and becomes the instance admin, Spantail seeds the **starter
catalog** in that admin's language, so reports are always composable from the start. You can edit,
disable, or replace them like any other template. An instance later emptied of every template is
not re-seeded — the next template you create becomes the default.

| Template | Purpose | Default date range |
|---|---|---|
| **Daily report** | One day's work across your workspaces, entry by entry — for a daily meeting. | Today |
| **Weekly report** | The week's activity grouped by project — for an iteration meeting. | This week |
| **Monthly report** | A monthly work report to submit to a client — summary first, then the work log. | This month |

Each starter carries a default date range that pre-fills the composer; the template itself stays
period-agnostic, so any template still renders any date range.

## The default template

One template can be marked the **default** — the one the report composer preselects for a new
report. Use **Make default** on a template to move the flag to it; at most one template holds
it at a time, and it shows a **Default** badge in the list. The default template cannot be
deleted or hidden while it holds the flag — make another template the default first. The seeded **Daily report** starts out as the default, so a fresh instance always has one.

## Managing templates

Each template's ⋯ menu offers:

- **Edit** — its name, description, body, and what a new report starts with. **New template**
  opens the same editor empty.
- **Duplicate** — a copy named "(copy)".
- **Make default** — make this the template the report composer opens with (see
  [The default template](#the-default-template)).
- **Hide from new reports / Use again** — a hidden template stays in the list but leaves the
  report composer's picker.
- **Delete…** — a template you no longer need. Reports already made with it stay as they are.

Writing the body itself — the Markdown, the Liquid data and filters, date formatting, and a
template's report defaults — is covered in [Editing templates](/admin/editing-templates).
