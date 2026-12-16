---
title: Logging work from GitHub
description: Comment @spantail on an issue or pull request to log the time you spent on it.
---

After this page you can log work by commenting on a GitHub issue or pull request, such as
`@spantail 2h`.

An admin of your Spantail has to connect GitHub and link the repository to a project first. If you are
that admin, see [GitHub integration](/admin/github-integration/).

## Add your GitHub account

Do this once, so Spantail knows which comments are yours.

1. Open **Settings → GitHub account** and choose **Add on GitHub**.
2. Approve it on GitHub. This only confirms that the account is yours. Spantail gets no access to your
   repositories, and the account is not used for signing in.

![The GitHub account page, with the "Add on GitHub" button.](../../../../assets/github/03-connect-github.png)

## Log work with a comment

Comment on an issue or pull request, starting with `@spantail`:

```text
@spantail 2h
@spantail 1h30m yesterday
```

- **Time** — `30m`, `2h`, `1h30m`, `3.5h`, or minutes as a number (`90`).
- **Date** — leave it out for today, or add `yesterday`, `2026-07-05`, or `7/5` (month/day).

Spantail adds a 👍 and replies with the total logged on that issue:

```text
✅ Logged 2h on 2026-07-05 (total on this issue: 3.5h)
```

The entry goes to the project the repository is linked to, with the issue's title as its description and
its labels as tags. Your recent agent activity on the issue is linked to it. You can
[edit the entry](/guides/logging-work/#edit-or-delete-an-entry) in Spantail afterwards.

In Claude Code, `/spantail:log-work #123 2h` does the same. See
[Claude plugin](/guides/tools/claude-plugin/#log-work).

## If it does not work

When something is missing, Spantail replies with the reason and nothing is logged:

- **Your GitHub account is not added** — open the link in the reply, then post the comment again.
- **You are not a member of the project or its workspace**, or **the repository is not linked** — ask your
  workspace admin.
- **The time or the date could not be read** — the reply shows the right form.

If nothing happens at all, the GitHub App is not installed on the repository; ask your admin. On a public
repository, Spantail replies only to its owners, members, and collaborators.
