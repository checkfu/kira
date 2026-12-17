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
    <img alt="kira Issues" src=".github/assets/issues-dark.png" width="100%" />
  </a>
</p>

Issues, docs, designs, whiteboards, chat, code, automations, and bots share one SQLite database and one undoable history. Cloudflare runs ~$10–30/month for a small team; AI models are billed separately.

## Quick start

Requires [Bun](https://bun.sh) 1.4+ and [Node](https://nodejs.org) 24 (`.node-version`). Local development needs no account or API key, and nothing is set up before either command.

```sh
git clone https://github.com/checkfu/kira && cd kira
bun install
bun run deploy                    # put it on Cloudflare
```

It prints `{ app, door }`. Open `app`, sign in, and start your workspace: anyone on your Cloudflare account can. Save `door` (`<door URL>`) for AI apps, machines, and webhooks. To try it on your machine first, `bun run dev` prints the same (~1 min first start).

Deploying needs a Cloudflare account with Workers Paid, R2, and Zero Trust (free plan). The first run opens a browser to sign in to it. Run it again to update.

## Deploy

`bun run deploy` from your machine is the whole story. Your workspace is named for your username (`live_<you>`); the name only matters if you want a second, separate workspace, with `bun run deploy --stage <name>`. Every other argument goes to `alchemy deploy` as given.

On the first run it signs you in to Cloudflare (Alchemy's own browser sign-in, saved in your Alchemy profile) when this machine is not. Then it deploys the agents' service kira is tested against, [Checkfu](https://github.com/checkfu/checkfu), onto a stage of its own (`agents_<your stage>`), about two minutes, and gives its address and key to the deploy. Its connection is kept in `~/.config/kira/agents/<stage>`, apart from any Checkfu login of yours. Running `bun run deploy` again updates both. To use an agents' service you already run, set `CHECKFU_URL` and `CHECKFU_API_KEY` yourself and it is left alone. `bun run destroy` removes the workspace and not the agents' service.

To deploy from GitHub Actions instead, use the `deploy` workflow. It runs `bun run check` first:

```sh
gh workflow run deploy                # main
gh workflow run deploy -f ref=<sha>   # specific commit
```

For that, set the variable `KIRA_STAGE` and the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs Edit on Workers Scripts, Workers KV Storage, Workers R2 Storage, Secrets Store, and Access: Apps and Policies, plus Read on Access: Organizations and Account Settings. The workflow passes the agents' service by `CHECKFU_URL` and `CHECKFU_API_KEY` (secrets) when it has them, and the optional settings below as variables.

## Team and privacy

Sign-in in front of kira lets any address prove it is theirs; kira decides who is in. Everyone on the Cloudflare account it runs on can start the workspace and join it without an invitation, as they are when you deploy (someone added to the account later joins after the next `bun run deploy`, or by invitation). Anyone else is invited in **Settings → Members**; invites last 7 days. All members share equal permissions.

Members and bots see everything except direct messages, which stay private to their participants and their connected apps. The Cloudflare account owner has full access.

## Inbox

> **Your inbox only holds things that are waiting on you.**
>
> 1. **Questions for you:** a bot, automation or coding session of yours asks for a yes, someone asks you to decide a suggestion, or someone offers you their automation. *These leave by themselves when they're answered.*
> 2. **Work given to you:** you're assigned an issue, made lead of a project, or @mentioned in an issue, project, doc or table row, or an error on your issue came back. *These leave when you press Done.*
> 3. **Something of yours stopped:** your automation turned itself off or dropped triggers, your bot hit its monthly limit or one of its tasks stopped, or your coding session hit its spending limit. *These leave when you press Done, or by themselves once it runs again.*
>
> Chat keeps its own unread and mention counts. Everything else you can see on the thing itself.

The screen is one list, oldest first. Rows that are questions have no Done — they are answered on their own card or page.

## Bots and coding sessions

### Connect an AI app

kira serves MCP at `<door URL>/mcp` (also in **Settings → Connect an AI app**). For Claude Code:

```sh
claude mcp add --transport http kira <door URL>/mcp
```

The first call opens your browser to sign in and choose permissions. kira logs every action under **Bots**, where you can undo it.

### Agent service (hosted sessions and bots)

Built-in bots and hosted coding sessions run on [Checkfu](https://github.com/checkfu/checkfu) `0.0.7+`. Everything else works without it.

1. `bun run deploy` sets it up (see [Deploy](#deploy)); to use one you already run, set `CHECKFU_URL` and `CHECKFU_API_KEY` and deploy.
2. Add model keys in kira, under **Settings → AI models** — or set `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` when you run `checkfu deploy`. A key a workspace saves there wins over the deployment's own while it stands; where it says "a provider of your own", that is a provider the deployment can run with no built-in key for, described in the app (its turns count as unpriced under a spend limit, and it takes text only).

For built-in bots in `bun run dev`, set `KIRA_DOOR_URL` to a tunnel pointing at your local door. `KIRA_OWNER_EMAIL` names who a local run is signed in as (default `you@example.com`).

### Local machines

Run Claude Code or Codex on your own machine with your local logins. No API keys go in kira. Copy the setup commands from **Code → Machines**, or run them directly:

```sh
curl -fsSL https://releases.herdr.dev/core/install.sh | sh   # herdr-core
bun install
bun connector connect <door URL>
bun connector run                                            # reconnect
bun connector folder "<project>" <folder>                    # map a project
```

In git repos, each session runs in its own worktree (`kira/<session id>`) and never pushes. Run `bun connector --help` for options.

## Integrations

External services call `<door URL>`, not `app`.

### Webhooks from outside

- **GitHub:** Set `GITHUB_WEBHOOK_SECRET`, redeploy, and add a JSON webhook at `<door URL>/api/code/github` for Pull requests, Pull request reviews, Pull request review comments, Issue comments, and Check runs. PRs with `Fixes KIR-12` move issues automatically.
- **Automations:** Copy the webhook URL shown when you create an automation.

### Import

Set `TRACKER_API_URL` to the https GraphQL address an import reads from. Each import brings its own key and keeps it only while it runs.

### Email to an automation

Use a domain or unused subdomain on your Cloudflare account. Do not enable Email Routing on a domain with existing mail.

1. Set `KIRA_EMAIL_ADDRESS` (e.g. `kira@example.com`), deploy, and note the `mail` Worker name.
2. In Cloudflare **Email Routing**, enable the domain and turn on **Subaddressing**.
3. Route that address to the `mail` Worker (**Send to a Worker**).
4. Add an email trigger in kira and click **Make a new address**.

## Backup and upgrades

Download a JSON copy of everything the workspace holds in **Settings → Backup**, to keep or to take elsewhere. The app does not restore one: putting a backup into an empty workspace is its deployer's task, by leaving it in the bucket as `seed/backup.json` and calling the door's `POST /seed`. Uploaded files stay in R2.

Upgrades run migrations automatically. Back up first. Before each schema migration on Cloudflare, kira saves a 30-day recovery bookmark under `bookmarks/` in R2. To rewind:

```sh
bun apps/server/tools/rewind.ts --bucket <files bucket> --door <door URL> --bookmark <bookmark>
```

## When something fails

Server failures live in Cloudflare under **Workers & Pages → `kiraserver` → Observability**. Filter `$workers.outcome != ok` for uncaught errors, or `$metadata.level = error` for logged errors.

## Tests

```sh
bun run check          # format, lint, typecheck, and tests
bun run test           # tests only
bun run check:changed  # checks for changes on this branch
```
