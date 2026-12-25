#!/usr/bin/env bun
import { DATA_PATH } from "@kira/wire/DataLine"
import { makeDeliveries } from "./Deliveries.ts"
import { BunHttpServer, BunRuntime, BunServices, BunSocket } from "@effect/platform-bun"
import * as Clock from "effect/Clock"
import { CliError, Prompt } from "effect/cli"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import type { HttpClient } from "effect/http/HttpClient"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { WebSocketConstructor } from "effect/socket/Socket"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as Terminal from "effect/Terminal"
import { addAgent, readAgents, shownAgent } from "./Agents.ts"
import { paths } from "./Paths.ts"
import { isAgreed, isArchiveAgreed, keepAgreed } from "./Agreed.ts"
import type { ProjectText } from "./Agreed.ts"
import { allowing } from "./Allowing.ts"
import { makeArchiveScripts } from "./ArchiveScripts.ts"
import { makeArranging } from "./Arranging.ts"
import { listBots, sayTo, waitFor } from "./Bots.ts"
import { makeBridge } from "./Bridge.ts"
import { findBrowser, makeBrowsers } from "./Browsers.ts"
import { browserTools } from "./BrowserTools.ts"
import { runCli } from "./Cli.ts"
import type { Going } from "./Cli.ts"
import { foldersPath, keepFolder } from "./Folders.ts"
import { keepHere } from "./Here.ts"
import { holding, REDIAL, refusedFirst, SignedOut } from "./Holding.ts"
import { plainly } from "./KeyCalls.ts"
import { makeLanding, runningHere } from "./Landing.ts"
import { dial, kiraOf } from "./Line.ts"
import { passing } from "./Mcp.ts"
import { makeFolderActs } from "./FolderActs.ts"
import { makePictures, picturesPath } from "./Pictures.ts"
import { thisMachine } from "./Machine.ts"
import { tryServer } from "./ToolServers.ts"
import { makePrograms, programTools } from "./Programs.ts"
import { openPty } from "./Pty.ts"
import { makeSessionPlaces } from "./SessionPlaces.ts"
import { keepScriptKey, scriptKey, scriptKeyOf, scriptKeyPath } from "./ScriptKey.ts"
import {
	followSession,
	listSessions,
	sayToSession,
	showSession,
	sinceThen,
	startSession,
	stopSession,
} from "./Sessions.ts"
import type { Standing } from "./Sessions.ts"
import { AGENT, doorOf, keptPath, readKept, signedInAs, signIn } from "./SignIn.ts"
import type { Kept } from "./SignIn.ts"
import { botCommands, terminals } from "./Switches.ts"
import { randomUUID } from "node:crypto"

const { resolve } = paths

/**
 * The kira connector: the small program a person runs on a computer to let
 * kira show and steer the coding sessions there.
 *
 *   bun connector connect <kira's door address> [--dir <folder>] [--name <name>]
 *   bun connector run [--dir <folder>]
 *   bun connector folder "<project name>" <folder>
 *   bun connector setup
 *   bun connector agent list | add "<name>" --like <agent> --set NAME=value
 *   bun connector mcp <kira's door address>
 *   bun connector key <kira's door address>
 *   bun connector bot list | say <bot> "<words>" | wait <conversation> [--json]
 *   bun connector session start "<prompt>" | say <session> "<words>" | stop <session> | list | show <session> [--json]
 *
 * Each takes `--help`; what may be typed is declared in Cli.ts.
 *
 * `connect` signs this machine in, then runs. `run` uses the sign-in kept
 * from before. Sessions start in `--dir`, or the folder this was run from.
 * `folder` keeps a folder on this machine for one project: sessions filed
 * under it start there, and nowhere else if that folder is ever gone.
 * `setup` shows what a project would run and copy here before a session's agent
 * starts, what it runs when you press Run, what it would run when one is archived, and the tool
 * servers its agents would use, and asks whether it may. So does a browser for agents. Nothing of it
 * runs until it was allowed this way.
 * Then it asks whether you may open terminals on this machine from kira, and whether your bots may ask
 * to run commands on it: not until you say so there.
 * `agent add` sets up another agent, such as one already here on a second account: what is set for it
 * is given to it as it starts, and kira is told the names alone.
 * `browser` is not for a person: the connector has an agent start it, for the tools of the browser it
 * was given (BrowserTools.ts). Nor is `program`, for the tools of a program its person gave a bot (Programs.ts).
 * `mcp` is for an agent that only starts local programs: it passes the agent's calls to kira's
 * door and back (Mcp.ts), on a sign-in of its own.
 * `key` keeps a key for scripts (ScriptKey.ts), and `bot` talks to kira's bots on it (Bots.ts),
 * and `session` starts and follows coding sessions (Sessions.ts). What
 * a script reads goes to standard output alone, and what is said beside it to standard error.
 * Where that folder is a git repository, each session works in a worktree and
 * on a branch of its own (see Places.ts and SessionPlaces.ts); otherwise in the folder itself.
 *
 * The coding agents run here, as the person, on the sign-ins already on
 * this machine. kira is never given one. Each runs as a process of its own
 * over the protocol (Acp.ts), for as long as this program holds the line.
 */

const CONNECT_HELP = "Copy the connect command from Machines in kira and run it here."

const signedOut = (address: string) => {
	const door = doorOf(address)
	const help =
		door === undefined
			? CONNECT_HELP
			: `To reconnect, run bun connector connect '${door.replaceAll("'", String.raw`'\''`)}'`
	return `This machine was disconnected from kira, or its sign-in ended. ${help}`
}

const withRecovery = (address: string) =>
	Effect.mapError((error: { readonly status?: number; readonly message: string }) =>
		error.status === 401 ? new SignedOut({ message: signedOut(address) }) : error,
	)

const now = Clock.currentTimeMillis

/** How this program is started from any folder: by Bun from a clone, or as a program of its own. */
const itself = (): ReadonlyArray<string> => {
	const [, script = ""] = process.argv
	return script.startsWith("/$bunfs/") ? [process.execPath] : [process.execPath, script]
}

/** Asks whoever sits at this terminal. One that closes instead has answered nothing. */
const asking = (terminal: Terminal.Terminal) => (line: string) =>
	Effect.andThen(terminal.display(line), terminal.readLine).pipe(Effect.orElseSucceed(() => ""))

/** Why a command did nothing. The command line says it to whoever ran it, and ends with 1. */
const notDone = (message: string) => Effect.fail(new CliError.UserError({ cause: message }))

const say = (line: string) => Console.log(line)

const saying = Effect.mapError(
	(error: { readonly message: string }) => new CliError.UserError({ cause: error.message }),
)

/** Says what a start or a message came to: the session's id alone where a script reads it. */
const toldOf = (
	did:
		| { readonly _tag: "Waits"; readonly why: string }
		| { readonly _tag: "Did"; readonly done: string; readonly code?: string },
	json: boolean,
) =>
	Effect.gen(function* () {
		if (did._tag === "Waits") {
			if (json) {
				yield* Console.log(JSON.stringify({ waits: did.why }))
			}
			return yield* notDone(plainly(did.why))
		}
		if (json) {
			return yield* Console.log(JSON.stringify({ session: did.code ?? null, done: did.done }))
		}
		yield* Console.error(plainly(did.done))
		return yield* did.code === undefined ? Effect.void : Console.log(plainly(did.code))
	})

/** Why a session that was followed goes no further by itself; null where it is simply done. */
const STOPPED: Readonly<Record<Standing, string | null>> = {
	going: null,
	rests: null,
	ended: null,
	asks: "It waits for you to answer it in kira:",
	held: "What was said to it waits for you to send it in kira:",
	failed: "It ended before its agent said anything:",
}

/** The sign-in kept from before. */
const signedIn = Effect.flatMap(
	readKept(),
	Option.match({
		onNone: () => notDone(`This machine is not connected yet. ${CONNECT_HELP}`),
		onSome: Effect.succeed,
	}),
)

/** What a tool server's secrets are read from: this program's own environment. */
const variables = (name: string) => process.env[name]

/** Holds the line to kira, dialing again whenever it goes. */
const hold = (signed: Kept, { dir }: Going) =>
	Effect.gen(function* () {
		const cwd = resolve(dir ?? ".")
		const files = yield* Effect.context<FileSystem.FileSystem>()
		const reach = yield* Effect.context<HttpClient | ChildProcessSpawner>()
		const connect = yield* WebSocketConstructor
		const signedIn = yield* signedInAs(signed, now)
		const kira = kiraOf(signedIn)
		const places = makeSessionPlaces(yield* thisMachine)
		const browsers = yield* makeBrowsers({
			find: findBrowser,
			listen: BunHttpServer.make({ hostname: "127.0.0.1", port: 0 }),
			itself: itself(),
			mayType: Effect.provideContext(terminals.allowed, files),
		})
		// one bridge over every line this program holds: the agents it runs go on while a line is
		// away, and what they say waits for the next
		const bridge = yield* makeBridge(kira, {
			// a message cut off with a line is not typed again over the next
			deliveries: yield* makeDeliveries,
			cwd,
			door: signedIn.door,
			arranging: yield* makeArranging({ start: cwd, browser: browsers.offered }),
			browsers,
			programs: yield* makePrograms({ variables, itself: itself() }),
			places,
			landing: makeLanding(places, yield* runningHere),
			agreed: {
				is: (project: string, text: ProjectText) =>
					Effect.provideContext(isAgreed(project, text), files),
			},
			variables,
			tryServer: (server) => Effect.provideContext(tryServer(server, variables), reach),
			scripts: yield* makeArchiveScripts((project, script) =>
				Effect.provideContext(isArchiveAgreed(project, script), files),
			),
			pictures: yield* makePictures(picturesPath(signedIn.door)),
			folderActs: yield* makeFolderActs(),
			shells: { allowed: Effect.provideContext(terminals.allowed, files), open: openPty },
			data: {
				dial: Effect.flatMap(signedIn.current, (current) =>
					Effect.provideService(dial(current, DATA_PATH), WebSocketConstructor, connect),
				).pipe(Effect.provideContext(reach)),
				connect,
			},
			log: (line) => Console.log(line),
		})
		const start = () =>
			Effect.gen(function* () {
				// kira answers 401 once this machine was disconnected there
				const asked = yield* Effect.result(kira.sessions)
				const refused = Result.isFailure(asked)
					? refusedFirst(asked.failure, signedOut(signed.door))
					: undefined
				if (refused !== undefined) {
					return yield* Effect.fail(refused)
				}
				const machine = yield* kira.machine
				if (machine !== undefined) {
					// for the session commands alone: a line is held just as well without it
					yield* Effect.ignore(Effect.provideContext(keepHere(signedIn.door, machine), files))
				}
				const { line, ended } = yield* dial(yield* signedIn.current)
				yield* Console.log(`Connected to ${signedIn.door}. Sessions start in ${cwd}.`)
				yield* Effect.forkScoped(bridge.over(line))
				// a 401 to any later call ends this try: the next one finds out whether the sign-in is over
				return { ended: Effect.raceFirst(ended, kira.refused) }
			}).pipe(
				Effect.mapError((error) =>
					"ended" in error && error.ended
						? new SignedOut({ message: signedOut(signed.door) })
						: error,
				),
			)
		return yield* holding({
			start,
			again: REDIAL,
			say: (line) => Console.error(line),
		})
	}).pipe(Effect.scoped)

/** What the commands need of this computer. */
type Needs = BunServices.BunServices | HttpClient | WebSocketConstructor

const cli = runCli<CliError.UserError, Needs>({
	connect: (address, name, going) =>
		Effect.gen(function* () {
			const kept = yield* signIn(address, {
				now,
				say: (line) => Console.log(line),
				...(name === null ? {} : { name }),
			})
			yield* Console.log(`Signed in. Kept in ${keptPath()}.`)
			return yield* hold(kept, going)
		}).pipe(saying),
	run: (going) => Effect.flatMap(signedIn, (kept) => hold(kept, going)).pipe(saying),
	folder: (name, path) =>
		Effect.gen(function* () {
			const kept = yield* signedIn
			const folder = resolve(path)
			const files = yield* FileSystem.FileSystem
			const info = yield* Effect.option(files.stat(folder))
			if (Option.isNone(info) || info.value.type !== "Directory") {
				return yield* notDone(`${folder} is not a folder on this machine. Nothing was kept.`)
			}
			const found = yield* kiraOf(yield* signedInAs(kept, now))
				.projects(name)
				.pipe(withRecovery(kept.door))
			const [project, ...others] = found
			if (project === undefined) {
				return yield* notDone(
					`kira has no project named "${name}". Nothing was kept. Check the name on the project's page.`,
				)
			}
			if (others.length > 0) {
				return yield* notDone(
					`kira has ${found.length} projects named "${name}". Nothing was kept. Rename one in kira first.`,
				)
			}
			yield* keepFolder(project, folder)
			return yield* Console.log(
				`Sessions filed under "${project.title}" start in ${folder} on this machine. Kept in ${foldersPath()}.`,
			)
		}).pipe(saying),
	setup: Effect.gen(function* () {
		const kept = yield* signedIn
		// read and answered by a person: not by what is piped in
		if (!process.stdin.isTTY || !process.stdout.isTTY) {
			return yield* notDone("Run this in a terminal: it shows what would run, and asks you.")
		}
		const kira = kiraOf(yield* signedInAs(kept, now))
		const ask = asking(yield* Terminal.Terminal)
		yield* allowing({
			sessions: yield* kira.sessions.pipe(withRecovery(kept.door)),
			is: isAgreed,
			keep: keepAgreed,
			archiving: yield* kira.archiving ?? Effect.succeed([]),
			servers: yield* kira.servers ?? Effect.succeed([]),
			programs: yield* kira.programs ?? Effect.succeed([]),
			browser: yield* findBrowser,
			say: Console.log,
			ask,
		})
		yield* terminals.asking({ say, ask })
		return yield* botCommands.asking({ say, ask })
	}).pipe(saying),
	agents: Effect.gen(function* () {
		const agents = yield* readAgents
		return yield* Console.log(
			agents.length === 0
				? "No agent is set up here."
				: agents
						.map(shownAgent)
						.map(({ id, name, command, variables: names = [] }) =>
							[id, name, command, ...(names.length === 0 ? [] : [names.join(", ")])].join("  "),
						)
						.join("\n"),
		)
	}),
	agentAdd: ({ asks, env, ...agent }) =>
		Effect.gen(function* () {
			const stdio = yield* Stdio.Stdio
			if (asks.length > 0 && !(yield* stdio.stdinIsTerminal)) {
				return yield* notDone("Run this in a terminal: --ask asks you for the value.")
			}
			const typed = yield* Effect.forEach(asks, (name) =>
				Prompt.run(Prompt.Password({ message: name })).pipe(
					Effect.mapBoth({
						onFailure: () => new CliError.UserError({ cause: "Nothing was kept." }),
						onSuccess: (value) => [name, Redacted.value(value)] as const,
					}),
				),
			)
			const {
				id,
				name,
				variables: names = [],
			} = yield* addAgent({ ...agent, env: [...env, ...typed] })
			return yield* Console.log(
				names.length === 0
					? `${name} is set up here, as ${id}. Test it on the Machines page in kira.`
					: `${name} is set up here, as ${id}, with ${names.join(", ")}. If its account is not signed in yet, sign in with the agent's own tool, started with the same set. Then test it on the Machines page in kira.`,
			)
		}).pipe(saying),
	mcp: (address, name) =>
		Effect.gen(function* () {
			const stdio = yield* Stdio.Stdio
			// a person at a terminal signs in; an agent that started this is answered
			if (yield* stdio.stdinIsTerminal) {
				const kept = yield* signIn(address, {
					now,
					what: AGENT,
					say: (line) => Console.log(line),
					...(name === null ? {} : { name }),
				})
				return yield* Console.log(
					`Signed in. Kept in ${keptPath(AGENT)}.\n\nHave your agent start this:\n\n  ${itself().join(" ")} mcp ${kept.door}`,
				)
			}
			const door = doorOf(address)
			const kept = Option.getOrUndefined(yield* readKept(AGENT))
			const again = `In a terminal, run: ${itself().join(" ")} mcp ${door ?? "<door address>"}`
			if (kept === undefined || kept.door !== door) {
				return yield* notDone(`Nobody signed in to kira for this agent. ${again}`)
			}
			return yield* passing(yield* signedInAs(kept, now, AGENT), again)
		}).pipe(saying),
	browser: browserTools(variables).pipe(saying),
	program: programTools(variables).pipe(saying),
	key: (address) =>
		Effect.gen(function* () {
			const stdio = yield* Stdio.Stdio
			const typed = (yield* stdio.stdinIsTerminal)
				? Redacted.value(
						yield* Effect.mapError(
							Prompt.run(Prompt.Password({ message: "The key" })),
							() => new CliError.UserError({ cause: "Nothing was kept." }),
						),
					)
				: yield* Stream.mkString(Stream.decodeText(stdio.stdin))
			const held = yield* scriptKeyOf(address, typed)
			// one that opens nothing is said now, not when a script first needs it
			yield* listBots(held)
			yield* keepScriptKey(held)
			return yield* Console.log(`Kept in ${scriptKeyPath()}.`)
		}).pipe(saying),
	bots: (json) =>
		Effect.gen(function* () {
			const bots = yield* listBots(yield* scriptKey)
			if (json) {
				return yield* Console.log(JSON.stringify(bots))
			}
			return yield* Console.log(
				bots.length === 0
					? "You have no bot in kira to talk to."
					: bots
							.map(({ id, name, purpose }) =>
								plainly([name, id, ...(purpose === "" ? [] : [purpose])].join("  ")),
							)
							.join("\n"),
			)
		}).pipe(saying),
	say: ({ to, message, once, json }) =>
		Effect.gen(function* () {
			const sent = yield* sayTo(yield* scriptKey, to, message, once ?? randomUUID())
			if (json) {
				return yield* Console.log(JSON.stringify(sent))
			}
			yield* Console.error(`Sent. You can read it at ${plainly(sent.url)}`)
			return yield* Console.log(plainly(sent.chat))
		}).pipe(saying),
	wait: (chat, after, json) =>
		Effect.gen(function* () {
			const { more: _, ...read } = yield* waitFor(yield* scriptKey, chat, after)
			const answer = read.said.at(-1)
			if (json) {
				yield* Console.log(JSON.stringify(read))
			} else if (answer !== undefined) {
				yield* Console.log(plainly(answer.text))
			}
			return yield* read.state === "ready"
				? Effect.void
				: notDone(
						plainly(
							`${read.bot} is not done (${read.state}). ${read.why ?? "It goes no further."} ${read.url}`,
						),
					)
		}).pipe(saying),
	sessionStart: ({ dir, json, once, ...typed }) =>
		Effect.gen(function* () {
			const starting = { ...typed, dir: resolve(dir ?? "."), once: once ?? randomUUID() }
			return yield* toldOf(yield* startSession(yield* scriptKey, starting), json)
		}).pipe(saying),
	sessionSay: ({ session, message, once, json }) =>
		Effect.gen(function* () {
			const key = once ?? randomUUID()
			return yield* toldOf(yield* sayToSession(yield* scriptKey, session, message, key), json)
		}).pipe(saying),
	sessionStop: (session, json) =>
		Effect.gen(function* () {
			return yield* toldOf(yield* stopSession(yield* scriptKey, session, randomUUID()), json)
		}).pipe(saying),
	sessions: (json) =>
		Effect.gen(function* () {
			const { sessions, more, whole } = yield* listSessions(yield* scriptKey)
			if (json) {
				return yield* Console.log(JSON.stringify(whole))
			}
			yield* Console.log(
				sessions.length === 0
					? "You have no coding session in kira."
					: sessions
							.map(({ id, state, title, project }) =>
								plainly(
									[
										id,
										state ?? "starting",
										title,
										...(project === undefined ? [] : [project]),
									].join("  "),
								),
							)
							.join("\n"),
			)
			return yield* more ? Console.error("There are older ones in kira.") : Effect.void
		}).pipe(saying),
	sessionShow: (session, follow, json) =>
		Effect.gen(function* () {
			const held = yield* scriptKey
			if (!follow) {
				const shown = yield* showSession(held, session)
				if (json) {
					return yield* Console.log(JSON.stringify(shown.whole))
				}
				yield* Console.error(plainly(`${shown.title}: ${shown.state ?? "starting"}. ${shown.url}`))
				return yield* (shown.said ?? null) === null
					? Effect.void
					: Console.log(plainly(shown.said ?? ""))
			}
			// each look that says something new: its line for a script, the new words for a person
			let last = ""
			const { shown, standing } = yield* followSession(held, session, (look) =>
				Effect.suspend(() => {
					const { said, state, turn, unread, whole } = look
					const now = json ? JSON.stringify([state, turn, unread, said]) : (said ?? "")
					if (now === last || now === "") {
						return Effect.void
					}
					const words = json ? JSON.stringify(whole) : plainly(sinceThen(last, now))
					last = now
					return Console.log(words)
				}),
			)
			const why = STOPPED[standing]
			return yield* why === null ? Effect.void : notDone(plainly(`${why} ${shown.url}`))
		}).pipe(saying),
})

BunRuntime.runMain(
	cli(process.argv.slice(2)).pipe(
		Effect.provide([BunServices.layer, BunSocket.layerWebSocketConstructor, FetchHttpClient.layer]),
	),
)
