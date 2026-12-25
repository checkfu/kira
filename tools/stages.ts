import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs"
import { parseArgs } from "node:util"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Option, Schema, Schedule, Stream } from "effect"
import type { PlatformError } from "effect"
import { ChildProcess } from "effect/process"
import { SCENES } from "../apps/app/scenes/index.ts"
import { EVERYONE, PEOPLE } from "../apps/app/scenes/people.ts"
import { emptied, FAILED, LookFailed, marked, ROOT, stageNamed, startingFile } from "./Stage.ts"

// `bun run stage`: a whole kira of its own on this machine, for an agent (or a person) to drive. It
// stays up after the command ends, held by a process of its own that `stop` ends with all it began.

const USAGE = `bun run stage <scene>        starts a stage that holds the scene, and prints one line of JSON
bun run stage stop <name>    stops it, with everything it started, and takes its data away
bun run stage list           the stages of this checkout, a line of JSON each

Scenes: ${[...SCENES.keys()].join(", ")}`

/** What is kept of each stage: how to reach it and stop it, its log, and the app's bundled packages. */
const KEPT = `${ROOT}.alchemy/stages`

/** A process, known by when it began too: a number is given again once its process is gone. */
const Process = Schema.Struct({ pid: Schema.Int, began: Schema.String })
type Process = typeof Process.Type

const Person = Schema.Struct({ email: Schema.String, app: Schema.String })

/** What a started stage says of itself: the one line `stage` prints. */
const Stage = Schema.Struct({
	name: Schema.String,
	scene: Schema.String,
	/** the scene's own page, as its owner */
	page: Schema.String,
	app: Schema.String,
	door: Schema.String,
	standin: Schema.NullOr(Schema.String),
	/** each person by what they are: open `app` in a browser, or ask it over HTTP, to be them */
	people: Schema.Record(Schema.String, Person),
	log: Schema.String,
	/** finds what failed in the log */
	failures: Schema.String,
	stop: Schema.String,
})
const Kept = Schema.Struct({
	said: Stage,
	/** the process that holds the stage, and those it began */
	holder: Process,
	began: Schema.Array(Process),
})
const KeptText = Schema.fromJsonString(Kept)

const folderOf = (name: string) => `${KEPT}/${name}`
const logOf = (name: string) => `${folderOf(name)}/server.log`
const fileOf = (name: string) => `${folderOf(name)}/stage.json`

interface Running extends Process {
	readonly parent: number
}

/** Every process of this machine, each with the one that began it. */
const running = Effect.gen(function* () {
	const listed = yield* ChildProcess.make("ps", ["-axo", "pid=,ppid=,lstart="], {
		env: { LC_ALL: "C" },
		extendEnv: true,
	})
	const text = yield* listed.stdout.pipe(Stream.decodeText(), Stream.mkString)
	return text.split("\n").flatMap((line): ReadonlyArray<Running> => {
		const [, pid, parent, began] = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/u.exec(line) ?? []
		return pid === undefined || parent === undefined || began === undefined
			? []
			: [{ pid: Number(pid), parent: Number(parent), began }]
	})
}).pipe(Effect.scoped)

/** What a process began, and what those began, itself left out. */
const under = (all: ReadonlyArray<Running>, pid: number): ReadonlyArray<Process> =>
	all.flatMap((each) =>
		each.parent === pid ? [{ pid: each.pid, began: each.began }, ...under(all, each.pid)] : [],
	)

/** Those of these processes that still run. */
const alive = (these: ReadonlyArray<Process>) =>
	Effect.map(running, (all) =>
		these.filter((each) => all.some(({ pid, began }) => pid === each.pid && began === each.began)),
	)

/** Asks a process to end; one that is gone already has. */
const end = (pid: number, how: "SIGTERM" | "SIGKILL") =>
	Effect.ignore(
		Effect.try({
			try: () => process.kill(pid, how),
			catch: (error) =>
				new LookFailed({ message: `Process ${pid} was not told: ${String(error)}` }),
		}),
	)

/** Waits until none of these runs, for so many seconds; answers those that still do. */
const ended = (these: ReadonlyArray<Process>, seconds: number) =>
	alive(these).pipe(
		Effect.repeat({
			until: (left) => left.length === 0,
			schedule: Schedule.spaced("500 millis"),
			times: seconds * 2,
		}),
		Effect.andThen(alive(these)),
	)

const kept = (name: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		return /^[a-z0-9_]+$/u.test(name) && (yield* files.exists(fileOf(name)))
			? Option.some(yield* Schema.decodeEffect(KeptText)(yield* files.readFileString(fileOf(name))))
			: Option.none()
	})

/** Writes what is heard to the log a line at a time, each that says something failed under one word. */
const logged = (file: string) => {
	let rest = ""
	return (text: string) =>
		Effect.sync(() => {
			const lines = (rest + text).split("\n")
			rest = lines.pop() ?? ""
			appendFileSync(file, lines.map((line) => `${marked(line)}\n`).join(""))
		})
}

/** Holds a stage up until it is told to end: what `start` leaves running. */
const hold = (name: string, sceneName: string) =>
	Effect.gen(function* () {
		const scene = SCENES.get(sceneName)
		if (scene === undefined) {
			return yield* new LookFailed({ message: `No scene is called ${sceneName}.` })
		}
		const files = yield* FileSystem.FileSystem
		const log = logOf(name)
		const at = yield* stageNamed(name, [scene], {
			standin: true,
			people: EVERYONE,
			cache: `${folderOf(name)}/vite`,
			heard: logged(log),
		})
		const all = yield* running
		const holder = all.find(({ pid }) => pid === process.pid)
		if (holder === undefined) {
			return yield* new LookFailed({ message: "This process is not listed." })
		}
		const said: typeof Stage.Type = {
			name,
			scene: sceneName,
			page: new URL(scene.path, at.app).href,
			app: at.app,
			door: at.door,
			standin: at.standin ?? null,
			people: Object.fromEntries(
				EVERYONE.map((who) => [who, { email: PEOPLE[who].email, app: at.as[who] ?? at.app }]),
			),
			log,
			failures: `grep ^${FAILED} ${log}`,
			stop: `bun run stage stop ${name}`,
		}
		const written = yield* Schema.encodeEffect(KeptText)({
			said,
			holder: { pid: holder.pid, began: holder.began },
			began: under(all, process.pid),
		})
		// whole or not at all: whoever waits for it reads it as soon as it is there
		yield* files.writeFileString(`${fileOf(name)}.new`, written)
		yield* files.rename(`${fileOf(name)}.new`, fileOf(name))
		return yield* Effect.never
	}).pipe(Effect.scoped)

const start = (sceneName: string) =>
	Effect.gen(function* () {
		if (!SCENES.has(sceneName)) {
			return yield* new LookFailed({ message: `No scene is called ${sceneName}.\n\n${USAGE}` })
		}
		const name = `stage_${sceneName.replaceAll("-", "_").slice(0, 16)}_${randomBytes(3).toString("hex")}`
		const held = yield* Effect.sync(() => {
			mkdirSync(folderOf(name), { recursive: true })
			const log = openSync(logOf(name), "a")
			const child = spawn(process.execPath, [import.meta.filename, "hold", name, sceneName], {
				cwd: ROOT,
				detached: true,
				stdio: ["ignore", log, log],
			})
			child.unref()
			closeSync(log)
			return child
		})
		const files = yield* FileSystem.FileSystem
		yield* Console.error(`Starting ${name}. Its log: ${logOf(name)}`)
		yield* Effect.gen(function* () {
			if (yield* files.exists(fileOf(name))) {
				return true
			}
			return held.exitCode !== null || held.signalCode !== null
				? yield* new LookFailed({
						message: `The stage did not come up.\n${(yield* files.readFileString(logOf(name))).slice(-4000)}`,
					})
				: false
		}).pipe(
			Effect.repeat({ until: (up) => up, schedule: Schedule.spaced("500 millis") }),
			// whoever asked gave up before it was up: nothing would say later that it runs
			Effect.onInterrupt(() => (held.pid === undefined ? Effect.void : end(held.pid, "SIGTERM"))),
		)
		const stage = yield* kept(name)
		if (Option.isSome(stage)) {
			yield* Console.log(JSON.stringify(stage.value.said))
		}
	})

const stop = (name: string) =>
	Effect.gen(function* () {
		const found = yield* kept(name)
		if (Option.isNone(found)) {
			return yield* new LookFailed({ message: `No stage of this checkout is called ${name}.` })
		}
		const { holder, began } = found.value
		// what it began since it came up is its too: a worker made again after a change of its code
		const now = (yield* alive([holder])).length === 0 ? [] : under(yield* running, holder.pid)
		const all = [holder, ...began, ...now]
		if (now.length > 0) {
			yield* end(holder.pid, "SIGTERM")
		}
		// the holder ends what it began, in order; what is left after that is ended here
		const left = yield* ended(all, now.length > 0 ? 30 : 0)
		yield* Effect.forEach(left, ({ pid }) => end(pid, "SIGKILL"))
		const still = yield* ended(left, 5)
		if (still.length > 0) {
			return yield* new LookFailed({
				message: `Still running: ${still.map(({ pid }) => pid).join(", ")}`,
			})
		}
		yield* emptied(name)
		const files = yield* FileSystem.FileSystem
		const state = `${ROOT}.alchemy/state/kira/${name}`
		// its buckets and key-value stores are kept by ids of their own, which only its state says
		const parts = (yield* files.exists(state)) ? yield* files.readDirectory(state) : []
		const ids = yield* Effect.forEach(parts, (part) =>
			Effect.map(files.readFileString(`${state}/${part}`), (text) =>
				[...text.matchAll(/"dev:([0-9a-f-]{36})"/gu)].map(([, id]) => id),
			),
		)
		const stores = [...new Set(ids.flat())].flatMap((id) =>
			["kv", "r2"].map((kind) => `${ROOT}.alchemy/local/${kind}/dev_${id}`),
		)
		const built = `${ROOT}.alchemy/bundles`
		const bundles = ((yield* files.exists(built)) ? yield* files.readDirectory(built) : []).flatMap(
			(each) => (each.startsWith(`kira-${name}-`) ? [`${built}/${each}`] : []),
		)
		yield* Effect.forEach(
			[...stores, ...bundles, state, startingFile(name), folderOf(name)],
			(each) => files.remove(each, { recursive: true, force: true }),
		)
		yield* Console.log(JSON.stringify({ stopped: name, killed: left.length }))
	})

const list = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const names = (yield* files.exists(KEPT)) ? yield* files.readDirectory(KEPT) : []
	for (const name of names) {
		const found = yield* kept(name)
		if (Option.isSome(found)) {
			const up = (yield* alive([found.value.holder])).length > 0
			yield* Console.log(JSON.stringify({ ...found.value.said, up }))
		}
	}
})

const { positionals } = parseArgs({ allowPositionals: true })
const [first, second, third] = positionals
const main: Effect.Effect<
	void,
	LookFailed | PlatformError.PlatformError | Schema.SchemaError,
	NodeServices.NodeServices
> =
	first === undefined
		? Console.log(USAGE)
		: first === "list"
			? list
			: first === "stop"
				? stop(second ?? "")
				: first === "hold"
					? hold(second ?? "", third ?? "")
					: start(first)

NodeRuntime.runMain(
	main.pipe(
		Effect.tapError((error) => Console.error(error.message)),
		Effect.provide(NodeServices.layer),
	),
	{ disableErrorReporting: true },
)
