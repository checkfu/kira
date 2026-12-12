# Kira

An open source issue tracker, with agents, that runs in your Cloudflare account.

## What you need

- A Cloudflare account with Zero Trust turned on (the free plan is enough). Kira's sign-in is a Cloudflare Access application, which the deploy creates.
- [Bun](https://bun.sh).
- For Code only: a Checkfu account and model keys. The rest of Kira runs without them.

What it costs: Cloudflare is roughly 10 to 30 dollars a month for a team of 3 with 30 agents. Model calls, when you use Code or agents, are most of the cost and are billed by whoever provides the model.

Who can read what: nothing in a workspace is private between its members, people or agents. Whoever holds the Cloudflare account (or the Checkfu account, for Code) can read everything in it.

## Run it

```sh
bun install
cp .env.example .env    # set KIRA_OWNER_EMAIL, the email allowed to sign in
bun run dev             # local, at http://localhost:1337, signed in as KIRA_OWNER_EMAIL
bun run deploy          # to your Cloudflare account, behind Access
```

`bun run deploy` asks Alchemy to sign in to Cloudflare the first time, then prints the app's address.

### Claim the workspace

Open the app's address and sign in as `KIRA_OWNER_EMAIL`. A new workspace belongs to nobody: the first person to sign in claims it, with their name and the prefix its issues will carry (`KIR` gives KIR-1, KIR-2…). The prefix is chosen once.

A workspace that holds nothing yet can instead be restored from a backup on that same screen.

### A board people use

Once a board holds real work, deploy it one way only: the `deploy` workflow, started by hand.

```sh
gh workflow run deploy              # main
gh workflow run deploy -f ref=<sha> # one commit
gh workflow run deploy -f ref=<branch> -f rehearsal=try1 # a separate stage, rehearsal_try1
```

For now a deploy of the live board stops unless it is started with `-f move="backed up"`: this build moves the board to new storage and removes the old, so its first deploy there needs a fresh backup in hand. A rehearsal is not held.

A rehearsal is a second, empty board with its own workers, database and bucket: for trying a build, or a restore, without touching the board people use. Remove it with `bun run destroy --stage rehearsal_try1` when done.

It checks the commit, then deploys it, one deploy at a time. It needs the repository variable `KIRA_STAGE` (the stage, such as `live_you`) and the secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `KIRA_OWNER_EMAIL`, `CHECKFU_URL` and `CHECKFU_API_KEY`: what `.env` holds for a local run. The server reads them when it starts, so a deploy without one fails.

The `CLOUDFLARE_API_TOKEN` needs to edit everything the deploy makes: Workers Scripts, Workers KV Storage, D1, Workers R2 Storage, and Access: Apps and Policies; and to read Access: Organizations. A token short of one fails the deploy at that resource.

Before starting it, read what has merged since the last deploy. A change that says it needs a step after its deploy, such as an import, is deployed by whoever will take that step. Don't run `bun run deploy` against that stage from a working tree: it ships whatever the tree holds.

### More people

Sign-in lets only `KIRA_OWNER_EMAIL` through. To let others reach the board, set `KIRA_ALLOW` (in `.env`, or as a repository variable for the workflow) to their addresses or `@domain`s, separated by commas, and deploy. That only opens sign-in: each person still joins by an invitation from Settings → Members, which lasts 7 days. Removing someone there ends their access, disconnects their agents and unassigns their work.

### Upgrade

Deploy a newer commit the same way you deployed the first. The workspace's tables bring themselves up to date when the new code first runs; nothing is done by hand. Download a backup first (see below).

## Connect an agent

Kira has an MCP server, the door. Settings → MCP server shows its URL and the command to copy (in local dev, use the `door` URL that `bun run dev` prints, under `/mcp`). To add it to Claude Code:

```sh
claude mcp add --transport http kira <door URL>/mcp
```

The first call opens your browser. Cloudflare Access signs you in, and Kira asks whether to let the app act for you. Each sign-in becomes its own agent: whatever it does is recorded as that agent, acting for you, and can be undone. Access tokens last an hour and refresh for 30 days. The agent gets eight tools: `whoami`, `search`, `get`, `describe`, `act`, `act_many`, `approvals` and `activity`.

On the page that asks, you choose whether it may change things or only read, and whether you trust it. What an agent you don't trust writes is marked as from outside, and the issues it files wait in Triage. Agents → Connected lists your agents, where you can pause one, change those choices, or disconnect it. Agents → Sessions shows what each changed, a day at a time, and can put it back.

## How it is built

- `packages/board`: the board itself. Plain rows in one SQLite database for the workspace: issues, projects, people, agents, code sessions, and one `changes` table that is the history, the undo and the record of which commands already ran. It is ordinary synchronous TypeScript over a three-method `Sql` interface, so its tests run on `node:sqlite` with no server. `Api.ts` is the contract the screens call; `Door.ts` is what an agent can ask and do.
- `apps/server`: one Durable Object, `Workspace`, holds that database and answers the contract, the MCP door, the live socket and Code. The worker in front of it is only the way in.
- `apps/app`: the screens, and the worker that lets a signed-in person through.
- `apps/door`: the worker agents sign in through.
- `alchemy.run.ts`: the deployment.

A change to a record is one row in `changes` and one field in the record, written together. Add a table or a column as a new entry at the end of `MIGRATIONS` in `packages/board/src/Tables.ts`; never edit an entry a deployment has already run.

## Back up and restore

Settings can download a backup: every table as one JSON file. It lists uploaded files but does not carry their bytes: those stay in the workspace's bucket. A workspace that holds nothing yet can be restored from one, on the screen you see before joining. That is also how a board moves to another deployment.

## Check

```sh
bun run check       # format, lint and typecheck; the same checks run on each commit
```
