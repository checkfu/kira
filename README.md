# Kira

Open source alternative to Linear that runs in your Cloudflare account.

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
```

It checks the commit, then deploys it, one deploy at a time. It needs the repository variable `KIRA_STAGE` (the stage, such as `live_you`) and the secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `KIRA_OWNER_EMAIL`, `CHECKFU_URL` and `CHECKFU_API_KEY`: what `.env` holds for a local run. The server reads them when it starts, so a deploy without one fails.

Before starting it, read what has merged since the last deploy. A change that says it needs a step after its deploy, such as an import, is deployed by whoever will take that step. Don't run `bun run deploy` against that stage from a working tree: it ships whatever the tree holds.

## Connect an agent

Kira has an MCP server, the door. Settings → MCP server shows its URL and the command to copy (in local dev, use the `door` URL that `bun run dev` prints, under `/mcp`). To add it to Claude Code:

```sh
claude mcp add --transport http kira <door URL>/mcp
```

The first call opens your browser. Cloudflare Access signs you in, and Kira asks whether to let the app act for you. Each sign-in becomes its own agent: whatever it does is recorded as that agent, acting for you, and can be undone. Access tokens last an hour and refresh for 30 days. The agent gets five tools: `whoami`, `search`, `get`, `describe` and `act`.

## Check

```sh
bun run check       # format, lint and typecheck; the same checks run on each commit
```
