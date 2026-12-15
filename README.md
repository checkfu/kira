# Kira

An open source workspace for a small team, with bots, that runs in your Cloudflare account: issues and projects, chat, docs, tables, designs, whiteboards, coding sessions and automations in one place, over one history that people and bots share and can undo.

## What you need

- A Cloudflare account on the Workers Paid plan, with R2 turned on for it (Cloudflare asks you to subscribe to R2 before a bucket can be made). Kira uses a Tail Worker, which the free Workers plan does not have, and one R2 bucket for uploaded files. A deploy to an account without either fails at that resource. Setting `KIRA_COLLECTOR=off` (see `.env.example`) leaves out the Tail Worker, the one part known to need the paid plan; the Errors and Deploys pages then stay empty. R2 still needs its subscription. Nobody has yet deployed Kira on a free account, so we can't say it works there: if you do, tell us how it went.
- Zero Trust turned on for that account (its free plan is enough). Kira's sign-in is a Cloudflare Access application, which the deploy creates.
- [Bun](https://bun.sh) 1.4 or later, and [Node](https://nodejs.org) 24 (`.node-version` names the one Kira is checked with). Bun installs and tests; the deploy tool runs on Node.
- For Code's sessions on a computer of your own: a coding tool you are already signed in to there (Claude Code or Codex). Kira holds no keys for it. Code can also run on the agent service below, and the rest of Kira runs without either.
- For Code's hosted sessions and bots that live in Kira only: a [Checkfu](https://github.com/checkfu/checkfu) deployment of your own (Kira is tried against Checkfu 0.0.5 or later), with its address and an API key set as `CHECKFU_URL` and `CHECKFU_API_KEY`. In the app this deployment is called the agent service. Under `bun run dev`, bots that live in Kira also need `KIRA_DOOR_URL`, an address the agent service can reach the local door at (`.env.example` says how). `npx checkfu@latest deploy` deploys one to your Cloudflare account and saves the connection in `~/.config/checkfu/config.json`: its `url` and `api_key` are the two values. Model keys stay in Checkfu. Without the two settings Kira runs as it does and says that hosted sessions and bots are not set up.
- For automations with more than one agent step: a Checkfu deployment at commit [fc9c5a06](https://github.com/checkfu/checkfu/commit/fc9c5a06af73985bdbedd2e6a3568fb7fb95ada1) or later. No Checkfu release has it yet, so deploy from that commit. On an older one, a run whose agent steps take longer than about half a minute in all can stop part way and fail with "Recovery strike budget exhausted".
- For pull requests to move issues only: a webhook on the project's repository and its secret set as `GITHUB_WEBHOOK_SECRET` (see `.env.example`). A pull request whose description says "Fixes KIR-12" moves that issue forward as it opens and merges, and its checks show beside it. Where it moves to, and for which projects, is set in Automations, under Built in. Without the setting nothing listens for pull requests. Its address is under "Webhooks from outside", below.

What it costs: Cloudflare is roughly 10 to 30 dollars a month for a team of 3 with 30 bots. Model calls, when you use Code or bots, are most of the cost and are billed by whoever provides the model.

Who can read what: issues, projects, docs, tables, designs, whiteboards and channels are open to every member, people and bots alike. A direct conversation, between two people or a few, and a private channel are read only by the people in them (see "More people", below). Whoever holds the Cloudflare account can read everything in it.

Two people in one doc: each paragraph is saved on its own, about two seconds after you stop typing, so two people writing in different paragraphs both keep their words. When two people change the same paragraph at the same moment, the first save is kept and the second person is shown the other's words beside their own and chooses which stay; until they choose, their words are on their page only. Every save is in the doc's Edits.

## Run it

```sh
bun install
cp .env.example .env    # set KIRA_OWNER_EMAIL, the email allowed to sign in
bun run dev             # local, signed in as KIRA_OWNER_EMAIL; it prints the app's address when ready
bun run deploy --stage live_you   # to your Cloudflare account, behind Access; pick a stage name and keep to it
```

`bun run dev` ends by printing `{ app, door }`: open `app` (http://localhost:1337, or the next free port when that one is taken). The first start takes about a minute. `bun run deploy` asks Alchemy to sign in to Cloudflare the first time, then prints `{ app, door }`: the app's address and the door's. Keep the door's: bots, machines and webhooks use it. The stage names the board: a deploy under another stage name makes a second, empty board beside the first.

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

A rehearsal is a second, empty board with its own workers, database and bucket: for trying a build, or a restore, without touching the board people use. Remove it with `bun run destroy --stage rehearsal_try1` when done.

It checks the commit, then deploys it, one deploy at a time. It needs the repository variable `KIRA_STAGE` (the stage, such as `live_you`) and the secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `KIRA_OWNER_EMAIL`. `KIRA_STAGE` is the stage the board already runs on: another name deploys a new, empty board beside it. Without `KIRA_STAGE` the workflow skips its deploy and deploys nothing; without one of the secrets the deploy fails. The workflow runs in your own copy of this repository on GitHub, with Actions turned on. (A deploy from your own computer needs only `KIRA_OWNER_EMAIL` in `.env`: it signs in to Cloudflare through your browser, where the workflow uses the token.)

What is optional in `.env` is optional here too, under the same names: `KIRA_ALLOW`, `KIRA_COLLECTOR`, `KIRA_EMAIL_ADDRESS` and `TRACKER_API_URL` as repository variables; `CHECKFU_URL`, `CHECKFU_API_KEY` and `GITHUB_WEBHOOK_SECRET` as secrets. One left out is read as not set.

The `CLOUDFLARE_API_TOKEN` needs to edit everything the deploy makes: Workers Scripts, Workers KV Storage, Workers R2 Storage, Secrets Store (where the deploy tool keeps its own state), and Access: Apps and Policies; and to read Access: Organizations. A token short of one fails the deploy at that resource.

Before starting it, read what has merged since the last deploy. A change that says it needs a step after its deploy, such as an import, is deployed by whoever will take that step. Don't run `bun run deploy` against that stage from a working tree: it ships whatever the tree holds.

### More people

Sign-in lets only `KIRA_OWNER_EMAIL` through. To let others reach the board, set `KIRA_ALLOW` (in `.env`, or as a repository variable for the workflow) to their addresses or `@domain`s, separated by commas, and deploy. That only opens sign-in: each person still joins by an invitation from Settings → Members, which lasts 7 days. Removing someone there ends their access, disconnects their bots and unassigns their work. Members are equals: everyone who joins can do all a member can, inviting and removing people included, so invite only people you would trust with the whole board.

A direct conversation or a private channel is private to its members among members: nobody else in the workspace reads it, finds it, or hears of it, and no bot hosted in Kira does either. An app a member connects to Kira acts as that member, as its consent page says, so it reads what they read, their direct conversations and private channels included. It is not private from whoever runs the deployment: the whole backup they can have written to the workspace's bucket (`POST <door URL>/dump`, kept there as `dump/backup-<time>.json`) and the database hold everything.

### Webhooks from outside

An outside service cannot sign in, so it does not call the app, which is behind sign-in. It calls the door, the public address the deploy prints as `door` (on `workers.dev`, the app's address with `kira-app-` changed to `kira-door-`). Nothing is set up in Cloudflare for this.

- **Pull requests from GitHub**: add a webhook to the repository at `<door URL>/api/code/github`, with content type `application/json`, the secret you set as `GITHUB_WEBHOOK_SECRET`, and the events "Pull requests" and "Check runs". Kira reads nothing else, and refuses a delivery that is not JSON.
- **An automation's webhook**: Kira shows its whole address, once, when you make it. It is on the door already.

Each is still proven by its own secret: GitHub's deliveries by the signature made with `GITHUB_WEBHOOK_SECRET`, an automation's by the secret in its address. The door turns away what it can before the workspace hears of it: anything but a POST, a delivery that is too large, one from GitHub with no signature.

The same two paths on the app's own address still take deliveries, for a board that had a way past sign-in opened for them by hand. A new board does not need one.

### Email to an automation

An automation can start by an email to an address of its own. Until the workspace has a mail address, Kira takes no email and such an automation never starts; everything else works. You need a domain on the same Cloudflare account whose mail Cloudflare's Email Routing handles, or a domain or subdomain that gets no mail yet. Don't turn Email Routing on for a domain whose mail another provider handles: it takes that mail over. A subdomain of it is fine.

1. Set `KIRA_EMAIL_ADDRESS` (in `.env`, or as a repository variable for the workflow) to one address nobody uses, for example `kira@example.com`, and deploy. The deploy makes one more Worker and prints its name as `mail`. It changes nothing of the domain.
2. In the Cloudflare dashboard, go to Compute, Email Service, Email Routing, and turn it on for the domain if it isn't. For a subdomain, pick the domain, then Settings, and add it under Subdomains.
3. In the same Settings, turn on subaddressing: an email to `kira+anything@example.com` then follows the rule for `kira@example.com`.
4. Under Routing Rules, create a rule for the address: action "Send to a Worker", destination the Worker from step 1.
5. In Kira, give an automation the start "When its address gets an email", turn it on, and press "Make a new address" on its page. It looks like `kira+<secret>@example.com` and is shown once.

Whoever has that address can start a run. A run is given the sender, the subject, the words and the names of what was attached (`{{trigger.body.from}}`, `{{trigger.body.subject}}`, `{{trigger.body.text}}`), never the attached files, and is marked as from outside. Who an email says it is from can be made up. An email over 10 MB, or with more than 256 KB of words, is sent back. The same email delivered twice starts one run.

### Upgrade

Deploy a newer commit the same way you deployed the first. The workspace's tables bring themselves up to date when the new code first runs; nothing is done by hand. Download a backup first (see below).

## Connect an AI app

Kira has an MCP server, the door. Settings → Connect an AI app shows its address and the command to copy. The screen works the address out from the app's own `workers.dev` address, which is where the deploy serves Kira: the deploy sets up no domain of your own. On any other address, a domain you added by hand or `bun run dev` without `KIRA_DOOR_URL`, it says it does not know the address: use the `door` URL the deploy or `bun run dev` printed, followed by `/mcp`. To add it to Claude Code:

```sh
claude mcp add --transport http kira <door URL>/mcp
```

The first call opens your browser. Cloudflare Access signs you in, and Kira asks whether to let the app act for you. Each sign-in becomes its own bot: whatever it does is recorded as that bot, acting for you, and can be undone. Access tokens last an hour and refresh for 30 days. The bot gets eight tools: `whoami`, `search`, `get`, `describe`, `act`, `act_many`, `approvals` and `activity`.

On the page that asks, you choose whether it may change things or only read, and whether you trust it. What a bot you don't trust writes is marked as from outside, and the issues it files wait in Triage. Bots → Connected apps lists your bots, where you can pause one, change those choices, or disconnect it. Bots → Sessions shows what each changed, a day at a time, and can put it back.

## Sessions on your own machine

Code can run a session on a computer of yours instead of on the agent service. That computer runs the connector, a small program in this repository (`apps/connector`), which lets Kira show and steer the coding sessions there. The coding tools run as you, on the sign-ins that machine already has (Claude Code, Codex), so no API key is needed and Kira is never given one.

Code → Machines shows three commands to copy, for a computer with git and Bun: one installs herdr-core, which keeps the terminals alive on that machine; one fetches the connector to `~/.kira/connector`, once; and one connects it, run from the folder sessions should start in:

```sh
bun ~/.kira/connector/apps/connector/src/main.ts connect <door URL>
```

It prints an address to open in a browser; you sign in and say yes, and the machine is listed under Machines, where it can be disconnected. After that, `bun ~/.kira/connector/apps/connector/src/main.ts run` uses the sign-in it kept. (From a clone of this repository, `bun apps/connector/src/main.ts` is the same program.)

- Sessions start in the folder the connector was run from, or the one named with `--dir <folder>`. `--name <name>` names the machine.
- `… main.ts folder "<project name>" <folder>` keeps a folder on that machine for one project: its sessions start there.
- Where that folder is a git repository, each session works in a worktree of its own, on a branch named `kira/<session id>` that begins at the folder's current commit, so two sessions never write over each other or in your own checkout. The worktrees are kept beside the connector's sign-in (`~/.config/kira/worktrees`). When a session ends having changed and committed nothing, its worktree and branch are removed; otherwise both are kept and the session's page says where. Files git ignores do not count as changes. Nothing is pushed. A folder that is not a repository is worked in as it is.
- A session in a worktree shows what it changed: the files that differ from where its branch began, with line counts, read by the connector now and then and once more when the session ends. By itself only names and counts leave the machine. When you open one changed file in Kira, as the person whose session and machine it is, the connector sends that file's text before and after (up to 200 KB) through Kira to your page: Kira does not keep it or log it, and nobody else can ask for it. A file whose name says it holds a secret (`.env*`, `.dev.vars*`, `.npmrc`, `.netrc`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_dsa*`, `id_ecdsa*`, `id_ed25519*`) is named without counts and its text is never sent; what git ignores is left out.
- `--claude-model <model>` and `--codex-model <model>` start that tool on that model, a cheaper one say. Left out, each tool picks its own.
- A machine's session shows its terminal in Kira, and only you can type in it. A tool's own questions appear there and wait for you: Claude Code asks whether it trusts a folder the first time it runs in it. The session ends when its terminal does.
- The end of what a session's terminal showed is kept, so its page still shows it once the terminal is gone: the connector reads the terminal's screen and history as plain text every two minutes while the session goes and once more when it ends, and sends the last 256 KB. Kira keeps that text in the workspace's bucket, not in its tables or its backup, never logs it, and shows it read only to whoever could watch the terminal live: every member of the workspace. It is kept until the session is archived and deleted then. Whatever a program printed there is in it, a secret included. A session whose machine sent none says nothing was kept.
- One computer holds one sign-in at a time (`~/.config/kira/machine.json`, or under `KIRA_CONFIG_DIR`). Connecting it to another Kira replaces the first.
- A container is connected the same way: run the same commands inside it, with the coding tools signed in there. Its browser is on another computer, so the sign-in ends on a page that will not open: paste that page's address back into the connector, as it asks.

## How it is built

- `packages/board`: the board itself. Plain rows in one SQLite database for the workspace: issues, projects, people, bots, code sessions, and one `changes` table that is the history, the undo and the record of which commands already ran. It is ordinary synchronous TypeScript over a three-method `Sql` interface, so its tests run on `node:sqlite` with no server. `Api.ts` is the contract the screens call; `Door.ts` is what a bot can ask and do.
- `apps/server`: one Durable Object, `Workspace`, holds that database and answers the contract, the MCP door, the live socket and Code; a second, `Machine`, one for each connected machine, holds that machine's line. The worker in front of them is only the way in.
- `apps/app`: the screens, and the worker that lets a signed-in person through.
- `apps/door`: the worker bots sign in through.
- `packages/wire`: what a connected machine and Kira say to each other.
- `apps/connector`: the program a machine runs to connect.
- `alchemy.run.ts`: the deployment.

A change to a record is one row in `changes` and one field in the record, written together. Add a table or a column as a new entry at the end of `MIGRATIONS` in `packages/board/src/Tables.ts`; never edit an entry a deployment has already run.

## Back up and restore

Settings can download a backup: every table as one JSON file, leaving out the direct conversations and private channels the person taking it is not in. It lists uploaded files but does not carry their bytes: those stay in the workspace's bucket. A workspace that holds nothing yet can be restored from one, on the screen you see before joining. That is also how a board moves to another deployment.

## Check

```sh
bun run check       # format, lint, typecheck and tests: what CI runs on each pull request
```
