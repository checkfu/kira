import type { ScriptEnd } from "@kira/wire/MachineApi"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"

// A project's archive script: shell commands run in an archived session's worktree before it is saved
// and removed, to stop what its setup started, say. It comes from kira, where anyone in the workspace
// may write it, and this is one person's computer: it runs only once this machine's owner said yes to
// that very text here (Allowing.ts). What it writes is kept in a file here and never sent to kira.

/** How long it may take. Then it is stopped, and the worktree is put away as it left it. */
const SCRIPT_TAKES = "2 minutes"
/** The most kept of what it writes: the end. */
const OUTPUT_KEPT = 64 * 1024

interface ScriptRun {
	readonly script: string
	readonly cwd: string
	/** what it is told of its session, as a setup script is */
	readonly env: Readonly<Record<string, string>>
	/** the file its output is kept in */
	readonly output: string
}

/** What a stream says, as text, so a letter cut between two reads is still one letter. */
const hear = (stream: Stream.Stream<Uint8Array, PlatformError>, wrote: (text: string) => void) =>
	Stream.runForEach(Stream.decodeText(stream), (more) => Effect.sync(() => wrote(more)))

/**
 * Runs it to its end. Whatever it started and left running is stopped with it: nothing may write in a
 * worktree that is being saved. The spawner starts it as the leader of a group of its own, and stops
 * the whole group when this ends or is interrupted.
 */
const ended = ({ script, cwd, env }: ScriptRun, wrote: (text: string) => void) =>
	Effect.scoped(
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner
			const child = yield* spawner.spawn(
				ChildProcess.make("/bin/sh", ["-c", script], {
					cwd,
					env,
					extendEnv: true,
					stdin: "ignore",
					killSignal: "SIGKILL",
				}),
			)
			const heard = yield* Effect.forkScoped(
				Effect.all([hear(child.stdout, wrote), hear(child.stderr, wrote)], { concurrency: 2 }),
			)
			const code = yield* child.exitCode
			// what it left running is stopped, which closes its output: then all it wrote was heard
			yield* Effect.ignore(child.kill({ killSignal: "SIGKILL" }))
			yield* Fiber.join(heard)
			return Number(code) === 0 ? ("ran" as const) : ("failed" as const)
		}),
	).pipe(Effect.orElseSucceed((): ScriptEnd => "failed"))

const runOf = (
	run: ScriptRun,
	takes: Duration.Input,
): Effect.Effect<ScriptEnd, never, ChildProcessSpawner | FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const path = yield* Path.Path
		let text = ""
		const end = yield* ended(run, (more) => {
			text = (text + more).slice(-OUTPUT_KEPT)
		}).pipe(
			Effect.timeoutOrElse({
				duration: takes,
				orElse: () => Effect.succeed<ScriptEnd>("timed_out"),
			}),
		)
		yield* Effect.ignore(
			Effect.gen(function* () {
				yield* files.makeDirectory(path.dirname(run.output), { recursive: true, mode: 0o700 })
				yield* files.writeFileString(run.output, text, { mode: 0o600 })
			}),
		)
		return end
	})

/**
 * The archive scripts that run now, by session. Each runs apart from the look at the board, which goes
 * on meanwhile. Made once for this program: a line to kira that drops does not stop one.
 */
export const makeArchiveScripts = (
	/** whether this machine's owner said yes to this text for this project, here */
	allows: (project: string, script: string) => Effect.Effect<boolean>,
	takes: Duration.Input = SCRIPT_TAKES,
) =>
	Effect.gen(function* () {
		const scope = yield* Effect.scope
		// what a run needs is taken from where this is made, so what the bridge holds asks for nothing
		const context = yield* Effect.context<ChildProcessSpawner | FileSystem.FileSystem | Path.Path>()
		const going = new Map<string, Fiber.Fiber<ScriptEnd>>()
		return {
			has: (id: string) => going.has(id),
			allows,
			/** Starts one. It is asked about with `came` until it is over. */
			start: (session: string, run: ScriptRun) =>
				Effect.map(
					Effect.forkIn(Effect.provideContext(runOf(run, takes), context), scope),
					(fiber) => void going.set(session, fiber),
				),
			/** How one ended, said once; "going" while it runs; nothing for a session with none. */
			came: (session: string): Effect.Effect<ScriptEnd | "going" | undefined> =>
				Effect.suspend(() => {
					const fiber = going.get(session)
					if (fiber === undefined) {
						return Effect.undefined
					}
					const exit = fiber.pollUnsafe()
					if (exit === undefined) {
						return Effect.succeed("going" as const)
					}
					going.delete(session)
					return Effect.succeed(exit._tag === "Success" ? exit.value : ("failed" as const))
				}),
			/** Stops the ones of sessions that are archived no more. */
			stopBut: (archived: ReadonlyArray<string>) =>
				Effect.forEach(
					[...going].filter(([session]) => !archived.includes(session)),
					([session, fiber]) => {
						going.delete(session)
						return Fiber.interrupt(fiber)
					},
					{ discard: true },
				),
		}
	})
export type ArchiveScripts = Effect.Success<ReturnType<typeof makeArchiveScripts>>
