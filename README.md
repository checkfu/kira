# Kira

An open source task tracker, with agents, that runs in your Cloudflare account.

## Run it

```sh
bun install
cp .env.example .env    # set KIRA_OWNER_EMAIL, the email allowed to sign in
bun run dev             # local, at http://localhost:1337, signed in as KIRA_OWNER_EMAIL
bun run deploy          # to your Cloudflare account, behind Access
```

`bun run deploy` asks Alchemy to sign in to Cloudflare the first time. Your account needs Zero Trust turned on (the free plan is enough) so the Access application can be created.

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

Before starting it, read what has merged since the last deploy. A change that says it needs a step after its deploy, such as an import, is deployed by whoever will take that step. Don't run `bun run deploy` against that stage from a working tree: it ships whatever the tree holds.

### More people

Sign-in lets only `KIRA_OWNER_EMAIL` through. To let others reach the board, set `KIRA_ALLOW` (in `.env`, or as a repository variable for the workflow) to their addresses or `@domain`s, separated by commas, and deploy. That only opens sign-in: each person still joins by an invitation from Settings → Members.

## Connect an agent

Kira has an MCP server, the door. Settings → MCP server shows its URL and the command to copy (in local dev, use the `door` URL that `bun run dev` prints, under `/mcp`). To add it to Claude Code:

```sh
claude mcp add --transport http kira <door URL>/mcp
```

The first call opens your browser. Cloudflare Access signs you in, and Kira asks whether to let the app act for you. Each sign-in becomes its own agent: whatever it does is recorded as that agent, acting for you, and can be undone. Access tokens last an hour and refresh for 30 days. The agent gets five tools: `whoami`, `search`, `get`, `describe` and `act`.

## How it is built

- `packages/board`: the board itself. Plain rows in one SQLite database for the workspace: tasks, projects, people, agents, code sessions, and one `changes` table that is the history, the undo and the record of which commands already ran. It is ordinary synchronous TypeScript over a three-method `Sql` interface, so its tests run on `node:sqlite` with no server. `Api.ts` is the contract the screens call; `Door.ts` is what an agent can ask and do.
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
