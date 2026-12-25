# Contributing

[AGENTS.md](AGENTS.md) holds the principles every change is read against, a person's or an agent's. This page is how to get from a clone to a change you have checked.

## Run it

```sh
git clone https://github.com/checkfu/kira && cd kira
bun install
bun run dev
```

That needs [Bun](https://bun.sh) 1.4+, [Node](https://nodejs.org) 24 and no Cloudflare account. Open the `app` address it prints. Your data is kept under `.alchemy/local`, by stage: `bun run dev --stage <name>` starts another, empty one.

Built-in bots need an agent service. To look at their pages without one, run the stand-in, which answers with scripted replies:

```sh
bun apps/server/tools/host-standin.ts 4390
```

```sh
CHECKFU_URL=http://localhost:4390 CHECKFU_API_KEY=any KIRA_DOOR_URL=https://door.standin.example bun run dev
```

Your own machine's sessions work against the local `door` as they do against a deployed one: see "Local machines" in the [README](README.md).

## Where things are

| Folder             | What it holds                                                                  |
| ------------------ | ------------------------------------------------------------------------------ |
| `packages/board`   | What kira knows and its rules, over SQLite. It imports nothing else of kira's. |
| `packages/wire`    | What the parts say to each other.                                              |
| `apps/server`      | The workspace: one Durable Object, its clocks and its routes.                  |
| `apps/door`        | The public address: sign-in for apps and machines, MCP, webhooks.              |
| `apps/app`         | The interface.                                                                 |
| `apps/connector`   | What runs coding agents on your own machine.                                   |
| `apps/desktop`     | The Mac app: a window, and the connector in the menu bar.                      |
| `apps/www`         | The site at kira.io.                                                           |

## Check it

```sh
bun run check:changed                                     # what your branch changes, in about two minutes
bun run --cwd packages/board test test/PullRequests.test.ts  # one test file
bun run look <scene> [path]                               # a page in a browser, as pictures under .look
bun run paths                                             # the main paths in a browser, with an accessibility check
```

`bun run check` runs the format, the whole lint, the types and every test, and takes much longer. A pull request runs the tests its change can reach, and four things that `check` leaves out: `bun run exports` (exports nothing uses), `bun run --cwd apps/server conformance` (the MCP conformance suite), the site's build, and the tests of the scripts in `tools/`. Main also runs the models in `specs/`.

Add a test that fails without your change. The database's migrations run by position, so a new one goes last and one that is merged is never edited; a test holds both.

### A stage to drive

```sh
bun run stage <scene>        # a whole kira on this machine that holds the scene; prints one line of JSON
bun run stage stop <name>    # ends it with everything it started, and takes its data away
bun run stage list
```

It is made for an agent. Every run is a stage of its own, on free ports, with the agent service's stand-in, and it stays up after the command ends. The line says where the app, the door and the stand-in are, where the log is, and how to stop it. `grep ^FAILED <log>` finds what the server said went wrong.

The scene's owner, an admin, a member, a viewer and somebody who was removed are all on its board. `people` in the line gives each an address, such as `http://viewer.localhost:1355`: open it in a browser, or ask it over HTTP, to be that person. Two pages at two addresses are two people at once.

```sh
echo '{"_tag":"Request","id":"1","tag":"Me","payload":null,"headers":[]}' |
	curl -s http://viewer.localhost:1355/api/rpc -H 'origin: http://viewer.localhost:1355' \
		-H 'content-type: application/ndjson' --data-binary @-
```

Everything listens on this machine alone, and no deployment has such an address: `tools/As.worker.ts` is made only by a local run. The door sends a person to the owner's address to sign an agent in; put theirs in its place to do it as them.

### In a browser

`bun run paths` runs on a pull request that touches the app or its server. A new screen adds its path to `tools/paths.ts`. An accessibility problem that is not in `tools/paths-accessibility.json` fails it, and that list may only get shorter. Run it with no other `look`, `paths`, `gestures` or `goldens` of the same checkout up: they share the app's built dependencies. A `bun run stage` has its own.

`bun run gestures` presses and drags on the whiteboard and the design canvas with a real pointer. It runs on a pull request that touches either.

`bun run goldens` draws the scenes of the design canvas and compares each with the picture kept in `apps/app/scenes/goldens`. It runs on main when what draws a design changes, not on a pull request. Where they differ, `.look/goldens/diff` shows it.

The kept pictures are the ones GitHub's runner draws, since letters are drawn differently on each system. So take new ones there: `gh workflow run goldens --ref <branch> -f update=true` draws them again and pushes them to your branch. Look at each before you ask for a review.

## Open a pull request

For anything larger than a fix, open an issue first, so nobody builds something that will not be merged. Then keep the pull request to one change, and say:

- what changed for the person using kira, and why
- how you know it works: the tests, and a picture of the page, wide and at 390 pixels, when it can be seen
- what you did not check
