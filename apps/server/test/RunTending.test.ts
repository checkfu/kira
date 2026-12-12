import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { makeRunTending, STARTS_A_TEND } from "../src/RunTending.ts"

const ADA = "ada@example.com"
const ada = person(ADA, 1)

/** A board with `count` hosted sessions waiting, a host that answers as told, and starts held until run. */
const setUp = (
	count: number,
	answer: (attempt: string) => string | number = (attempt) => `run_${attempt}`,
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada)
	for (let n = 0; n < count; n++) {
		board.code.host(
			{ id: `s${n}`, title: "Go", prompt: "Build it", model: "m" },
			person(ADA, 2 + n),
			`k${n}`,
		)
	}
	const asked: Array<string> = []
	const held: Array<Effect.Effect<void>> = []
	const checkfu = {
		models: () => Effect.succeed(["first"]),
		environments: () => Effect.succeed([]),
		vaults: () => Effect.succeed([]),
		start: (options: { readonly attempt: string }) => {
			asked.push(options.attempt)
			const said = answer(options.attempt)
			return typeof said === "string"
				? Effect.succeed(said)
				: Effect.fail(new CheckfuError({ status: said, message: "no" }))
		},
	}
	let told = 0
	const tend = makeRunTending(
		board,
		checkfu,
		(start) => void held.push(start),
		Effect.sync(() => void told++),
	)
	/** Runs the starts held so far. */
	const land = Effect.suspend(() =>
		Effect.forEach(held.splice(0), (start) => start, { discard: true }),
	)
	return { board, asked, held, tend, land, told: () => told }
}

describe("tending runs", () => {
	it.effect("does nothing where no host is set up: the board is not read and nothing is held", () =>
		Effect.gen(function* () {
			const { board } = setUp(2)
			const held: Array<Effect.Effect<void>> = []
			let read = 0
			const watched = {
				...board,
				code: {
					...board.code,
					unstarted: (take: number) => {
						read++
						return board.code.unstarted(take)
					},
				},
			}
			yield* makeRunTending(watched, undefined, (start) => void held.push(start))
			assert.deepStrictEqual([read, held.length, board.code.unstarted(10).length], [0, 0, 2])
		}),
	)

	it.effect(
		"asks the host for a waiting session's run, behind the change, and tells the pages after",
		() =>
			Effect.gen(function* () {
				const { board, asked, held, tend, land, told } = setUp(1)
				yield* tend
				// nothing is asked of the host until the start runs, behind the answer
				assert.deepStrictEqual([asked, held.length], [[], 1])
				yield* land
				assert.deepStrictEqual(board.code.get("s0")?.life, {
					_tag: "Hosted",
					run: "run_s0",
					ended: false,
				})
				assert.deepStrictEqual([asked, told()], [["s0"], 1])
				// it has its run: nothing more to tend
				yield* tend
				assert.strictEqual(held.length, 0)
			}),
	)

	it.effect("asks once for a session while its start is in flight", () =>
		Effect.gen(function* () {
			const { asked, held, tend, land } = setUp(1)
			yield* tend
			yield* tend
			yield* tend
			assert.strictEqual(held.length, 1)
			yield* land
			assert.deepStrictEqual(asked, ["s0"])
		}),
	)

	it.effect(
		"asks for a few at a time, the oldest first; the rest start as those are recorded, with no other change",
		() =>
			Effect.gen(function* () {
				const { board, asked, held, tend, land } = setUp(STARTS_A_TEND + 2)
				yield* tend
				yield* tend
				assert.strictEqual(held.length, STARTS_A_TEND)
				yield* land
				assert.deepStrictEqual(
					asked,
					Array.from({ length: STARTS_A_TEND }, (_, n) => `s${n}`),
				)
				// each start recorded made room: the two that waited are held now, untended by anyone
				assert.strictEqual(held.length, 2)
				yield* land
				assert.strictEqual(asked.length, STARTS_A_TEND + 2)
				assert.deepStrictEqual([board.code.unstarted(10).length, held.length], [0, 0])
			}),
	)

	it.effect("leaves a failed start alone until its owner tries again", () =>
		Effect.gen(function* () {
			const { board, asked, held, tend, land } = setUp(1, () => 503)
			yield* tend
			yield* land
			assert.deepStrictEqual(board.code.get("s0")?.life, { _tag: "NotStarted", why: "unreachable" })
			// a host that is down is not asked again on every change
			yield* tend
			yield* tend
			assert.deepStrictEqual([held.length, asked.length], [0, 1])
			board.code.retry("s0", person(ADA, 9), "r1")
			yield* tend
			yield* land
			assert.strictEqual(asked.length, 2)
		}),
	)
})
