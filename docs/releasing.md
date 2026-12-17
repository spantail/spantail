# Releasing

The canonical reference for **how Spantail is versioned and released**. It is a companion to
[`CONTRIBUTING.md`](../CONTRIBUTING.md) (how we work) and [`conventions.md`](./conventions.md)
(conventions and Definition of Done); where a rule lives there, this doc links rather than restating it.

## Versioning (SemVer)

The product — the web app — is versioned with [Semantic
Versioning](https://semver.org/), tracked by **git tags `vX.Y.Z`** plus a **GitHub Release** per
tag. The git tag is the source of truth for the product version, and the auto-generated GitHub
Release notes are the source of truth for the changelog (there is no `CHANGELOG.md`).

Bump rules:

- **patch** (`v1.3.0` → `v1.3.1`) — small improvements and bug fixes.
- **minor** (`v1.3.0` → `v1.4.0`) — new features, backward compatible.
- **major** (`v1.x` → `v2.0.0`) — a breaking change. From `v2.0.0` on, a breaking API change ships
  as a new API version alongside the old one (`/api/v3` next to `/api/v2`); see
  [`conventions.md`](./conventions.md#architecture-invariants).

Releases started at `v0.1.0`. While in `0.x`, breaking changes were a minor bump (the SemVer `0.x`
convention); `v1.0.0` was the first stable release.

Notes:

- `version` in `apps/web/package.json` declares the product version, and is bumped before the tag is
  cut. An instance shows it as its own version when its build has no git tags to read, which is the
  case for a repository made by the Deploy to Cloudflare button. The `Release` workflow refuses a tag
  that does not match it.
- `version` in `packages/cli/package.json` is the npm version of the published `spantail` CLI — a
  separate axis, described below.

### `v2.0.0`

`v2.0.0` is the V2 release, which reworks the agent-activity model (see
[`data-model.md`](./data-model.md#domain-agent-activity)). It is developed on the `v2` branch,
where pull requests for V2 are opened, and released by merging `v2` into `main` and tagging
`v2.0.0` on `main` as in [Cutting a release](#cutting-a-release). It replaces main's V1 API
(`/api/v1`, which answers `410 gone`) with `/api/v2` (see
[`conventions.md`](./conventions.md#architecture-invariants)), so CLI `2.0.0` ships with it,
and it migrates V1 AI agent sessions to the V2 model (see
[`data-model.md`](./data-model.md#migration-from-v1)). Upgrading an instance to it has its own steps,
including a dry run for very large instances (see
[`deploy.md`](./deploy.md#upgrading-to-v200)).

The V2 documentation is published from [`spantail/docs`](https://github.com/spantail/docs) at
v2docs.spantail.com until then, while docs.spantail.com keeps serving the V1 docs from `apps/docs`
on `main`. Two things are switched to docs.spantail.com at the release:

- The documentation site's domain, as described in the
  [README of `spantail/docs`](https://github.com/spantail/docs#switch-to-docsspantailcom-at-the-v20-release).
- The app's help links: `DOCS_ORIGIN` in `apps/web/src/client/lib/docs.ts`, on `v2` before it is
  merged into `main`.

`main` keeps V1 maintenance only — bug fixes, security fixes and dependency updates — and avoids
schema changes, whose migration numbers would collide with `v2`'s. Nothing flows from `v2` to `main`
until the release.

#### Syncing `main` into `v2`

`main` is merged into `v2` periodically, so V1 fixes reach V2 and the release merge stays small.
The sync is a pull request merged with a **merge commit**, so the history of `main` is kept on `v2`
and the next sync starts from it. This is the one pull request into `v2` that is not squashed; the
`protect-v2` ruleset allows both methods for this reason.

1. Open a pull request from `main` into `v2`:
   ```bash
   gh pr create --base v2 --head main --title "chore: sync main into v2"
   ```
2. If it conflicts, resolve on a branch cut from `v2` and open the pull request from it instead.
   Sign off the merge commit (see [`CONTRIBUTING.md`](../CONTRIBUTING.md)):
   ```bash
   git switch -c sync/main-into-v2 origin/v2
   git merge --signoff origin/main   # resolve conflicts, then commit
   git push -u origin sync/main-into-v2
   gh pr create --base v2 --title "chore: sync main into v2"
   ```
   `apps/docs` exists only on `main`: keep it deleted, and bring a fix that also applies to V2 to
   `spantail/docs`. `main` is still a pnpm workspace: git follows the moved files, but a dependency
   update has to be made again in the project that uses it (the root, `apps/web`, or `packages/cli`).
   If `main` added a migration, delete `v2`'s colliding migrations and regenerate them on top of it
   with `pnpm db:generate` rather than renumbering files by hand.
3. Merge with **Create a merge commit**, never squash:
   ```bash
   gh pr merge <number> --merge
   ```

## Cutting a release

1. Ensure `main` is green (CI passing) and includes everything for this release.
2. Pick the next version per the rules above, and set it as `version` in `apps/web/package.json` on
   `main`. (On `v2` it already is `2.0.0`.)
3. Tag the release commit on `main` and push the tag:
   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
4. The [`Release` workflow](../.github/workflows/release.yml) re-runs `lint` / `typecheck` / `test`
   on the tagged commit, then creates the GitHub Release with auto-generated notes. Review and
   polish the notes. **If the release changes `apps/web/wrangler.jsonc`, say what to copy over**:
   an instance made by the Deploy to Cloudflare button keeps its own `wrangler.jsonc` when it
   upgrades (see [`apps/web/README.md`](../apps/web/README.md#upgrading)).

Release notes are generated from merged PRs and grouped by label
([`.github/release.yml`](../.github/release.yml)), so **label PRs** (`bug`, `enhancement`, …) for
good categorization.

## Releasing the CLI

The `spantail` CLI is published to npm on its **own track**: `cli-vX.Y.Z` tags, versioned by
`packages/cli/package.json`. Its version says nothing about the server version — the two are
independent, joined only by the `/api/v2` contract (see
[`conventions.md`](./conventions.md)). SemVer here describes the CLI's own commands and output.

1. Bump `version` in `packages/cli/package.json` and commit it on `main`.
2. Tag that commit and push:
   ```bash
   git tag cli-vX.Y.Z
   git push origin cli-vX.Y.Z
   ```
3. The [`Release CLI` workflow](../.github/workflows/cli-release.yml) refuses to publish unless the
   tag matches the declared version, then runs `lint` / `typecheck` / `test` and publishes.

A pre-release — `X.Y.Z-<label>.N`, such as `2.0.0-alpha.1` — follows the same steps on the branch it
is cut from (`v2` for V2's alpha, beta, and release candidates), tagged `cli-vX.Y.Z-<label>.N`. The
workflow publishes it under npm's `next` dist-tag, so `npm install --global spantail@next` installs it
while `latest` stays on the last release.

There is no GitHub Release and no `CHANGELOG.md` for the CLI: npm's version list is the record.

Publishing uses npm **trusted publishing** — no `NPM_TOKEN` secret. npm mints a short-lived token
from the workflow's OIDC identity and attaches a provenance attestation. This binds the npm package
to one workflow file **by name**, so `.github/workflows/cli-release.yml` must not be renamed; the
trusted publisher registered on npmjs.com for the `spantail` package names it exactly.

When the CLI starts relying on an endpoint or field that only a newer server provides, raise
`MIN_SERVER_VERSION` in `packages/cli/src/version.ts` in the same change. The CLI warns (never
blocks) when it is pointed at a server older than that.

## Deploying

A tag (a release) and a deploy are **independent** steps; the repository is instance-agnostic.

- **App (`apps/web`)** — deploying to your own Cloudflare account is a self-hosting task. See the
  [Setup Guide](https://docs.spantail.com/self-hosting/). The project does not deploy any
  specific instance from this repository. For the hands-on commands — including the **migration-bearing
  upgrade** flow and backup/rollback — see [`deploy.md`](./deploy.md).
- **Docs** — the documentation site is released from its own repository,
  [`spantail/docs`](https://github.com/spantail/docs), independent of `v*` version tags.
