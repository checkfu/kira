import { fileURLToPath } from "node:url"
import { makeBoard } from "@kira/board/Board"
import { STARTING_BACKUP_FILE_KEY } from "@kira/server/StartingBackup"
import { Console, Data, Deferred, Effect, FileSystem, Ref, Stream } from "effect"
import { ChildProcess } from "effect/process"
import { stripVTControlCharacters } from "node:util"
import { BEA } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { seeded } from "../apps/app/scenes/index.ts"
import { memory } from "../packages/board/test/sqlite.ts"

// A workspace of its own on this machine, holding one scene: a local stage started empty, handed
// the scene as a backup, which its workspace takes before anyone asks it anything.

/** A look that could not be taken, and why. */
export class LookFailed extends Data.TaggedError("LookFailed")<{ readonly message: string }> {}

const ROOT = fileURLToPath(new URL("..", import.meta.url))

/** Whether the stage's own output goes to this run's, as it is said. */
const LOOK_DEBUG = process.env["LOOK_DEBUG"] === "1"

/** Where a local stage keeps what its workers stored, one folder for each store. */
const STORED = `${ROOT}.alchemy/local`

/**
 * Where a stage's starting backup is written for the stack to read, beside the stage's stores and
 * under its name: what takes away an earlier look takes it away too.
 */
const startingFile = (stage: string) =>
	`${STORED}/${stage.replaceAll("_", "-")}-starting-backup.json`

/** The app's address in what `dev` prints once it is up: `{ app: "http://…", door: … }`. */
export const addressIn = (printed: string): string | undefined =>
	/\bapp["']?\s*[:=]\s*["']?(https?:\/\/[^\s"',}]+)/u.exec(stripVTControlCharacters(printed))?.[1]

/** The door's, printed after the app's. */
const doorIn = (printed: string): string | undefined =>
	/\bdoor["']?\s*[:=]\s*["']?(https?:\/\/[^\s"',}]+)/u.exec(stripVTControlCharacters(printed))?.[1]

/** Takes away what an earlier look left in this stage: a scene goes only into an empty workspace. */
const emptied = (stage: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		if (!(yield* files.exists(STORED))) {
			return
		}
		const named = `-${stage.replaceAll("_", "-")}-`
		const left = (yield* files.readDirectory(STORED)).filter((each) => each.includes(named))
		yield* Effect.forEach(left, (each) => files.remove(`${STORED}/${each}`, { recursive: true }))
	})

/** Where a running stage answers: the app a person opens, and the door agents and machines come to. */
interface Addresses {
	readonly app: string
	readonly door: string
}

/** A local stage of this name, running until the scope closes. */
const started = (stage: string, standin: boolean, startingBackup: string) =>
	Effect.gen(function* () {
		yield* emptied(stage)
		const withKeys = standin
			? {
					// the stand-in answers as an agent service under keys it makes up: a look at the
					// pages whose keys live there holds nobody's
					CHECKFU_URL: "http://localhost:4390",
					CHECKFU_API_KEY: "look",
				}
			: {}
		if (standin) {
			const up = yield* Deferred.make<void, LookFailed>()
			const said = yield* Ref.make("")
			const service = yield* ChildProcess.make(
				"bun",
				["apps/server/tools/host-standin.ts", "4390"],
				{ cwd: ROOT, extendEnv: true },
			)
			yield* service.all.pipe(
				Stream.decodeText(),
				Stream.runForEach((text) =>
					Ref.updateAndGet(said, (before) => (before + text).slice(-4000)).pipe(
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
					Effect.flatMap((all) => {
						const app = addressIn(all)
						const door = doorIn(all)
						return app === undefined || door === undefined
							? Effect.void
							: Deferred.succeed(address, { app, door })
					}),
				),
			),
			// it stopped, or was never heard from: what it said last is why. A stage that stops after it
			// came up can no longer fail the take, so it says its last words where the run's log shows them
			Effect.andThen(Ref.get(said)),
			Effect.flatMap((all) =>
				addressIn(all) === undefined
					? Deferred.fail(
							address,
							new LookFailed({ message: `The stage stopped.\n${all.slice(-4000)}` }),
						)
					: Console.error(`The stage stopped after it came up:\n${all.slice(-4000)}`),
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

/**
 * A running stage that holds these scenes and nothing else; answers where it is. With
 * `standin`, the agent service stand-in runs beside it, so pages that read a workspace's model
 * keys show them as the stand-in holds them.
 */
export const stagedWithDoor = (
	name: string,
	scenes: ReadonlyArray<Scene>,
	options?: { readonly standin?: boolean },
) =>
	Effect.gen(function* () {
		const backup = seeded(makeBoard(memory()), scenes).backup()
		return yield* started(
			`look_${name.replaceAll("-", "_")}`,
			options?.standin === true,
			JSON.stringify(backup),
		)
	})

/** The same, for one who asks only the app: its address. */
export const staged = (...given: Parameters<typeof stagedWithDoor>) =>
	Effect.map(stagedWithDoor(...given), ({ app }) => app)
