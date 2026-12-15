import * as Data from "effect/Data"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as Stream from "effect/Stream"

// How this program runs another and reads what it prints: git, and the code host's own program.
// Each runs as the person, with what their own terminal has set, and is never asked anything:
// nothing is typed into it. One that is no longer waited for is stopped.

/** What came of it, with what it printed. */
export type Ended = Data.TaggedEnum<{
	Exited: { readonly code: number; readonly out: string; readonly err: string }
	/** it printed more than is read: only the beginning of it is here */
	TooMuch: { readonly out: string; readonly err: string }
	/** there is no such program, or no such folder, on this machine */
	NotThere: {}
	/** it took too long, was stopped, or could not be run */
	Stopped: { readonly out: string; readonly err: string }
}>
export const Ended = Data.taggedEnum<Ended>()

/** The most that is read of what one prints. */
const READ_MOST = 4 * 1024 * 1024

class TooMuch extends Data.TaggedError("TooMuch")<{}> {}

/** Keeps what is printed as it comes, up to the most that is read. */
const keeping = () => {
	const kept: Array<Uint8Array> = []
	let size = 0
	const take = (chunk: Uint8Array) => {
		kept.push(chunk.subarray(0, READ_MOST - size))
		size += chunk.length
		return size > READ_MOST ? Effect.fail(new TooMuch()) : Effect.void
	}
	return { take, text: () => Buffer.concat(kept).toString("utf8") }
}

/** Runs programs on this machine, through whatever starts them here. */
export const makeRunning = Effect.map(
	ChildProcessSpawner.ChildProcessSpawner,
	(spawner) =>
		(
			program: string,
			args: ReadonlyArray<string>,
			{
				takes,
				...options
			}: {
				readonly cwd?: string
				/** set for it, beside what this program has */
				readonly env: Readonly<Record<string, string>>
				/** how long it is given before it is stopped */
				readonly takes: Duration.Input
			},
		): Effect.Effect<Ended> => {
			const out = keeping()
			const err = keeping()
			const printed = () => ({ out: out.text(), err: err.text() })
			return Effect.gen(function* () {
				const child = yield* spawner.spawn(
					ChildProcess.make(program, args, {
						...options,
						extendEnv: true,
						stdin: "ignore",
						// what it leaves running on purpose, as git does to keep a sign-in a while, stays
						detached: false,
					}),
				)
				yield* Effect.all(
					[Stream.runForEach(child.stdout, out.take), Stream.runForEach(child.stderr, err.take)],
					{ concurrency: "unbounded" },
				)
				const status = yield* child.exitStatus
				return status._tag === "Exited"
					? Ended.Exited({ code: status.code, ...printed() })
					: Ended.Stopped(printed())
			}).pipe(
				Effect.scoped,
				Effect.timeout(takes),
				Effect.catchTags({
					TooMuch: () => Effect.succeed(Ended.TooMuch(printed())),
					TimeoutError: () => Effect.succeed(Ended.Stopped(printed())),
					PlatformError: (error) =>
						Effect.succeed(
							error.reason._tag === "NotFound" ? Ended.NotThere() : Ended.Stopped(printed()),
						),
				}),
			)
		},
)
