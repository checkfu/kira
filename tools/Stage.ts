import { createServer } from "node:net"
import { fileURLToPath } from "node:url"
import { makeBoard } from "@kira/board/Board"
import { STARTING_BACKUP_FILE_KEY } from "@kira/server/StartingBackup"
import { Console, Data, Deferred, Effect, FileSystem, Ref, Stream } from "effect"
import { ChildProcess } from "effect/process"
import { stripVTControlCharacters } from "node:util"
import { BEA } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { seeded } from "../apps/app/scenes/index.ts"
import { emailsOf, peopled } from "../apps/app/scenes/people.ts"
import type { Who } from "../apps/app/scenes/people.ts"
import { memory } from "../packages/board/test/sqlite.ts"
import { peopleSetting, STAGE_PEOPLE_KEY } from "./StagePeople.ts"

// A workspace of its own on this machine, holding one scene: a local stage started empty, handed
// the scene as a backup, which its workspace takes before anyone asks it anything.

/** A look that could not be taken, and why. */
export class LookFailed extends Data.TaggedError("LookFailed")<{ readonly message: string }> {}

export const ROOT = fileURLToPath(new URL("..", import.meta.url))

/** Whether the stage's own output goes to this run's, as it is said. */
const LOOK_DEBUG = process.env["LOOK_DEBUG"] === "1"

/** Where a local stage keeps what its workers stored, one folder for each store. */
const STORED = `${ROOT}.alchemy/local`
/** Where it keeps what its workers' own caches hold, a folder for each worker. */
const CACHED = `${STORED}/cache`

/**
 * Where a stage's starting backup is written for the stack to read, beside the stage's stores and
 * under its name: what takes away an earlier look takes it away too.
 */
export const startingFile = (stage: string) =>
	`${STORED}/${stage.replaceAll("_", "-")}-starting-backup.json`

/** An address in what `dev` prints once it is up: `{ app: "http://…", door: … }`. */
const addressOf = (name: string) => {
	const named = new RegExp(String.raw`\b${name}["']?\s*[:=]\s*["']?(https?://[^\s"',}]+)`, "u")
	return (printed: string): string | undefined => named.exec(stripVTControlCharacters(printed))?.[1]
}
const appIn = addressOf("app")
const doorIn = addressOf("door")
const peopleIn = addressOf("people")

/**
 * Whether a folder among the stores is this stage's. A store is named after its stage and the
 * sixteen letters of its own that follow: `look-code` is not `look-code-project`.
 */
export const isStoreOf = (stage: string, folder: string): boolean =>
	new RegExp(`-${stage.replaceAll("_", "-")}-[a-z0-9]{16}(?:-|$)`, "u").test(folder)

/** Takes away what is kept of this stage, and of no other: a scene goes only into an empty workspace. */
export const emptied = (stage: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		for (const folder of [STORED, CACHED]) {
			const held = (yield* files.exists(folder)) ? yield* files.readDirectory(folder) : []
			yield* Effect.forEach(
				held.filter((each) => isStoreOf(stage, each)),
				(each) => files.remove(`${folder}/${each}`, { recursive: true }),
			)
		}
	})

/** Where a running stage answers: the app a person opens, and the door agents and machines come to. */
export interface Addresses {
	readonly app: string
	readonly door: string
	/** the agent service's stand-in, where one runs beside it */
	readonly standin: string | undefined
	/** the app as each of the stage's people sees it, by what they are; the app itself is its owner's */
	readonly as: Readonly<Record<string, string>>
}

export interface StageOptions {
	/** runs the agent service's stand-in beside it */
	readonly standin?: boolean
	/** the people on the board, each at an address of their own: only its owner when left out */
	readonly people?: ReadonlyArray<Who>
	/** where it bundles the app's packages: the checkout's one place when left out, for one stage at a time */
	readonly cache?: string
	/** hears everything its processes print, as it comes */
	readonly heard?: (text: string) => Effect.Effect<void>
}

/** The word a line of a stage's log begins with when it says that something failed. */
export const FAILED = "FAILED"
const FAILS =
	/"level":"(?:ERROR|FATAL)"|^\[[\d:.]+\] ERROR\b|\bUncaught\b|\(!\) Failed|Internal server error|The stage stopped/u

/** A line of a stage's log, under one word when it says that something failed, whoever said it. */
export const marked = (line: string): string => (FAILS.test(line) ? `${FAILED} ${line}` : line)

/** A port of this machine's own that nothing listens on now. */
const freePort = Effect.callback<number, LookFailed>((resume) => {
	const server = createServer()
	server.once("error", (error) =>
		resume(Effect.fail(new LookFailed({ message: `No free port: ${error.message}` }))),
	)
	server.listen(0, "127.0.0.1", () => {
		const at = server.address()
		server.close(() =>
			resume(
				typeof at === "object" && at !== null
					? Effect.succeed(at.port)
					: Effect.fail(new LookFailed({ message: "No free port." })),
			),
		)
	})
})

/** A person's address: the one all of them share, under what they are. */
const addressAs = (shared: string, who: string): string => {
	const at = new URL(shared)
	at.hostname = `${who}.localhost`
	return at.origin
}

/** A local stage of this name, running until the scope closes. */
const started = (
	stage: string,
	{ standin = false, people = [], cache, heard = () => Effect.void }: StageOptions,
	startingBackup: string,
) =>
	Effect.gen(function* () {
		yield* emptied(stage)
		const standinPort = standin ? yield* freePort : undefined
		const doorPort = standin ? yield* freePort : undefined
		const standinAt = standinPort === undefined ? undefined : `http://127.0.0.1:${standinPort}`
		const withKeys =
			standinAt !== undefined
				? {
						// the stand-in answers as an agent service under keys it makes up: a look at the
						// pages whose keys live there holds nobody's
						CHECKFU_URL: standinAt,
						CHECKFU_API_KEY: "look",
					}
				: {}
		if (standinPort !== undefined) {
			const up = yield* Deferred.make<void, LookFailed>()
			const said = yield* Ref.make("")
			const service = yield* ChildProcess.make(
				"bun",
				["apps/server/tools/host-standin.ts", String(standinPort), String(doorPort)],
				{ cwd: ROOT, extendEnv: true },
			)
			yield* service.all.pipe(
				Stream.decodeText(),
				Stream.runForEach((text) =>
					Ref.updateAndGet(said, (before) => (before + text).slice(-4000)).pipe(
						Effect.tap(() => heard(text)),
						Effect.flatMap((all) =>
							all.includes("agent-service stand-in on")
								? Deferred.succeed(up, undefined)
								: Effect.void,
						),
					),
				),
				// it stopped, or was never heard from: what it said last is why
				Effect.andThen(Ref.get(said)),
				Effect.flatMap((all) =>
					Deferred.fail(up, new LookFailed({ message: `The stand-in stopped.\n${all}` })),
				),
				Effect.forkScoped,
			)
			yield* Deferred.await(up).pipe(
				Effect.timeoutOrElse({
					duration: "2 minutes",
					orElse: () =>
						Effect.flatMap(Ref.get(said), (all) =>
							Effect.fail(new LookFailed({ message: `The stand-in did not come up.\n${all}` })),
						),
				}),
			)
		}
		// the backup goes to the stack as a file, not as one setting: a child process takes at most
		// 128 KiB in any one string of its environment on Linux, and a stage of many scenes goes past it
		const backupFile = startingFile(stage)
		yield* Effect.acquireRelease(
			Effect.gen(function* () {
				const files = yield* FileSystem.FileSystem
				yield* files.makeDirectory(STORED, { recursive: true })
				yield* files.writeFileString(backupFile, startingBackup)
			}),
			() =>
				FileSystem.FileSystem.pipe(
					Effect.flatMap((files) => files.remove(backupFile)),
					// what is left of a closed stage is taken away with its stores, the next time it runs
					Effect.ignore,
				),
		)
		const dev = yield* ChildProcess.make(
			"node",
			// no .env: a look holds nobody's keys, and is the same on every machine
			["node_modules/alchemy/bin/cli.js", "dev", "--stage", stage, "--env-file", "/dev/null"],
			{
				cwd: ROOT,
				env: {
					KIRA_OWNER_EMAIL: BEA,
					// the stack reads it (StartingBackup.ts), and the workspace takes it as its first act, while
					// it holds nothing
					[STARTING_BACKUP_FILE_KEY]: backupFile,
					CI: "1",
					npm_execpath: undefined,
					...withKeys,
					KIRA_STAGE_DOOR_PORT: doorPort?.toString(),
					...(cache === undefined ? {} : { KIRA_VITE_CACHE: cache }),
					...(people.length === 0 ? {} : { [STAGE_PEOPLE_KEY]: peopleSetting(emailsOf(people)) }),
				},
				extendEnv: true,
			},
		)
		const address = yield* Deferred.make<Addresses, LookFailed>()
		const said = yield* Ref.make("")
		yield* dev.all.pipe(
			Stream.decodeText(),
			Stream.runForEach((text) =>
				Ref.updateAndGet(said, (before) => (before + text).slice(-20_000)).pipe(
					// LOOK_DEBUG=1 says the stage's own words as they come, for the one debugging a stage
					Effect.tap(() => (LOOK_DEBUG ? Console.error(text.trimEnd()) : Effect.void)),
					Effect.tap(() => heard(text)),
					Effect.flatMap((all) => {
						const app = appIn(all)
						const door = doorIn(all)
						const shared = people.length === 0 ? "" : peopleIn(all)
						return app === undefined || door === undefined || shared === undefined
							? Effect.void
							: Deferred.succeed(address, {
									app,
									door,
									standin: standinAt,
									as: Object.fromEntries(people.map((who) => [who, addressAs(shared, who)])),
								})
					}),
				),
			),
			// it stopped, or was never heard from: what it said last is why. A stage that stops after it
			// came up can no longer fail the take, so it says its last words where the run's log shows them
			Effect.andThen(Ref.get(said)),
			Effect.flatMap((all) =>
				appIn(all) === undefined
					? Deferred.fail(
							address,
							new LookFailed({ message: `The stage stopped.\n${all.slice(-4000)}` }),
						)
					: Effect.andThen(
							heard("The stage stopped after it came up.\n"),
							Console.error(`The stage stopped after it came up:\n${all.slice(-4000)}`),
						),
			),
			// beside the wait for its address: read inline, it would end only with the stage, and the
			// look would wait for that for ever (the gesture job sat at its 30 minutes)
			Effect.forkScoped,
		)
		return yield* Deferred.await(address).pipe(
			Effect.timeoutOrElse({
				duration: "3 minutes",
				orElse: () =>
					Effect.flatMap(Ref.get(said), (all) =>
						Effect.fail(
							new LookFailed({ message: `The stage did not come up.\n${all.slice(-4000)}` }),
						),
					),
			}),
		)
	})

/** A running stage of exactly this name that holds these scenes and people; answers where it is. */
export const stageNamed = (stage: string, scenes: ReadonlyArray<Scene>, options: StageOptions) =>
	Effect.suspend(() =>
		started(
			stage,
			options,
			JSON.stringify(peopled(seeded(makeBoard(memory()), scenes), options.people ?? []).backup()),
		),
	)

/**
 * A running stage that holds these scenes and nothing else; answers where it is. With
 * `standin`, the agent service stand-in runs beside it, so pages that read a workspace's model
 * keys show them as the stand-in holds them.
 */
export const stagedWithDoor = (
	name: string,
	scenes: ReadonlyArray<Scene>,
	options: StageOptions = {},
) => stageNamed(`look_${name.replaceAll("-", "_")}`, scenes, options)

/** The same, for one who asks only the app: its address. */
export const staged = (...given: Parameters<typeof stagedWithDoor>) =>
	Effect.map(stagedWithDoor(...given), ({ app }) => app)
