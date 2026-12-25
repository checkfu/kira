import { OUTPUT_MOST, oneLine } from "@kira/wire/MachineApi"
import type { Copied } from "@kira/wire/MachineApi"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import type { PlatformError } from "effect/PlatformError"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import type { Scope } from "effect/Scope"
import * as Stream from "effect/Stream"
import { withoutSecrets } from "./Secrets.ts"

// A project's setup script: shell commands run in a new session's worktree before its agent starts,
// to install what the branch needs, say. It comes from kira, where anyone in the workspace may write
// it, and this is one person's computer: the bridge starts it only once this machine's owner said yes
// to that very text here (Allowing.ts). The end of what it wrote goes to kira, with what looks like a
// secret taken out.

/** How long it may take. Then it is stopped, and counts as failed. */
const SCRIPT_TAKES = "10 minutes"

/** How much of what a failed script wrote its session says: the end. */
const SAID_MOST = 2000

/** What a session says of a setup script that failed, so its agent did not start: how, and the end of what it wrote. */
export const setupFailedWords = (project: string, code: number | null, output: string): string => {
	const how = code === null ? "was cut off or could not be run" : `failed (exit code ${code})`
	const end = output.trim().slice(-SAID_MOST)
	return `The setup script of ${oneLine(project)} ${how} on this machine, so the agent did not start.${
		end === "" ? "" : `\n\n${end}\n\n`
	}Fix the script in the project, then start a new session.`
}

/** Shell commands to run in a folder. */
interface ScriptRun {
	readonly script: string
	readonly cwd: string
	/** what it is told of its session, as a run script is */
	readonly env: Readonly<Record<string, string>>
}

/** One run of a session's setup script. */
interface SetupRun extends ScriptRun {
	/** which run of it this is, from 1 */
	readonly run: number
	readonly copied: Copied
}

/** How one ended: its exit code, null when it was cut off or never started, and the end it wrote. */
interface SetupEnd {
	readonly run: number
	readonly code: number | null
	readonly copied: Copied
	readonly output: string
}

/** What a stream says, as text, so a letter cut between two reads is still one letter. */
const hear = (stream: Stream.Stream<Uint8Array, PlatformError>, wrote: (text: string) => void) =>
	Stream.runForEach(Stream.decodeText(stream), (more) => Effect.sync(() => wrote(more)))

/** Runs it to its end; whatever it started and left running is stopped with it. */
const exitOf = ({ script, cwd, env }: ScriptRun, wrote: (text: string) => void) =>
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
			yield* Effect.ignore(child.kill({ killSignal: "SIGKILL" }))
			yield* Fiber.join(heard)
			return Number(code)
		}),
	).pipe(Effect.orElseSucceed((): number | null => null))

/** Runs a script for as long as it may take: its exit code, null when it was cut off or never started, and the end it wrote. */
export const runScript = (
	run: ScriptRun,
	takes: Duration.Input,
): Effect.Effect<Pick<SetupEnd, "code" | "output">, never, ChildProcessSpawner> =>
	Effect.gen(function* () {
		let text = ""
		const code = yield* exitOf(run, (more) => {
			text = (text + more).slice(-OUTPUT_MOST)
		}).pipe(Effect.timeoutOrElse({ duration: takes, orElse: () => Effect.succeed(null) }))
		return { code, output: withoutSecrets(text).slice(-OUTPUT_MOST) }
	})

const endOf = (run: SetupRun, takes: Duration.Input) =>
	Effect.map(runScript(run, takes), (end): SetupEnd => ({
		...end,
		run: run.run,
		copied: run.copied,
	}))

/**
 * The setup scripts that run now, by session. Each runs apart from the look at the board, which goes
 * on meanwhile and asks how it came out.
 */
export const makeSetupScripts = (
	takes: Duration.Input = SCRIPT_TAKES,
): Effect.Effect<SetupScripts, never, Scope | ChildProcessSpawner> =>
	Effect.gen(function* () {
		const scope = yield* Effect.scope
		const context = yield* Effect.context<ChildProcessSpawner>()
		const going = new Map<string, Fiber.Fiber<SetupEnd>>()
		const stop = (session: string) =>
			Effect.gen(function* () {
				const fiber = going.get(session)
				if (fiber !== undefined) {
					yield* Fiber.interrupt(fiber)
					going.delete(session)
				}
			})
		return {
			has: (id: string) => going.has(id),
			stop,
			stopBut: (live) =>
				Effect.forEach(
					[...going.keys()].filter((id) => !live.has(id)),
					stop,
					{ discard: true },
				),
			start: (session, run) =>
				Effect.map(
					Effect.forkIn(Effect.provideContext(endOf(run, takes), context), scope),
					(fiber) => void going.set(session, fiber),
				),
			came: (session) =>
				Effect.sync(() => {
					const fiber = going.get(session)
					if (fiber === undefined) {
						return undefined
					}
					const exit = fiber.pollUnsafe()
					if (exit === undefined) {
						return "going" as const
					}
					if (exit._tag === "Failure") {
						going.delete(session)
						return undefined
					}
					return exit.value
				}),
			heard: (session) => Effect.sync(() => void going.delete(session)),
		}
	})

export interface SetupScripts {
	readonly has: (id: string) => boolean
	readonly stop: (session: string) => Effect.Effect<void>
	readonly stopBut: (live: ReadonlySet<string>) => Effect.Effect<void>
	/** Starts one. It is asked about with `came` until it is over and `heard`. */
	readonly start: (session: string, run: SetupRun) => Effect.Effect<void>
	/** How one ended, until that was `heard`; "going" while it runs; nothing for a session with none. */
	readonly came: (session: string) => Effect.Effect<SetupEnd | "going" | undefined>
	/** kira has how it ended: it is not said again. Let go of before, the script would be run a second time. */
	readonly heard: (session: string) => Effect.Effect<void>
}
