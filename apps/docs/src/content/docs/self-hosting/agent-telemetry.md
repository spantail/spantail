---
title: Sending from CI, bots, and collectors
description: Send agent activity from places where nobody can sign in — CI, servers, and your own OpenTelemetry collector.
---

After this page you can send agent activity to Spantail from places where `spantail signin` does not
work: CI, a server or a bot, and the OpenTelemetry collector your organization already runs. On a
person's own computer, [signing in](/guides/capturing-agents/) does all of this.

## Choose a token

All activity is sent with someone's token, and it is recorded as that person's. Activity that belongs to
nobody is not recorded.

- **An environment token** — for CI and other places where nobody signs in. Issue it yourself under
  **Settings → Devices & apps**; see [below](#1-issue-an-environment-token).
- **A shared server** is treated like a computer: whoever signs in on it, the activity is theirs.

## Claude Code in GitHub Actions

Claude Code running in CI — with
[`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action) or
`claude -p` in a workflow step — can send its activity to Spantail as **yours**. Nobody can sign
in on a CI runner, so instead you issue an **environment token** and store it as a secret; Claude
Code then sends its activity over OpenTelemetry with that token.

CI is captured over **OpenTelemetry only**. The [Claude plugin](/guides/tools/claude-plugin/) is
not set up in CI, and its hooks are not meant to run there.

### 1. Issue an environment token

1. In Spantail, open **Settings → Devices & apps** and choose **Add token**.
2. Give it a label that tells you where it is placed, such as `GitHub Actions: my-repo`, and
   choose when it expires: after 30, 90 (the default), or 365 days, or never.
3. Copy the token. It is shown only once.

The token can only send activity — it cannot read anything — and what it sends is yours. Issue
one per place you put it, so you can revoke one without touching the others.

### 2. Store it as a secret

In the GitHub repository, open **Settings → Secrets and variables → Actions** and add a
repository secret, for example `SPANTAIL_INGEST_TOKEN`, with the token as its value.

### 3. Turn on telemetry in the workflow

Set Claude Code's telemetry variables, with the token as a static `Authorization` header read
from the secret. Replace `<your-instance>` with your Spantail address.

With `claude-code-action`, pass them through its `settings` input:

```yaml
- uses: anthropics/claude-code-action@v1
  with:
    anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
    settings: |
      {
        "env": {
          "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
          "OTEL_LOGS_EXPORTER": "otlp",
          "OTEL_METRICS_EXPORTER": "otlp",
          "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
          "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/otlp",
          "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer ${{ secrets.SPANTAIL_INGEST_TOKEN }}",
          "OTEL_METRICS_INCLUDE_REPOSITORY": "true",
          "OTEL_METRIC_EXPORT_INTERVAL": "10000"
        }
      }
```

Running `claude -p` yourself, set them on the step:

```yaml
- run: claude -p "Fix the failing test"
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
    CLAUDE_CODE_ENABLE_TELEMETRY: "1"
    OTEL_LOGS_EXPORTER: otlp
    OTEL_METRICS_EXPORTER: otlp
    OTEL_EXPORTER_OTLP_PROTOCOL: http/json
    OTEL_EXPORTER_OTLP_ENDPOINT: https://<your-instance>/api/otlp
    OTEL_EXPORTER_OTLP_HEADERS: Authorization=Bearer ${{ secrets.SPANTAIL_INGEST_TOKEN }}
    OTEL_METRICS_INCLUDE_REPOSITORY: "true"
    OTEL_METRIC_EXPORT_INTERVAL: "10000"
```

- Spantail accepts **logs and metrics**; leave `OTEL_TRACES_EXPORTER` unset.
- `OTEL_METRICS_INCLUDE_REPOSITORY` adds the repository URL, which decides where the session
  goes.
- `OTEL_METRIC_EXPORT_INTERVAL` shortens the metrics interval from its default of 60 seconds.
  Claude Code tries to send what is left when it exits, but a CI job is short-lived, and a
  runner that is stopped before Claude Code exits loses what was not sent.

### What is recorded

Each run is recorded as a session of yours, as described in
[What is recorded](/guides/capturing-agents/#what-is-recorded):
tokens per model and kind, agent time, start and end, and the repository.

- **Its agent** is decided by the account Claude Code runs with: an API key (`ANTHROPIC_API_KEY`)
  goes to your **Claude Code - API** agent, a subscription sign-in to that seat's agent.
- **Where it goes** follows the [usual rules](/guides/capturing-agents/#where-sessions-go): a
  repository a workspace admin has linked to a project sends the session there, as long as you
  are a member of that workspace; otherwise it goes to **Other**.
- **Not recorded in CI**, since there are no hooks: the title, the branch, a bot name, and an
  explicit destination. Activity lost while Spantail was unreachable is not filled in later
  either, because the runner's transcript is gone once the job ends.

### Revoke or clean up

The token is listed under **Environment tokens** on **Settings → Devices & apps**, with its
expiry. Revoke it from its ⋯ menu to stop it at once — when you stop using it, or if it may have leaked —
and remove the secret from the repository. **Delete its sessions…** in the same menu deletes what it
sent, in every workspace and in Other. Before it expires, issue a new token and replace the
secret.

## Bots

A **bot** — an agent that acts on its own, such as an Orca bot — is yours: its activity is part of
your agent activity, sent with your ingest token, and it belongs to no workspace. A bot is known by
the name it gives itself when it reports its session: the `botName` field of the
[session ingest API](/api/agent-session-ingest/), the endpoint the plugin's hooks also use.
Sessions it ran show the bot's name next to the agent, to everyone who can see them.

- **Where its activity goes** follows the same rules as any other session. A bot that runs outside
  any repository, or wants a particular place, names its destination in the same report
  (`workspaceId`, and optionally `projectId`); otherwise the repository decides, or the session
  goes to Other.
- **To name a bot** that runs Claude Code or Codex on a signed-in machine, set `SPANTAIL_BOT_NAME` in the
  environment it starts the agent in.
- **A bot's name arrives only with the hooks.** Activity that reaches Spantail only over
  OpenTelemetry — such as [CI](#claude-code-in-github-actions) — cannot name a bot, and shows as yours
  without one.
- **To stop a bot**, revoke the token it sends with. Bots cannot be renamed; a bot that reports
  another name shows under that name.

## Configure OpenTelemetry by hand

Signing in writes these settings for you. To set them yourself — on a machine where you cannot
run the sign-in client, for example — add them to the `env` of your Claude Code **user**
settings (`~/.claude/settings.json`); Claude Code ignores them in a repository's settings.

```json
{
  "env": {
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_LOGS_EXPORTER": "otlp",
    "OTEL_METRICS_EXPORTER": "otlp",
    "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/otlp",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer <ingest token>",
    "OTEL_METRICS_INCLUDE_REPOSITORY": "true"
  }
}
```

- The token is an **ingest token**, obtained by signing in on the machine (see
  [Signing in on a machine](/api/connect/) in the API Reference to do it with `curl`). Written
  this way it sits in the settings file in plain text, so keep that file out of anything shared.
- Spantail accepts **logs and metrics**, in JSON (`http/json`) or protobuf (`http/protobuf`),
  optionally gzip-compressed. Traces are not accepted: leave `OTEL_TRACES_EXPORTER` unset.
- `OTEL_METRICS_INCLUDE_REPOSITORY` adds the repository URL, which Claude Code leaves out by
  default.

### Codex

For Codex, add an `[otel]` section to your Codex **user** configuration (`config.toml` in
`~/.codex`, or in `$CODEX_HOME` when set); Codex ignores it in a repository's configuration.
Codex takes the full logs address, including `/v1/logs`:

```toml
[otel]
exporter = { otlp-http = { endpoint = "https://<your-instance>/api/otlp/v1/logs", protocol = "json", headers = { "authorization" = "Bearer <ingest token>" } } }
```

Spantail accepts Codex's **logs** only; leave Codex's trace and metrics exporters pointed
elsewhere or off. As for Claude Code, a token written this way sits in the file in plain text.

### Send a copy from your own collector

If your organization already collects Claude Code's telemetry with an OpenTelemetry Collector,
add Spantail as a second destination there instead of changing each machine — for example with
an `otlphttp` exporter:

```yaml
exporters:
  otlphttp/spantail:
    endpoint: https://<your-instance>/api/otlp
    headers:
      Authorization: Bearer ${env:SPANTAIL_INGEST_TOKEN}
service:
  pipelines:
    logs:
      exporters: [otlphttp/spantail] # alongside your existing exporters
    metrics:
      exporters: [otlphttp/spantail]
```

Forward metrics as Claude Code exports them, with **delta** temporality: agent time in metrics
converted to cumulative is ignored.

The token, not anything in the telemetry, decides whose sessions they are. Send one person's
activity with that person's token: a collector that serves several people needs a separate
route to Spantail for each of them.
