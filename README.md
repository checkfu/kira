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

`bun run deploy` signs you in to Cloudflare on the first run and deploys both kira and its agent service, [Checkfu](https://github.com/checkfu/checkfu) `0.0.10`. It deploys the latest release of kira (fetched into a temporary folder, never over your checkout) and prints which version; pass `--version <tag>` for a named release or `main` for its tip, or `--from-checkout` to deploy your working copy. Run it again to [update](#update), or pass `--stage <name>` for a separate workspace. To use an existing Checkfu instance, set `CHECKFU_URL` and `CHECKFU_API_KEY`. The deploy command warns if the host reports a different revision of Checkfu or omits its revision.

A deploy reads its settings from environment variables. Give them to every deploy: what depends on one is off again after a deploy without it.

| Setting | What it does |
| --- | --- |
| `CHECKFU_URL`, `CHECKFU_API_KEY` | Uses an agent service you already run. |
| `GITHUB_WEBHOOK_SECRET` | Takes a [GitHub webhook](#webhooks-from-outside) you set up by hand. At least 24 characters. |
| `KIRA_PREVIEW_DOMAIN` | Shows a session's [running app](#see-a-running-app-from-another-device) on other devices. |
| `KIRA_EMAIL_ADDRESS` | Takes [email that starts an automation](#email-to-an-automation). |
| `KIRA_DESIGN_BROWSER` | `on` draws designs for agents while nobody has them open. Cloudflare's Browser Run does it, which your account pays for past its free allowance. |
| `TRACKER_API_URL` | [Imports issues](#import-issues-from-a-tracker) from a tracker. |

To deploy from GitHub Actions instead:

```sh
gh workflow run deploy                # main
gh workflow run deploy -f ref=<sha>   # specific commit
```

In the repository, set the variable `KIRA_STAGE` (the stage to deploy) and the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The settings above go there too: `CHECKFU_URL`, `CHECKFU_API_KEY` and `GITHUB_WEBHOOK_SECRET` as secrets, the rest as variables. This way deploys no agent service: without `CHECKFU_URL` and `CHECKFU_API_KEY`, kira has no built-in bots or cloud sessions. `CLOUDFLARE_API_TOKEN` needs Edit on Workers Scripts, Workers KV Storage, Workers R2 Storage, Secrets Store, and Access: Apps and Policies, plus Read on Access: Organizations and Account Settings.

Start the workflow from `main`, even when `-f ref` selects another revision. Before the full test suite, the workflow reads the Cloudflare account members and the Zero Trust organization. Run `gh workflow run rehearsal-preflight.yml --ref main` to check those reads alone. This check does not verify Edit permissions or deploy anything.

Use `gh workflow run deploy --ref main -f rehearsal=try1` for a separate stage named `rehearsal_try1`. Rehearsals use the same Cloudflare account and omit the live workspace’s Checkfu connection, tracker, webhook, email, preview domain and design browser settings.

When the rehearsal is over, run `gh workflow run destroy-rehearsal.yml --ref main -f rehearsal=try1`. The copies bucket is retained. If Cloudflare reports `BucketNotEmpty`, verify the exact rehearsal bucket and preserve any files you need before emptying it. Run the destroy workflow again to finish removing the stage.

Only your account's own Zero Trust team can sign people in. After changing the team's domain, deploy again, or nobody can sign in.

## Team and privacy

Anyone on your Cloudflare account can start and join the workspace. That list is read when you deploy: after taking someone off the account, deploy again, or they can still join. Someone who has joined stays until they are removed in kira. Invite everyone else in **Settings → Members** (invites expire in 7 days). To keep out someone on your account who has not joined yet, invite them there and withdraw the invitation.

Everyone has a role. A viewer reads what a member can and changes nothing. A member does all the work there is. An admin also runs the workspace: people, model keys, GitHub, the workspace's own connections, public links, imports, and deleting for good. An owner also decides who is an owner. Whoever starts the workspace owns it, and it always has at least one owner. Making someone a viewer, or removing them, disconnects their agents and machines and stops what they had running.

Everyone in the workspace sees everything in it, except direct conversations and chats with bots. A direct conversation is for the people in it and their connected apps, and a chat with a bot is for its person. The Cloudflare account owner has full access.

A member can make a public link to a design or a doc, which opens that one thing without signing in. An admin can turn all of them off in **Settings → General**.

## Agents and coding sessions

Add model keys in **Settings → AI models** to enable built-in bots and cloud coding sessions. With an OpenAI key under **Pictures** there, a bot can make pictures once its person turns that on, on the bot's **Settings** tab. kira keeps that one key itself, sealed, and each picture counts against the bot's monthly limit.

### Connect an AI app

Point any MCP client at `<door URL>/mcp` (also in **Settings → Connect an AI app**):

```sh
claude mcp add --transport http kira <door URL>/mcp
```

Your browser opens to sign in and choose permissions. Actions appear under **Bots**, where you can undo them.

### Local machines

Run Claude Code, Codex and other coding agents on your own machine with your local logins. No API keys go to kira. Copy the setup commands from **Code → Machines**, or run these in a clone of this repository:

```sh
bun install
bun connector connect <door URL>
bun connector run                          # reconnect
bun connector folder "<project>" <folder>  # map a project
bun connector setup                        # read what may run here, and allow it
bun connector agent add "Claude Code (work)" --like claude --set CLAUDE_CONFIG_DIR=~/.claude-work  # a second account
bun connector mcp <door URL>               # give kira's tools to an agent that only starts local programs
```

A project's scripts and tool servers run on your machine only after you allow them there. `bun connector setup` shows each in full and asks: the setup script and the files it copies, the run and archive scripts, the tool servers, and then a browser for agents. If one changes, it has to be allowed again. It also turns two things on or off, both off at first: terminals from kira, with taking over a browser an agent has there, and commands from your bots.

Run one connector for each machine. If another one is started for the same machine, in a terminal or by the Mac app, the first stops and says so.

[Update](#update) the connector after each update of kira. **Code → Machines** shows each machine's version and says when one is older than kira.

In a Git repository each session works in a worktree of its own, on the branch `kira/<session id>`. Its changes stay on your machine until you, the session's owner, publish them from its page. That uses your own Git, with push access to `origin`, and a signed-in GitHub CLI (`gh`). Pushing to a pull request the session started from needs Git alone.

A project's scripts are told where they run: `KIRA_WORKTREE` is the session's folder, `KIRA_ROOT` your own checkout, `KIRA_BRANCH` and `KIRA_BASE` its branch and the commit it began at, and `KIRA_SESSION` its id. A run script also gets `KIRA_PORT`, the first of ten free ports. With several repositories these are the first one's, and `KIRA_REPO_<NAME>` is the folder of each.

#### Bots on your own computer

A bot runs on the agent service. One that you share with nobody can use your computer too, once it is connected as above. All of this is set on the **Settings** tab of the bot's page.

**Folders.** Give the bot a folder that is mapped to a project, and choose whether it only reads there, asks before each change, or changes files without asking. It works there only while you are in a conversation with it, and not on a day it was handed words from outside kira. What it reads goes to its model.

- It asks you before every command, whatever you chose. Commands also have to be turned on at the computer, with `bun connector setup`: each runs as you and can reach all that you can, not the folder alone.
- Files that may hold secrets, and Git's own folder, are never read or written.
- The bot's **Activity** tab lists what it did. A file it changed can be put back for 30 days.

**Running there.** Under **What it runs on**, pick your machine to run the bot's conversations with you, its check-ins and its schedules on Claude Code and the plan you are signed in to there. Other coding tools can't run a bot yet. It asks before each command and each change to a file, whatever you have allowed Claude Code there. None of your own Claude Code settings reach it, so a key or proxy kept only in them doesn't either. Whatever else starts it, such as a watch, a mention or a webhook, still runs on the agent service.

**Programs.** A bot that runs there can use tool servers on that computer. Add one, allow it at the computer with `bun connector setup`, then press **Check** and tick the tools the bot may have. You are asked before each use.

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

In a folder mapped to a project, a session starts in that project on this machine. Elsewhere, add `--tool claude` for your machine or `--host` for a cloud session. Starting and speaking wait for your yes in kira unless you trust the key and let it start sessions, in **Settings → Connect an AI app**; the command then fails and says where to answer.

Each `bot` and `session` command takes `--json`. Set both `KIRA_DOOR` (`<door URL>`) and `KIRA_KEY` to use a key without keeping it.

Without the connector, a script can talk to bots over HTTP, with the key as a bearer token:

| Call | What it does |
| --- | --- |
| `GET <door URL>/api/bots` | Lists the bots you may talk to. |
| `POST <door URL>/api/bots/<bot>/messages` | Starts a conversation, with `{"message": "…"}`. Answers its id as `chat`. |
| `POST <door URL>/api/bots/chats/<chat>/messages` | Says more in it. |
| `GET <door URL>/api/bots/chats/<chat>?wait=50` | Its `state` and what the bot `said`, waiting up to 50 seconds for it to be done. Pass the `position` it answers as `after` to read only what is new. |

Send an `Idempotency-Key` with a message, and sending it again starts nothing twice.

#### The Mac app

The Mac app holds kira in a window and the connector in the menu bar, so running a session here needs no terminal. Build it on a Mac with Xcode:

```sh
bun tools/desktop-build.ts   # dist/desktop/Kira.dmg
```

This copy is signed for the Mac that built it. Open the app, paste your workspace's address and sign in with your browser. Then choose **Start Connector** in the menu bar. Allowing what a project runs still takes `bun connector setup`, in a terminal.

#### See a running app from another device

A session’s **Preview** shows its app on the computer that runs it. To open it from a phone or another computer too, give kira a domain that serves nothing else:

1. Add an unused domain to the Cloudflare account kira is deployed to. Use a whole domain, not a subdomain, and never the one kira itself is on: an app under preview is code kira hasn’t checked.
2. Set `KIRA_PREVIEW_DOMAIN` to it (e.g. `example-previews.com`) and deploy. With an API token, give it Edit on DNS and Workers Routes, and Read on Zone, for that domain too.

Only the owner of the session can open it, until they press **Share with members**. Members then use it as its owner can, and it acts on the owner's computer. Viewers never can.

#### Import session scripts

A repository can carry its own setup, run and archive scripts, in a file named `.kira/worktree.json` at its root:

```json
{
  "setup_script": "bun install",
  "run_script": "bun run dev --port $KIRA_PORT",
  "archive_script": "docker compose down"
}
```

Each may be left out, and is at most 8,000 characters. Commit the file in a clone that is mapped to the project. While that machine is connected, choose **Review repository scripts on** that machine on the project's page, then **Apply scripts**. kira keeps a copy, so do that again after a change to the file.

## Integrations

External services call `<door URL>`, not `app`.

### Webhooks from outside

- **GitHub:** Open **Settings → GitHub** and press **Connect GitHub**. It makes an app of your workspace’s own on GitHub, and asks which repositories it is for. To set up a webhook by hand instead, set `GITHUB_WEBHOOK_SECRET`, redeploy, and add a JSON webhook at `<door URL>/api/code/github` for Pull requests, Pull request reviews, Pull request review comments, Issue comments, and Check runs. PRs mentioning `Fixes KIR-12` move issues automatically.
- **Automations:** Copy the webhook URL shown when you create an automation.

### Email to an automation

Use a domain or unused subdomain on your Cloudflare account without existing mail.

1. Set `KIRA_EMAIL_ADDRESS` (e.g. `kira@example.com`), deploy, and note the `mail` Worker name.
2. Enable **Email Routing** and **Subaddressing** in Cloudflare, then route that address to the `mail` Worker.
3. Add an email trigger in kira and click **Make a new address**.

### Import issues from a tracker

Set `TRACKER_API_URL` to the tracker's HTTPS GraphQL endpoint and deploy. **Settings → Import** then offers it, beside GitHub issues and the docs and chat exports, which need no setting.

## Backup and upgrades

### Update

1. Let the sessions and bots on your machines rest: answer what they ask, and let their turns end. A deploy can cut off a turn on an older connector, and updating a connector cuts off any.
2. Run `bun run deploy`.
3. Soon after, update the connector on each machine: stop it, run `git pull` and `bun install` in its clone, then start it again.

### Backups

kira backs the whole workspace up every day, as `dump/backup-<time>.ndjson` in its files bucket in R2. Every backup and every uploaded file is copied to a second bucket too, and a deleted file stays there for as long as a kept backup may name it. kira keeps the ten newest backups, the first of each hour for 48 hours, and the first of each day for 30 days. Both buckets are private: only someone with access to them in your Cloudflare account can read a backup.

Each person can download a backup of what they may read in **Settings → Backup**, without the uploaded files. To start an empty workspace from one, upload it to the files bucket as `seed/backup.ndjson` (one from an older kira, as `seed/backup.json`) and call `POST <door URL>/seed`.

**Export workspace**, there too, is one zip for other tools. It leaves out issues’ descriptions and comments, designs, whiteboards, chats with bots, coding sessions and anything archived.

### Restore a workspace

A workspace is restored only into an empty deployment, of the release that took the backup or a newer one. You need Cloudflare's `cf` command, signed in to the account that holds it.

1. Deploy kira under a stage that has no workspace yet. Don't open it: whoever opens it first starts a new workspace.
2. Put the workspace back. The buckets are the ones named `files` and `copies` for each stage (`cf r2 buckets list`). `--from` is the old deployment's `copies` bucket, or its `files` bucket.

   ```sh
   bun run restore --files <new files bucket> --copies <new copies bucket> --door <new door URL> --from <old copies bucket>
   ```

Use the restore command from the version deployed to the empty workspace. It checks the newest backup and asks the door whether the workspace is empty before uploading anything. It then copies the files, restores and names every file it could not find. Run one restore at a time per destination. People can use the workspace as soon as it is back, though a file may take longer to appear. If it fails, run it again. To use an older backup than the newest, add `--backup dump/backup-<time>.ndjson`. A backup over 300 MB is too large for `cf`: copy it to `seed/backup.ndjson` in the new files bucket another way and call `POST <door URL>/seed`.

A successful restore saves a receipt in `restore/receipt.sha256` in the files bucket. If the workspace already has data, the command can confirm an earlier success only when the backup and the files report both match that receipt. Older restores or a command interrupted before writing its receipt may need manual verification.

A restore doesn't bring back secrets, the agent service's keys, webhooks' signing secrets, the GitHub app or which devices get notices: set those up again. Public links stay off until an admin allows them again.

### Roll back an upgrade

A new release upgrades the database by itself. Before it does, kira notes a bookmark to go back to, under `bookmarks/` in the files bucket.

An older version of kira does not open a database that a newer one has upgraded, so a rollback deploys the older release first, then rewinds the database. You need Cloudflare's `cf` command, signed in to the account that holds the deployment.

1. Find the bookmark from before the upgrade: the newest `bookmarks/<time>-before-step-<number>.txt`. The file holds the bookmark. An upgrade goes ahead even if none could be noted: then give the time just before it in step 3, as `--at <time>` in place of `--bookmark`.

   ```sh
   cf r2 objects list --bucket-name <files bucket> --prefix bookmarks/
   cf r2 objects get bookmarks/<time>-before-step-<number>.txt --bucket-name <files bucket> --text
   ```

2. Deploy the older release. The workspace stays closed until the next step. A release from before the second bucket leaves that bucket where it is; the next upgrade makes a new one, which gets every file and the backups taken from then on.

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
