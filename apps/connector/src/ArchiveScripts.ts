import type { ScriptEnd } from "@kira/wire/MachineApi"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { spawn } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

// A project's archive script: shell commands run in an archived session's worktree before it is saved
// and removed, to stop what its setup started, say. It comes from Kira, where anyone in the workspace
// may write it, and this is one person's computer: it runs only once this machine's owner said yes to
// that very text here (Allowing.ts). What it writes is kept in a file here and never sent to Kira.

/** How long it may take. Then it is stopped, and the worktree is put away as it left it. */
export const SCRIPT_TAKES = "2 minutes"
/** The most kept of what it writes: the end. */
const OUTPUT_KEPT = 64 * 1024

export interface ScriptRun {
	readonly script: string
	readonly cwd: string
	/** what it is told of its session, as a setup script is */
	readonly env: Readonly<Record<string, string>>
	/** the file its output is kept in */
	readonly output: string
}

/**
 * Runs it to its end. Whatever it started and left running is stopped with it: nothing may write in a
 * worktree that is being saved.
 */
const ended = ({ script, cwd, env }: ScriptRun, wrote: (text: string) => void) =>
	Effect.callback<ScriptEnd>((resume) => {
		const child = spawn("/bin/sh", ["-c", script], {
			cwd,
			env: { ...process.env, ...env },
			stdio: ["ignore", "pipe", "pipe"],
			// a group of its own, so all of it can be stopped at once
			detached: true,
		})
		const stop = () => {
			if (child.pid !== undefined) {
				try {
					process.kill(-child.pid, "SIGKILL")
				} catch {
					// all of it is over already
				}
			}
		}
		// as text, so a letter cut between two reads is still one letter
		child.stdout.setEncoding("utf8").on("data", wrote)
		child.stderr.setEncoding("utf8").on("data", wrote)
		child.on("error", () => resume(Effect.succeed("failed")))
		// what it left running is stopped, which closes its output: then all it wrote was heard
		child.on("exit", stop)
		child.on("close", (code) => resume(Effect.succeed(code === 0 ? "ran" : "failed")))
		return Effect.sync(stop)
	})

const runOf = (run: ScriptRun, takes: Duration.Input): Effect.Effect<ScriptEnd> =>
	Effect.gen(function* () {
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
			Effect.tryPromise({
				try: async () => {
					await mkdir(dirname(run.output), { recursive: true, mode: 0o700 })
					await writeFile(run.output, text, { mode: 0o600 })
				},
				catch: () => "unwritten" as const,
			}),
		)
		return end
	})

/**
 * The archive scripts that run now, by session. Each runs apart from the look at the board, which goes
 * on meanwhile. Made once for this program: a line to Kira that drops does not stop one.
 */
export const makeArchiveScripts = (
	/** whether this machine's owner said yes to this text for this project, here */
	allows: (project: string, script: string) => Effect.Effect<boolean>,
	takes: Duration.Input = SCRIPT_TAKES,
) =>
	Effect.map(Effect.scope, (scope) => {
		const going = new Map<string, Fiber.Fiber<ScriptEnd>>()
		return {
			allows,
			/** Starts one. It is asked about with `came` until it is over. */
			start: (session: string, run: ScriptRun) =>
				Effect.map(
					Effect.forkIn(runOf(run, takes), scope),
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
