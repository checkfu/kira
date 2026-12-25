import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { gitErrors, printed } from "./ProgramOutput.ts"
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

/** How long git is given. */
const GIT_TIME = "30 seconds"
/**
 * How long it is given to write a checkout: a large repository, or its person's own checkout hooks,
 * can take minutes, and a session without its folder is not started.
 */
const CHECKOUT_TIME = "5 minutes"
const CHECKS_OUT: ReadonlySet<string> = new Set(["worktree", "sparse-checkout", "checkout"])

/** git on this machine, as the person: never asking at a prompt, and given only so long. */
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
					[printed(child.stdout), gitErrors(child.stderr), child.exitCode],
					{ concurrency: "unbounded" },
				)
				return out === null ? { code: SAID_TOO_MUCH, out: "" } : { code: Number(code), out, err }
			}),
		).pipe(
			Effect.timeoutOrElse({
				duration: CHECKS_OUT.has(args[0] ?? "") ? CHECKOUT_TIME : GIT_TIME,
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
