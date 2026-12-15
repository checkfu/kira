import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { savedWords } from "../src/doc/Sync.ts"
import { EditDocBody } from "../src/Kira.ts"
import { heldOf, retyped, typing } from "./docCase.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// A tab closed while a save is still on its way: the page hides, and what was typed since that save
// has no later moment to go in.

describe("words typed while a save is on its way", () => {
	it("go as the page hides, and a page that stays after all is saved, with nothing to choose", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "One\n\nTwo\n" }, person(BEA, 2), "k1")
		})
		let calls = 0
		// each save takes three seconds to reach the board, in the order they were sent
		const slow = EditDocBody.toLayer(
			Effect.succeed(({ id, since, ops }) =>
				Effect.sleep("3 seconds").pipe(
					Effect.andThen(
						Effect.sync(() => {
							calls += 1
							return board.docs.editBody(id, since, ops, person(BEA, 80 + calls), `slow:${calls}`)
						}),
					),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), 1, "Two, typed"))
			const type = (words: string) =>
				page.root.send(
					DocBodyMessage.ChangedBlocks({
						blocks: (page.root.model()?.blocks ?? []).map((block, at) =>
							at === 1 ? retyped(block, words) : block,
						),
					}),
				)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			type("Two, typed and more")
			yield* TestHost.settle
			yield* TestHost.setVisible(false)
			yield* TestHost.settle
			// the save before it is answered a moment ago, and the next would take three seconds more:
			// only the page hiding can have sent it
			yield* TestClock.adjust("3200 millis")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One\n\nTwo, typed and more\n")
			assert.strictEqual(calls, 2)
			// the tab shown again: typing goes on, and is saved as ever
			yield* TestHost.setVisible(true)
			type("Two, typed and more yet")
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One\n\nTwo, typed and more yet\n")
			const now = page.root.model()
			assert.deepStrictEqual(now?.clash, {})
			assert.isTrue(now !== undefined && savedWords(now.sync) === savedWords({ _tag: "Clean" }))
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), slow]),
			Effect.runPromise,
		)
	})
})
