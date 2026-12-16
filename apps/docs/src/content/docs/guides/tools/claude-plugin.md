---
title: Claude plugin
description: Log work and create reports without leaving Claude Code.
---

After this page you can log work and create reports by asking Claude Code, and your Claude Code
sessions show their title, branch, and pull requests in Spantail.

## Install

You need Claude Code 2.1.143 or later, and a computer where you have
[signed in to Spantail](/guides/capturing-agents/#sign-in-on-a-machine). In Claude Code, run:

```
/plugin marketplace add spantail/spantail
/plugin install spantail@spantail
```

When asked for a scope, choose **user**, so the plugin works in every repository. Then restart Claude
Code. There is nothing to configure: the plugin uses the computer's sign-in.

## Log work

```
/spantail:log-work
```

Claude Code sums up the session you are in, suggests an entry, and asks you before saving it. The
session is linked to the entry. You can also say what to record:

```
/spantail:log-work fixed the login bug, 2h
/spantail:log-work #123 2h yesterday
```

With an issue or pull request number, the entry goes to the project its repository is
[linked to](/admin/github-repositories/), with the issue's title and labels.

## Create a report

```
/spantail:create-report weekly report for last week
```

Claude Code shows you the report before saving it. It can also send it to your teammates or to your own
inbox.

## Ask about your work

Ask in your own words, such as "Where did my time go last month?" or "How many tokens did my agents use
this week?". Two agents that come with the plugin look through your records: `spantail-work-analyst` for
your work entries, and `spantail-agent-activity-analyst` for your agents' activity. They only read.

## Choose where a repository's sessions go

To send a repository's sessions to a workspace and project of your choice, run this in it:

```
/spantail:link
```

It asks for the IDs of the workspace and the project; copy them with the copy buttons in Spantail's
sidebar. The choice is saved in the repository as a **link file** and applies to you.
`/spantail:link --shared` makes a file you can commit, so it applies to everyone who works in the
repository. Your own file wins over the shared one.

Without a link file, the repository's [usual destination](/guides/capturing-agents/#where-sessions-go)
applies.

## When something is missing

```
/spantail:doctor
```

It checks why sessions do not arrive, or land in the wrong place, and tells you what to fix.
