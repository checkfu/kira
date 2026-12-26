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

## Refresh the agent service request fixtures

At release, run `bun run --cwd apps/server export:requests`. It exercises the client against synthetic new and existing hosts with the current contract. Review `apps/server/.vitest/client-requests.json` for private names, instructions and credentials before copying it to `tools/release/fixtures/client-requests.json` in Checkfu. Only copy the file after a successful run. It records JSON bodies and query parameters, omitting headers and binary content.

## Check it

An agent can do all of this alone: nothing below asks a person to press, type or sign in. If a check seems to need one, build the place where it doesn't, and never loosen what kira asks a person for.

| You changed | It works when |
| --- | --- |
| a rule or a table in `packages/board` | its test file passes, and fails without your change |
| what the server or the door answers | the test passes, and you asked a `bun run stage` for it over HTTP, as somebody who may and somebody who may not |
| a page | you used it in a browser on a `bun run stage`, wide and at 390 pixels, and its log has no `FAILED` |
| what one person sees of another's work | two people did it on one stage, in two pages at once |
| the connector, a coding session or an approval | `bun run paths:machine` passes on GitHub: it reads the files, not the page |
| a canvas | `bun run gestures`, and `bun run goldens` for how it is drawn |
| a check itself | you broke what it guards on a throwaway branch, and it went red |

No check here covers a real model, the real agent service, a real GitHub account, Cloudflare Access, a deployment, Safari, Firefox or a phone. If your change rests on one of them, say that it was not seen.

```sh
bun run check:quick                                       # whether it can run at all, in seconds; its answer says what it leaves out
bun run check:changed                                     # what your branch changes, in about two minutes
bun run --cwd packages/board test test/PullRequests.test.ts  # one test file
bun run look <scene> [path]                               # a page in a browser, as pictures under .look
bun run paths                                             # the main paths in a browser, with an accessibility check
gh workflow run paths-machine --ref <branch>              # a person's own computer, walked whole on GitHub's runner
```

`bun run check` runs the format, the whole lint, the types and every test, and takes much longer. A pull request runs the tests its change can reach, and four things that `check` leaves out: `bun run exports` (exports nothing uses), `bun run --cwd apps/server conformance` (the MCP conformance suite), the site's build, and the tests of the scripts in `tools/`. Main also runs the models in `specs/`.

Add a test that fails without your change. The database's migrations run by position, so a new one goes last and one that is merged is never edited; a test holds both.

### A stage to drive

```sh
bun run stage <scene>        # a whole kira on this machine that holds the scene; prints one line of JSON
bun run stage stop <name>    # ends it with everything it started, and takes its data away
bun run stage list
```

It is made for an agent. Every run is a stage of its own, on free ports, with the agent service's stand-in, and it stays up after the command ends. The line says where the app, the door and the stand-in are, where the log is, and how to stop it. `grep ^FAILED <log>` finds what the server said went wrong. A page that never loads after you brought main in is most often a package you don't have yet: the log names it, and `bun install` gets it.

The scene's owner, an admin, a member, a viewer and somebody who was removed are all on its board. `people` in the line gives each an address, such as `http://viewer.localhost:1355`: open it in a browser, or ask it over HTTP, to be that person. Two pages at two addresses are two people at once.

```sh
echo '{"_tag":"Request","id":"1","tag":"Me","payload":null,"headers":[]}' |
	curl -s http://viewer.localhost:1355/api/rpc -H 'origin: http://viewer.localhost:1355' \
		-H 'content-type: application/ndjson' --data-binary @-
```

Everything listens on this machine alone, and no deployment has such an address: `tools/As.worker.ts` is made only by a local run. The door sends a person to the owner's address to sign an agent in; put a member's or an admin's in its place to do it as them (`signedIn` in `tools/StageCalls.ts` does all of it). A viewer can connect no agent, and a member who is made a viewer has theirs signed out.

### In a browser

`bun run paths` runs on a pull request that touches the app or its server. A new screen adds its path to `tools/paths.ts`. An accessibility problem that is not in `tools/paths-accessibility.json` fails it, and that list may only get shorter. Run it with no other `look`, `paths`, `gestures` or `goldens` of the same checkout up: they share the app's built dependencies. A `bun run stage` has its own.

`bun run paths:machine` pairs this checkout's connector with a stage and has an agent with no model (`tools/scriptedAgent.ts`) ask to change files, which are then read from the disk. It opens a terminal too, a real shell, so that step runs on GitHub's runner alone and is left out anywhere else. Never set `GITHUB_ACTIONS` to get past that. What the walk found is the step's output; the picture, the page's text and each program's log are the run's `paths-machine` artifact.

`bun run gestures` presses and drags on the whiteboard and the design canvas with a real pointer. It runs on a pull request that touches either.

`bun run goldens` draws the scenes of the design canvas and compares each with the picture kept in `apps/app/scenes/goldens`. It runs on main when what draws a design changes, not on a pull request. Where they differ, `.look/goldens/diff` shows it.

The kept pictures are the ones GitHub's runner draws, since letters are drawn differently on each system. So take new ones there: `gh workflow run goldens --ref <branch> -f update=true` draws them again and pushes them to your branch. Look at each before you ask for a review.

## Open a pull request

For anything larger than a fix, open an issue first, so nobody builds something that will not be merged. Then keep the pull request to one change, and say:

- what changed for the person using kira, and why
- how you know it works: the tests, and a picture of the page, wide and at 390 pixels, when it can be seen
- what you did not check
