import type { Size } from "@kira/wire/Machine"
import type * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import type { Scope } from "effect/Scope"
import * as Stream from "effect/Stream"

// A shell on a terminal of its own, by the one the runtime has. Nothing here says who may have one
// (Shells.ts), and nothing it shows or is typed is written anywhere.

export class PtyError extends Data.TaggedError("PtyError")<{ readonly message: string }> {}

export interface Pty {
	/** What it prints, as it does. Ends when the shell has. */
	readonly output: Stream.Stream<Uint8Array>
	readonly write: (bytes: Uint8Array) => Effect.Effect<void>
	readonly resize: (size: Size) => Effect.Effect<void>
}

/** Opens the person's own shell in a folder. When the scope closes it is ended, with what runs in it. */
export type OpenPty = (how: {
	readonly cwd: string
	/** set besides this program's own environment */
	readonly env: Readonly<Record<string, string>>
	readonly size: Size
}) => Effect.Effect<Pty, PtyError, Scope>

interface BunTerminal {
	readonly closed: boolean
	write(bytes: Uint8Array): number
	resize(cols: number, rows: number): void
	close(): void
}

/** The runtime's own global: only what is used of it. */
declare const Bun: {
	readonly spawn: (
		command: ReadonlyArray<string>,
		how: {
			readonly cwd: string
			readonly env: Readonly<Record<string, string | undefined>>
			readonly terminal: {
				readonly cols: number
				readonly rows: number
				readonly data: (terminal: BunTerminal, bytes: Uint8Array) => void
				readonly exit: () => void
			}
		},
	) => {
		readonly terminal: BunTerminal | undefined
		readonly exited: Promise<number>
		kill(signal: "SIGHUP" | "SIGKILL"): void
	}
}

/** The shell its person signs in to. */
const shellOf = (said: string | undefined) => (said?.startsWith("/") === true ? said : "/bin/sh")

/** What this program was started with. */
const ownVariables = () => process.env

/** How long a shell that was hung up on is given before it is killed. */
const HANG_UP_WAIT = "2 seconds"

export const openPty: OpenPty = ({ cwd, env, size }) =>
	Effect.gen(function* () {
		const printed = yield* Queue.unbounded<Uint8Array, Cause.Done>()
		const shell = yield* Effect.acquireRelease(
			Effect.try({
				try: () =>
					Bun.spawn([shellOf(ownVariables()["SHELL"]), "-l"], {
						cwd,
						env: {
							...ownVariables(),
							// what this program signs in with is not the shell's
							KIRA_KEY: undefined,
							...env,
							TERM: "xterm-256color",
							COLORTERM: "truecolor",
						},
						terminal: {
							...size,
							// its own copy: the runtime may use the memory again
							data: (_terminal, bytes) => void Queue.offerUnsafe(printed, bytes.slice()),
							exit: () => void Queue.endUnsafe(printed),
						},
					}),
				catch: () => new PtyError({ message: "A shell could not be started in that folder." }),
			}),
			(started) =>
				Effect.gen(function* () {
					// what a terminal's window does as it closes: the shell and what runs in it hear of it
					yield* Effect.sync(() => {
						started.kill("SIGHUP")
						started.terminal?.close()
					})
					yield* Effect.promise(() => started.exited).pipe(
						Effect.interruptible,
						Effect.timeoutOrElse({
							duration: HANG_UP_WAIT,
							orElse: () => Effect.sync(() => started.kill("SIGKILL")),
						}),
					)
				}),
		)
		// one that left something running keeps its terminal open: it is over all the same
		yield* Effect.promise(() => shell.exited).pipe(
			Effect.andThen(Effect.sleep("100 millis")),
			Effect.andThen(Queue.end(printed)),
			Effect.forkScoped,
		)
		const { terminal } = shell
		/** One that has closed takes nothing more. */
		const open = (work: (terminal: BunTerminal) => void) =>
			Effect.sync(() => {
				if (terminal !== undefined && !terminal.closed) {
					work(terminal)
				}
			})
		return {
			output: Stream.fromQueue(printed),
			write: (bytes) => open((to) => void to.write(bytes)),
			resize: ({ cols, rows }) => open((to) => to.resize(cols, rows)),
		}
	})
