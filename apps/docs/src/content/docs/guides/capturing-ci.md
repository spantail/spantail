---
title: Capturing agent activity in CI
description: Send Claude Code's activity from GitHub Actions to Spantail with an environment token.
---

Claude Code running in CI — with
[`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action) or
`claude -p` in a workflow step — can send its activity to Spantail as **yours**. Nobody can sign
in on a CI runner, so instead you issue an **environment token** and store it as a secret; Claude
Code then sends its activity over OpenTelemetry with that token.

CI is captured over **OpenTelemetry only**. The [Claude Plugin](/guides/tools/claude-plugin/) is
not set up in CI, and its hooks are not meant to run there.

## 1. Issue an environment token

1. In Spantail, open **Settings → Signed-in devices** and choose **Add environment token**.
2. Give it a label that tells you where it is placed, such as `GitHub Actions: my-repo`, and
   choose when it expires: after 30, 90 (the default), or 365 days, or never.
3. Copy the token. It is shown only once.

The token can only send activity — it cannot read anything — and what it sends is yours. Issue
one per place you put it, so you can revoke one without touching the others.

## 2. Store it as a secret

In the GitHub repository, open **Settings → Secrets and variables → Actions** and add a
repository secret, for example `SPANTAIL_INGEST_TOKEN`, with the token as its value.

## 3. Turn on telemetry in the workflow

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
          "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/v2/otlp",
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
    OTEL_EXPORTER_OTLP_ENDPOINT: https://<your-instance>/api/v2/otlp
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

## What is recorded

Each run is recorded as a session of yours, as described in
[What is captured from Claude Code](/guides/capturing-agents/#what-is-captured-from-claude-code):
tokens per model and kind, agent time, start and end, and the repository.

- **Its agent** is decided by the account Claude Code runs with: an API key (`ANTHROPIC_API_KEY`)
  goes to your **Claude Code - API** agent, a subscription sign-in to that seat's agent.
- **Where it goes** follows the [usual rules](/guides/capturing-agents/#where-sessions-go): a
  repository a workspace admin has linked to a project sends the session there, as long as you
  are a member of that workspace; otherwise it goes to **Other**.
- **Not recorded in CI**, since there are no hooks: the title, the branch, a bot name, and an
  explicit destination. Activity lost while Spantail was unreachable is not filled in later
  either, because the runner's transcript is gone once the job ends.

## Revoke or clean up

The token is listed under **Settings → Signed-in devices**, marked **Environment**, with its
expiry. Revoke it there to stop it at once — when you stop using it, or if it may have leaked —
and remove the secret from the repository. **Delete sessions** on the same row deletes what it
sent, in every workspace and in Other. Before it expires, issue a new token and replace the
secret.
