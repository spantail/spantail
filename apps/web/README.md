# Spantail web app

The Spantail Worker: the REST API, the MCP endpoint, and the web app. This directory stands on its
own — it installs, builds, migrates, and deploys without anything outside it — because the
**Deploy to Cloudflare** button copies it, and only it, into a repository of your own.

In [spantail/spantail](https://github.com/spantail/spantail) it is `apps/web`; development happens
there. The rest of this page is for a repository the button created.

## Your copy

- **Configuration** is in `wrangler.jsonc`. The button wrote your Worker name, database ID, and
  bucket name into it. Edit the file and push to change it.
- **Secrets** are in the Cloudflare dashboard, under the Worker's **Settings → Variables and
  Secrets**, never in the repository. [`.dev.vars.example`](./.dev.vars.example) lists every one,
  with what the optional ones turn on.
- **Every push to the production branch deploys.** Workers Builds runs `pnpm run build`, then
  `pnpm run deploy`, which applies new database migrations before it deploys the Worker.

## Upgrading

Your copy shares no history with spantail/spantail, so **Sync fork** and `git merge` do not work.
Replace its files with those of the release instead, and keep your `wrangler.jsonc`.

1. Read the [release notes](https://github.com/spantail/spantail/releases) for anything to do by
   hand, and back up the database:

   ```bash
   pnpm install
   pnpm exec wrangler d1 export DB --remote --output=../spantail-backup.sql
   ```

2. In a clean checkout of your repository, take the release (`v2.1.0` here):

   ```bash
   git fetch --depth 1 https://github.com/spantail/spantail.git tag v2.1.0
   git read-tree --reset -u v2.1.0:apps/web
   git checkout HEAD -- wrangler.jsonc
   ```

   This overwrites changes you made to any other file. `git diff --cached` shows what changed.

3. Compare your configuration with the release's, and copy over what is new, such as a binding. Your
   own names and IDs stay:

   ```bash
   git diff HEAD:wrangler.jsonc v2.1.0:apps/web/wrangler.jsonc
   ```

4. Commit and push. Workers Builds migrates the database and deploys.

   ```bash
   git add --all
   git commit -m "Upgrade to v2.1.0"
   git push
   ```

To go back, restore the database (from the backup, or with
[D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)), then revert the
commit and push.
