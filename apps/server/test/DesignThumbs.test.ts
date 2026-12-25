import { QUIET_AFTER_MS } from "@kira/board/AtWork"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { thumbAt } from "@kira/board/DesignThumbs"
import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { TestClock } from "effect/testing"
import {
	makeDesignThumbRoute,
	makeDesignThumbsClock,
	THUMB_AGAIN_AFTER,
	THUMB_APART,
} from "../src/DesignThumbs.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

const ADA = "ada@example.com"
const WEBP = { bytes: new Uint8Array([1, 2, 3]), kind: "image/webp" }

const setUp = (canDraw: { readonly open: ReadonlyArray<string>; readonly alone: boolean }) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const id of ["d1", "d2"]) {
		board.docs.create({ id, title: id, kind: "design" }, person(ADA, 1), id)
		const page = board.designs.html(id)[0]?.id ?? ""
		board.designs.paste(id, { page }, '<div style="width: 9px"></div>', person(ADA, 1), `p${id}`)
	}
	const asked: Array<string> = []
	const state = { able: true }
	const clock = makeDesignThumbsClock(
		board,
		{
			thumb: (design) => {
				asked.push(design)
				return state.able ? Effect.succeed(WEBP) : Effect.fail(refusal("Unavailable"))
			},
		},
		{ open: (design) => canDraw.open.includes(design), alone: canDraw.alone },
		(work) => work,
		Effect.void,
	)
	return { board, asked, state, clock }
}

describe("the clock of designs' small pictures", () => {
	it.effect(
		"asks a page that has the design open, and waits for one when there is no browser",
		() =>
			Effect.gen(function* () {
				const { board, asked, clock } = setUp({ open: ["d1"], alone: false })
				assert.strictEqual(yield* clock.nextDue(0), 1 + QUIET_AFTER_MS)
				yield* TestClock.adjust("1 minute")
				yield* clock.tend(60_000)
				assert.deepStrictEqual(asked, ["d1"])
				assert.isNull(yield* clock.nextDue(60_000))
				const read = (as: string, design: string) =>
					Effect.map(
						answeredBy(
							builtOf(makeDesignThumbRoute(board)),
							new Request(`http://kira${thumbAt(design, 1)}`, { headers: { [ACTOR_HEADER]: as } }),
						),
						Option.getOrThrow,
					)
				const shown = yield* read(ADA, "d1")
				assert.strictEqual(shown.status, 200)
				assert.strictEqual(shown.headers["content-type"], "image/webp")
				assert.strictEqual((yield* read(ADA, "d2")).status, 404)
				assert.strictEqual((yield* read("stranger@example.com", "d1")).status, 403)
			}),
	)

	it.effect("has the server's browser draw the others, a while apart", () =>
		Effect.gen(function* () {
			const { asked, clock } = setUp({ open: [], alone: true })
			yield* TestClock.adjust("1 minute")
			yield* clock.tend(60_000)
			assert.lengthOf(asked, 1)
			assert.strictEqual(yield* clock.nextDue(60_000), 60_000 + THUMB_APART)
			yield* clock.tend(60_000)
			assert.lengthOf(asked, 1)
			yield* TestClock.adjust(THUMB_APART)
			yield* clock.tend(0)
			assert.sameMembers(asked, ["d1", "d2"])
		}),
	)

	it.effect("leaves one that couldn't be drawn alone for a while", () =>
		Effect.gen(function* () {
			const { asked, state, clock } = setUp({ open: ["d1"], alone: false })
			state.able = false
			yield* TestClock.adjust("1 minute")
			yield* clock.tend(60_000)
			assert.strictEqual(yield* clock.nextDue(60_000), 60_000 + THUMB_AGAIN_AFTER)
			yield* clock.tend(60_000)
			assert.lengthOf(asked, 1)
		}),
	)
})
