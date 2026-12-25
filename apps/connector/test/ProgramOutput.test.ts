import { printed, gitErrors } from "../src/ProgramOutput.ts"
import { describe, expect, it } from "@effect/vitest"
import { TestClock } from "effect/testing"
import { Effect, Fiber, Sink, Stream } from "effect"
import * as Spawner from "effect/process/ChildProcessSpawner"
import { SAID_TOO_MUCH } from "../src/Differing.ts"
import { runHere } from "../src/Landing.ts"
import { makeGit } from "../src/Machine.ts"

const limit = 4 * 1024 * 1024
const encode = (text: string) => new TextEncoder().encode(text)
const processFor = (stdout: Stream.Stream<Uint8Array>, stderr: Stream.Stream<Uint8Array>) =>
	Spawner.make(() =>
		Effect.succeed(
			Spawner.makeHandle({
				pid: Spawner.ProcessId(1),
				exitCode: Effect.succeed(Spawner.ExitCode(7)),
				exitStatus: Effect.never,
				isRunning: Effect.succeed(false),
				kill: () => Effect.void,
				stdin: Sink.drain,
				stdout,
				stderr,
				all: Stream.empty,
				getInputFd: () => Sink.drain,
				getOutputFd: () => Stream.empty,
				unref: Effect.never,
			}),
		),
	)

describe("program output", () => {
	it.effect("drains both pipes and preserves the separate Git and landing overflow rules", () =>
		Effect.gen(function* () {
			let drained = 0
			const noisy = Stream.fromIterable(
				Array.from({ length: 80 }, () => encode("x".repeat(65_536))),
			).pipe(
				Stream.tap(() =>
					Effect.sync(() => {
						drained += 1
					}),
				),
			)
			const both = processFor(noisy, noisy)
			expect(yield* makeGit(both)(".", [])).toEqual({ code: SAID_TOO_MUCH, out: "" })
			expect(
				yield* runHere("gh", ".", []).pipe(
					Effect.provideService(Spawner.ChildProcessSpawner, both),
				),
			).toEqual({ code: -1, out: "", err: "" })
			expect(drained).toBe(320)
			const small = processFor(
				Stream.make(encode("hi")),
				Stream.concat(noisy, Stream.make(encode("end"))),
			)
			expect(yield* makeGit(small)(".", [])).toEqual({
				code: 7,
				out: "hi",
				err: "x".repeat(1997) + "end",
			})
			expect(
				yield* runHere("git", ".", []).pipe(
					Effect.provideService(Spawner.ChildProcessSpawner, small),
				),
			).toEqual({ code: -1, out: "", err: "" })
		}),
	)
})
it.effect("counts UTF-16 code units after decoding across byte boundaries", () =>
	Effect.gen(function* () {
		const big = encode("🎉".repeat(limit / 2))
		const exact = Stream.make(big.subarray(0, 3), big.subarray(3))
		expect((yield* printed(exact))?.length).toBe(limit)
		expect(yield* printed(Stream.concat(exact, Stream.make(encode("!"))))).toBeNull()
		expect(yield* printed(Stream.make(encode("x".repeat(limit + 1))))).toBeNull()
		expect(yield* gitErrors(Stream.make(big, encode("!")))).toBe(
			("🎉".repeat(1000) + "!").slice(-2000),
		)
	}),
)

it.effect("interrupts both drains at the Git deadline", () =>
	Effect.gen(function* () {
		let closed = 0
		const pending = Stream.never.pipe(
			Stream.ensuring(
				Effect.sync(() => {
					closed += 1
				}),
			),
		)
		const child = processFor(pending, pending)
		const git = yield* Effect.forkScoped(makeGit(child)(".", []))
		yield* TestClock.adjust("31 seconds")
		expect(yield* Fiber.join(git)).toEqual({ code: -1, out: "" })
		expect(closed).toBe(2)
	}),
)

it.effect("gives git longer to write a checkout", () =>
	Effect.gen(function* () {
		let closed = 0
		const pending = Stream.never.pipe(
			Stream.ensuring(
				Effect.sync(() => {
					closed += 1
				}),
			),
		)
		const child = processFor(pending, pending)
		const git = yield* Effect.forkScoped(makeGit(child)(".", ["worktree", "add", "x"]))
		yield* TestClock.adjust("4 minutes")
		expect(closed).toBe(0)
		yield* TestClock.adjust("61 seconds")
		expect(yield* Fiber.join(git)).toEqual({ code: -1, out: "" })
	}),
)
