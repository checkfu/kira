# Kira

An open-source workspace for small teams and bots, self-hosted on Cloudflare.

Issues, projects, chat, docs, tables, designs, whiteboards, coding sessions, and automations share one undoable history. Cloudflare runs ~$10–30/month for a small team; AI models are billed separately.

## Requirements

- [Bun](https://bun.sh) 1.4+ and [Node](https://nodejs.org) 24 (`.node-version`). That is all `bun run dev` needs: no account, no key.
- To deploy: a Cloudflare account with Workers Paid, R2, and Zero Trust (free plan). Set `KIRA_COLLECTOR=off` to omit the Tail Worker (free Workers is untested).

## Quick start

```sh
bun install
cp .env.example .env              # set KIRA_OWNER_EMAIL (any address works locally)
bun run dev                       # local dev (~1 min first start), nothing to sign up for
bun run deploy --stage live_you   # deploy to Cloudflare behind Access
```

`dev` and `deploy` print `{ app, door }`, as the last line of the start's output. Open the printed `app` address (its local port varies: a port in use moves everything up by one). Locally you are signed in as `KIRA_OWNER_EMAIL` without a password; deployed, Cloudflare Access signs you in. Then claim the workspace or restore a backup. Save the `door` URL for AI apps, machines, and webhooks: it is `<door URL>` below.

Locally, without an agent service (below), bots and hosted coding sessions are off, and so is an automation that runs as a bot: everything else works.

Use one stage name per workspace. A different stage deploys a separate, empty workspace.

## Production deploys

Deploy live workspaces through the `deploy` GitHub Actions workflow, not a local checkout:

```sh
gh workflow run deploy                                   # main
gh workflow run deploy -f ref=<sha>                      # specific commit
gh workflow run deploy -f ref=<branch> -f rehearsal=try1 # isolated rehearsal_try1
```

It runs `bun run check` before deploying. Remove a rehearsal with `gh workflow run destroy-rehearsal.yml -f rehearsal=try1`, which can only reach stages named `rehearsal_…`.

A deploy can take up to five minutes to reach an open workspace: Cloudflare lets a running Durable Object finish on its old code for that long (Alchemy's `codeUpdateStrategy`, left at its default). Open pages and machines lose their line when it moves, and connect again by themselves.

Set these in GitHub Actions (see [`.env.example`](.env.example)):

- Required: variable `KIRA_STAGE`; secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `KIRA_OWNER_EMAIL`
- Optional variables: `KIRA_ACCESS_TEAM` (your Access team's address, `https://your-team.cloudflareaccess.com`: only its sign-ins are then believed), `KIRA_ALLOW`, `KIRA_COLLECTOR`, `KIRA_EMAIL_ADDRESS`, `TRACKER_API_URL`
- Optional secrets: `CHECKFU_URL`, `CHECKFU_API_KEY`, `GITHUB_WEBHOOK_SECRET`

`CLOUDFLARE_API_TOKEN` needs Edit on Workers Scripts, Workers KV Storage, Workers R2 Storage, Secrets Store, and Access: Apps and Policies, plus Read on Access: Organizations.

## Team and privacy

Set `KIRA_ALLOW` to comma-separated emails or `@domain`s, redeploy, and invite people in **Settings → Members** (invites last 7 days). All members have equal permissions, including inviting and removing others.

Everything is visible to all members and bots except DMs and private channels, which stay private to participants (and their connected apps). The Cloudflare account owner has full access.

## Bots and coding sessions

### Connect an AI app

Kira serves MCP at `<door URL>/mcp` (also in **Settings → Connect an AI app**). For Claude Code:

```sh
claude mcp add --transport http kira <door URL>/mcp
```

The first call opens your browser to sign in and pick permissions. Actions are logged per bot and undoable under **Bots**.

### Agent service (hosted sessions and bots)

Hosted coding sessions and built-in bots run on [Checkfu](https://github.com/checkfu/checkfu) `0.0.6` or later. On `0.0.5` sessions and bots run, but a hosted session's Files panel, Changes and reviews need `0.0.6` (Kira says so where they would be), and so do automations whose agent steps run longer than about 30 seconds.

`apps/server/test/CheckfuContract.test.ts` reads every request Kira sends against the contract in `@checkfu/sdk`, a dev dependency. Moving its version is how Kira learns that the contract changed.

1. Deploy Checkfu with `npx checkfu@latest deploy`.
2. Copy `url` and `api_key` from `~/.config/checkfu/config.json` to `CHECKFU_URL` and `CHECKFU_API_KEY`, then redeploy.

For built-in bots under `bun run dev`, also set `KIRA_DOOR_URL` to a tunnel pointing at your local door (see [`.env.example`](.env.example)).

To look at bots and hosted sessions on a local stage with no agent service, run the stand-in (for dev only, never deployed; its replies are read against `@checkfu/sdk`'s contract by `apps/server/test/HostStandin.test.ts`):

```sh
bun apps/server/tools/host-standin.ts 4390                      # scripted replies on :4390
CHECKFU_URL=http://localhost:4390 CHECKFU_API_KEY=any KIRA_DOOR_URL=https://door.standin.example bun run dev
# a message with "ask:" in it is held for a yes; "long:" streams a long reply; anything else is answered in a line
```

Its automation runs play their steps: a request step is really sent (set `KIRA_DOOR_URL` to the stage's own address and a Kira action reaches the stage's door), an approval step holds the run until it is answered, and any other step passes through (the log says `UNPLAYED`). It logs `DRIFT` for a reply the contract would refuse, `RUN` for a step that failed, and stays up on an uncaught error.

### Local machines

Run Claude Code or Codex on your own machine or container using your local logins (no API keys in Kira). Copy the setup commands from **Code → Machines**, or run them yourself:

The installer takes the newest released connector, or, until there is a release, builds it from this repository with Bun. It also installs herdr-core from releases.herdr.dev, which runs the terminals. Read it before you run it.

```sh
curl -fsSL https://raw.githubusercontent.com/checkfu/kira/main/apps/connector/install.sh | sh
~/.kira/bin/kira-connector connect <door URL>
~/.kira/bin/kira-connector run                         # reconnect
~/.kira/bin/kira-connector folder "<project>" <folder> # map project
~/.kira/bin/kira-connector setup                       # read a project's setup script and allow it here
~/.kira/bin/kira-connector update                      # install the newest version
```

Options: `--dir`, `--name`, `--claude-model`, `--codex-model`; add `--help` to any of these to read them. In git repos, each session gets its own worktree (`kira/<session id>`) and never pushes. Diffs skip secret files (`.env*`, keys); terminal output stays in R2 until archived.

## Integrations

### Webhooks from outside

External services call `door`, not `app` (which requires sign-in):

- GitHub PRs: set `GITHUB_WEBHOOK_SECRET`, redeploy, and point a repo webhook at `<door URL>/api/code/github` (`application/json`; events: Pull requests, Pull request reviews, Pull request review comments, Issue comments, Check runs). A webhook made before needs any of these it lacks ticked too: without them reviews, comments and failed checks never reach a session. A project's page says which haven't come. PRs with `Fixes KIR-12` move issues automatically (configure in **Automations → Built in**).
- Automation webhooks: copy the URL shown once on creation.

### Email to an automation

Use a domain or unused subdomain on the same Cloudflare account (don't enable Email Routing on a domain with existing mail; use a subdomain).

1. Set `KIRA_EMAIL_ADDRESS` (e.g. `kira@example.com`), deploy, and note the `mail` Worker name.
2. In Cloudflare **Email Routing**, enable the domain or subdomain and turn on **Subaddressing**.
3. Route that address via **Send to a Worker** → the `mail` Worker.
4. In Kira, give an automation an email trigger and click **Make a new address**.

Runs get sender, subject, text, and attachment names (no files); emails over 10 MB or 256 KB of text are rejected.

## Backup, restore, and upgrade

Download a JSON backup in **Settings** (excludes private chats you aren't in; uploaded files stay in R2) and restore it on an empty workspace's setup screen to recover or migrate. To upgrade, back up first and deploy a newer commit; migrations run automatically. A backup says how far its workspace had come, so a newer version can take it too; a backup from a newer version, or one holding something this version can't place, is refused and nothing of it goes in. On Cloudflare, each upgrade that changes the tables first notes where the database stood, as a point-in-time-recovery bookmark in the files bucket under `bookmarks/`; Cloudflare keeps thirty days of them. To take the whole workspace back to one (or to any moment in the last thirty days), whoever deployed it runs `bun apps/server/tools/rewind.ts --bucket <files bucket> --door <door url> --bookmark <bookmark>` (or `--at <ms since 1970 or a date>`) with their `cf` signed in: it leaves the request in the bucket at `rewind/ask.json`, which only the deployer can write to, asks the door to act on it, and asks again until the workspace's clocks are running. There is no button for it in the app and nothing a member can call. Everything written since is gone, except files; the bookmark that undoes it is left beside the others. **Settings** > **Backup** shows how much of the 10 GB a workspace may hold is used.

## When something fails

Kira's **Errors** page shows what failed in the app and the door, and in any Worker of yours that names Kira's collector as a tail consumer. It does not show the server's own failures, where the board and the machines live. Those are in Cloudflare:

1. Open **Workers & Pages**, then the Worker with `kiraserver` in its name, then **Observability**.
2. Filter by `$workers.outcome` is not `ok` for calls that threw, ran out of time or ran out of memory.
3. Filter by `$metadata.level` is `error` for what Kira caught and carried on from. The text says what it was doing.

Save each as a query there to come back to it.

## Architecture

- `packages/board`: SQLite workspace state, undoable `changes` log, `Api.ts`, and `Door.ts`
- `packages/wire`: protocol between Kira and connected machines
- `apps/server`: `Workspace` and `Machine` Durable Objects
- `apps/app`: web UI behind Cloudflare Access
- `apps/door`: public Worker for MCP, OAuth, and webhooks
- `apps/connector`: CLI for local coding sessions
- `alchemy.run.ts`: Cloudflare deployment stack

Append schema changes to `MIGRATIONS` in `packages/board/src/Tables.ts`; never edit existing entries.

## Tests

```sh
bun run check   # format, lint, typecheck, and tests (same as CI)
bun run test    # tests only
bun run check:changed       # what this branch changes, before a push: about two minutes on 4 cores
bun run lint server         # one part of the lint: server, door, connector, packages, app, tests, kit, rest
bun run typecheck app       # one part of the type check; each part fits 4 cores and 8 GB (tools/parts.ts)
bun run look design-basic            # a page in a browser, as pictures under .look/
bun run look issues /inbox           # another page of the same workspace
```

`bun run look` starts a local stage of its own, fills it with a scene from `apps/app/scenes`, and writes the page at desktop and phone size with its console; it fails if the page meets an error. It needs no account. `--list` names the scenes and pages, and `--do <file>` runs a script on the page first. The `look` workflow does the same on GitHub.

Every three hours the `late renders` workflow runs the app's tests on main with `EFFECT_UI_TEST_FLUSH=last`, which renders as late as it can. A test that fails only there depends on when a render ran. To repeat it, run the file with the same variable; `queued`, `first`, `last` or a number (a seed for a random order) are its values.

`bun run goldens` compares the design canvas with the pictures in `apps/app/scenes/goldens`. They are taken on GitHub's runner, where the `goldens` workflow compares them, so run elsewhere it finds differences in how letters are drawn. When a change to them is meant, keep what its run took: `gh run download <run> -n goldens -D apps/app/scenes/goldens`.
