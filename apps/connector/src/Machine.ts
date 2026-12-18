import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type { PlatformError } from "effect/PlatformError"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"
import { SAID_TOO_MUCH } from "./Differing.ts"
import type { Git } from "./Places.ts"

/**
 * What the connector works on this machine with: git, the files, and other programs. They are
 * taken once, from the services the program runs under (at its main, or a test's own), so what is
 * built from them holds no requirements and a test can put its own in their place.
 */
export interface Machine {
	readonly git: Git
	readonly files: FileSystem.FileSystem
	readonly spawner: ChildProcessSpawner["Service"]
}

/** The most a program is read to say, in characters: past it the answer is SAID_TOO_MUCH. */
const SAID_MOST = 4 * 1024 * 1024

/** The most of git's error output that is kept: the end of it, where it says why. */
const ERR_MOST = 2000

/** How long git is given. */
const GIT_TIME = "30 seconds"

/** What a program printed, as text. */
const printed = (stream: Stream.Stream<Uint8Array, PlatformError>) =>
	Stream.mkString(Stream.decodeText(stream))

/** git on this machine, as the person: never asking at a prompt, and given half a minute. */
export const makeGit =
	(spawner: ChildProcessSpawner["Service"]): Git =>
	(cwd, args, more) =>
		Effect.scoped(
			Effect.gen(function* () {
				const child = yield* spawner.spawn(
					ChildProcess.make("git", ["-C", cwd, ...args], {
						env: { GIT_TERMINAL_PROMPT: "0", ...more },
						extendEnv: true,
						stdin: "ignore",
					}),
				)
				// stderr is read too, so a git that fills it does not wait on us
				const [out, err, code] = yield* Effect.all(
					[printed(child.stdout), printed(child.stderr), child.exitCode],
					{ concurrency: "unbounded" },
				)
				return out.length > SAID_MOST
					? { code: SAID_TOO_MUCH, out: "" }
					: { code: Number(code), out, err: err.slice(-ERR_MOST) }
			}),
		).pipe(
			Effect.timeoutOrElse({
				duration: GIT_TIME,
				orElse: () => Effect.succeed({ code: -1, out: "" }),
			}),
			Effect.orElseSucceed(() => ({ code: -1, out: "" })),
		)

/** The machine this runs on, from the services it runs under. */
export const thisMachine: Effect.Effect<
	Machine,
	never,
	ChildProcessSpawner | FileSystem.FileSystem
> = Effect.gen(function* () {
	const spawner = yield* ChildProcessSpawner
	const files = yield* FileSystem.FileSystem
	return { git: makeGit(spawner), files, spawner }
})
