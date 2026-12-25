<p align="center">
  <a href="https://kira.io">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/logo-light.svg" />
      <img alt="kira" src=".github/assets/logo-light.svg" height="44" />
    </picture>
  </a>
</p>

<p align="center">
  <strong>Own your context.</strong><br />
  An open-source workspace for small teams optimizing for agents, self-hosted on Cloudflare.
</p>

<p align="center">
  <a href="https://kira.io">kira.io</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#deploy">Deploy</a> ·
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="https://kira.io">
    <img alt="kira issues" src=".github/assets/issues-dark.png" width="100%" />
  </a>
</p>

Issues, docs, designs, whiteboards, chat, code, automations, and bots share one SQLite database and one undoable history. Cloudflare runs ~$10–30/month for a small team; AI models are billed separately.

## Quick start

Requires [Bun](https://bun.sh) 1.4+ and [Node](https://nodejs.org) 24 (`.node-version`).

```sh
git clone https://github.com/checkfu/kira && cd kira
bun install
bun run deploy                    # deploy to Cloudflare
```

The command prints `{ app, door }`. Open `app` to sign in and start your workspace. Keep `door` (`<door URL>`) for AI apps, machines, and webhooks.

To try kira locally without a Cloudflare account, run `bun run dev` (~1 min first start). Set `KIRA_OWNER_EMAIL` to change your local sign-in (defaults to `you@example.com`), and `KIRA_DOOR_URL` to a tunnel pointing at your local door to run built-in bots locally.

## Deploy

Deploying requires a Cloudflare account with Workers Paid, R2, and free Zero Trust.

`bun run deploy` signs you in to Cloudflare on the first run and deploys both kira and its agent service, [Checkfu](https://github.com/checkfu/checkfu) `0.0.9`. It deploys the latest release of kira (fetched into a temporary folder, never over your checkout) and prints which version; pass `--version <tag>` for a named release or `main` for its tip, or `--from-checkout` to deploy your working copy. Run it again to update, or pass `--stage <name>` for a separate workspace. To use an existing Checkfu instance, set `CHECKFU_URL` and `CHECKFU_API_KEY` and redeploy; kira is tested against `0.0.9`, and a deploy onto another release says so.

To deploy from GitHub Actions instead:

```sh
gh workflow run deploy                # main
gh workflow run deploy -f ref=<sha>   # specific commit
```

Set variable `KIRA_STAGE` and secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. `CLOUDFLARE_API_TOKEN` needs Edit on Workers Scripts, Workers KV Storage, Workers R2 Storage, Secrets Store, and Access: Apps and Policies, plus Read on Access: Organizations and Account Settings.

Agents see a design as an open page draws it. To let them see one with nobody there, set `KIRA_DESIGN_BROWSER=on` and deploy: designs are then drawn by Cloudflare's Browser Run, which your account pays for past its free allowance. It is off by default.

Only your account's own Zero Trust team can sign people in. After changing the team's domain, deploy again, or nobody can sign in.

## Team and privacy

Anyone on your Cloudflare account can start and join the workspace. That list is read when you deploy: after taking someone off the account, deploy again, or they can still join. Someone who has joined stays until they are removed in kira. Invite everyone else in **Settings → Members** (invites expire in 7 days). To keep out someone on your account who has not joined yet, invite them there and withdraw the invitation.

Everyone has a role. A viewer reads everything and changes nothing. A member does all the work there is. An admin also runs the workspace: people, connected services, keys, backups and imports. An owner also decides who is an owner. Whoever starts the workspace owns it, and it always has at least one owner. Making someone a viewer, or removing them, disconnects their agents and machines and stops what they had running.

Members and bots see everything except direct messages, which stay private to participants and their connected apps. The Cloudflare account owner has full access.

## Agents and coding sessions

Add model keys in **Settings → AI models** to enable built-in bots and hosted coding sessions. With an OpenAI key under **Pictures** there, a bot can make pictures once its person turns that on, on its page. kira keeps that one key itself, sealed, and each picture counts against the bot's monthly limit.

### Connect an AI app

Point any MCP client at `<door URL>/mcp` (also in **Settings → Connect an AI app**):

```sh
claude mcp add --transport http kira <door URL>/mcp
```

Your browser opens to sign in and choose permissions. Actions appear under **Bots**, where you can undo them.

### Local machines

Run Claude Code or Codex on your own machine with your local logins. No API keys go in kira. Copy the setup commands from **Code → Machines**, or run:

```sh
bun install
bun connector connect <door URL>
bun connector run                          # reconnect
bun connector folder "<project>" <folder>  # map a project
bun connector agent add "Claude Code (work)" --like claude --set CLAUDE_CONFIG_DIR=~/.claude-work  # a second account
bun connector mcp <door URL>               # give kira's tools to an agent that only starts local programs
```

#### Scripts

A script can talk to your bots and run your coding sessions. Make a key for it in **Settings → Connect an AI app**, then keep it on the machine the script runs on:

```sh
bun connector key <door URL>                 # asks for the key, or reads it from standard input
bun connector bot list
bun connector bot say Max "Is main green?"   # prints the conversation's id
bun connector bot wait <conversation>        # prints the answer once the bot is done
```

The same key starts and follows coding sessions:

```sh
bun connector session start "Fix the login test" --dir <folder>   # prints the session's id
bun connector session show <session> --follow                     # prints replies until its agent rests
bun connector session say <session> "Now the docs"
bun connector session stop <session>                              # one this key started; it can be told more
bun connector session list
```

In a folder mapped to a project, a session starts in that project on this machine. Elsewhere, add `--tool claude` for your machine or `--host` for a hosted session. Starting and speaking wait for your yes in kira unless you trust the key and let it start sessions, under **Bots**; the command then fails and says where to answer.

Each `bot` and `session` command takes `--json`. Set `KIRA_DOOR` and `KIRA_KEY` to use a key without keeping it. Without the connector, call `<door URL>/api/bots` with the key as a bearer token.

#### The Mac app

The Mac app holds kira in a window and the connector in the menu bar, so running a session here needs no terminal. Build it on a Mac with Xcode:

```sh
bun tools/desktop-build.ts   # dist/desktop/Kira.dmg
```

This copy is signed for the Mac that built it. Open the app, paste your workspace's address and sign in with your browser. Then choose **Start Connector** in the menu bar. Allowing a project's own scripts still takes `bun connector setup`.

Repository sessions use isolated Git worktrees (`kira/<session id>`). Changes stay local by default. As the session owner, you can publish in two ways.

- While the agent is listening and idle, ask it to open a pull request. The request tells it to commit and push any remaining edits first.
- After the session ends, ask the connector to push existing commits. Uncommitted edits stay in the worktree.

Opening a pull request requires local Git with push access to `origin` and a signed-in GitHub CLI (`gh`). The connector can update an existing pull request in the same repository with Git alone. Run `bun connector --help` for options.

#### See a running app from another device

A session’s **Preview** shows its app on the computer that runs it. To open it from a phone or another computer too, give kira a domain that serves nothing else:

1. Add an unused domain to the Cloudflare account kira is deployed to. Use a whole domain, not a subdomain, and never the one kira itself is on: an app under preview is code kira hasn’t checked.
2. Set `KIRA_PREVIEW_DOMAIN` to it (e.g. `example-previews.com`) and deploy. With an API token, give it Edit on DNS and Workers Routes, and Read on Zone, for that domain too.

Only the owner of the session can open it, unless they share that run with members. Viewers never can.

#### Import session scripts

Commit a regular file named `.kira/worktree.json` at the repository root. It can contain either or both of these fields.

```json
{
  "setup_script": "echo ready",
  "archive_script": "echo finished"
}
```

Use nonblank commands up to 8,000 characters each. The file can be at most 64 KiB. On the project page, choose **Review repository scripts** on your mapped machine. Check the folder, commit and proposed changes before choosing **Apply scripts**. The connector reads only the checked-out commit. Repeat the review to import later edits.

Import leaves omitted fields, run commands and copy patterns alone. Remove scripts in project settings. Sessions use the saved settings, and the machine owner approves each changed script before use. A local `.worktreeinclude` still takes precedence over project copy patterns.

## Integrations

External services call `<door URL>`, not `app`.

### Webhooks from outside

- **GitHub:** Open **Settings → GitHub** and press **Connect GitHub**. It makes an app of your workspace’s own on GitHub, and asks which repositories it is for. To set up a webhook by hand instead, set `GITHUB_WEBHOOK_SECRET`, redeploy, and add a JSON webhook at `<door URL>/api/code/github` for Pull requests, Pull request reviews, Pull request review comments, Issue comments, and Check runs. PRs mentioning `Fixes KIR-12` move issues automatically.
- **Automations:** Copy the webhook URL shown when you create an automation.

### Notices while kira is closed

Each person turns them on for a device in **Settings → Notifications**. On an iPhone or iPad, add kira to the Home Screen first and open it from there. They need no setup: the first deploy makes the key that signs them. kira sends them, sealed for the device, through its browser’s own push service.

### Email to an automation

Use a domain or unused subdomain on your Cloudflare account without existing mail.

1. Set `KIRA_EMAIL_ADDRESS` (e.g. `kira@example.com`), deploy, and note the `mail` Worker name.
2. Enable **Email Routing** and **Subaddressing** in Cloudflare, then route that address to the `mail` Worker.
3. Add an email trigger in kira and click **Make a new address**.

To import issues from an external tracker, set `TRACKER_API_URL` to its HTTPS GraphQL endpoint.

## Backup and upgrades

Download a personal backup in **Settings → Backup**. It excludes direct conversations you’re not part of and other people’s chats with bots. What was said in coding sessions and in chats with bots is kept in the workspace’s database, for search, and is in its backups. Uploaded files stay in R2, each in two buckets, `Files` and `Copies`. For full workspace recovery, contact the deployer. To seed an empty workspace with your copy, upload it to R2 as `seed/backup.ndjson` (one from an older kira, as `seed/backup.json`) and call `POST <door URL>/seed`.

**Export workspace**, there too, is one zip for other tools, of what you can read: docs in folders as they are here and channels, as Markdown; tables and issues, as CSV; and the files they name. **Download all docs** is the docs alone. An issue’s description and comments, designs, whiteboards, chats with bots, coding sessions and anything archived are left out of both.

kira also backs the whole workspace up every day, as `dump/backup-<time>.ndjson` in R2. Every backup and every file is copied to the `Copies` bucket too, and a deleted file stays there for as long as a kept backup may name it.

### Restore a workspace

A workspace is restored only into an empty deployment. You need Cloudflare's `cf` command, signed in to the account that holds it.

1. Deploy kira under a stage that has no workspace yet. Don't open it: whoever opens it first starts a new workspace.
2. Put the workspace back. The buckets are the ones named `files` and `copies` for each stage (`cf r2 buckets list`). `--from` is the old deployment's `copies` bucket, or its `files` bucket.

   ```sh
   bun run restore --files <new files bucket> --copies <new copies bucket> --door <new door URL> --from <old copies bucket>
   ```

It checks the newest backup, copies the files, restores and names every file it could not find. Nobody can use the workspace until it finishes. If it fails, run it again. A backup over 300 MB is too large for `cf`: copy it to `seed/backup.ndjson` in the new files bucket another way and call `POST <door URL>/seed`.

A restore doesn't bring back secrets, the agent service's keys, the GitHub app or which devices get notices: set those up again.

Upgrades run migrations automatically; back up first. Before each schema migration on Cloudflare, kira saves a 30-day recovery bookmark under `bookmarks/` in R2.

### Roll back an upgrade

An older version of kira does not open a database that a newer one has upgraded, so a rollback deploys the older release first, then rewinds the database. You need Cloudflare's `cf` command, signed in to the account that holds the deployment.

1. Find the bookmark from before the upgrade: the newest `bookmarks/<time>-before-step-<number>.txt`. The file holds the bookmark.

   ```sh
   cf r2 objects list --bucket-name <files bucket> --prefix bookmarks/
   cf r2 objects get bookmarks/<time>-before-step-<number>.txt --bucket-name <files bucket> --text
   ```

2. Deploy the older release. The workspace stays closed until the next step.

   ```sh
   bun run deploy --version <tag>
   ```

3. Rewind the database.

   ```sh
   bun apps/server/tools/rewind.ts --bucket <files bucket> --door <door URL> --bookmark <bookmark>
   ```

If you rewind first, the newer version upgrades the database again as it restarts. Everything written since the bookmark is lost, except files. The rewind notes a bookmark that takes it back, as `bookmarks/<time>-before-rewind.txt`. Bookmarks last 30 days. Releases from before kira refused a newer database can open it and fail in other ways, so rewind at once.

## Tests

```sh
bun run check          # format, lint, typecheck, and tests
bun run test           # tests only
bun run check:changed  # checks for changes on this branch
```

[CONTRIBUTING.md](CONTRIBUTING.md) says how to run kira while you change it, and what a pull request shows.
