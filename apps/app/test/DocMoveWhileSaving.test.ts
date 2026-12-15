import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { EditDocBody } from "../src/Kira.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { heldOf, typing } from "./docCase.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// A block moved while a save is on its way. SEEN on a shared stage: two blocks dragged down just
// after typing went back to where they were the moment the save was answered, with nothing said.

/** The words of a page's blocks, in order. */
const words = (blocks: ReadonlyArray<Block> | undefined) =>
	(blocks ?? []).map((block) => block.content.map((run) => run.text).join("")).join(" ")

/** Doc "d" with "Two" typed over, its save on its way for three seconds, then each of `moves` made. */
const movedWhileSaving = async (
	moves: ReadonlyArray<(blocks: ReadonlyArray<Block>) => ReadonlyArray<Block>>,
) => {
	const { board, layer } = world((board) => {
		const text = "One\n\nTwo\n\nThree\n"
		board.docs.create({ id: "d", title: "Plan", text }, person(BEA, 2), "k1")
	})
	let saves = 0
	const slow = EditDocBody.toLayer(
		Effect.succeed(({ id, since, ops }) =>
			Effect.sleep("3 seconds").pipe(
				Effect.andThen(
					Effect.sync(() => {
						saves += 1
						return board.docs.editBody(id, since, ops, person(BEA, 80 + saves), `slow:${saves}`)
					}),
				),
			),
		),
	)
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), 1, "Two, typed"))
		for (const move of moves) {
			// the save goes once typing stops, and is not answered yet
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			const blocks = move(page.root.model()?.blocks ?? [])
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks }))
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(words(page.root.model()?.blocks), words(blocks))
		}
		yield* TestClock.adjust("1 minute")
		yield* TestHost.settle
		return {
			shown: words(page.root.model()?.blocks),
			kept: board.docs.get("d")?.text.trim().replaceAll("\n\n", " "),
		}
	}).pipe(
		Effect.scoped,
		Effect.provide([withOutside(layer), TestClock.layer(), slow]),
		Effect.runPromise,
	)
}

describe("a block moved while a save is on its way", () => {
	it("stays where it was put when the save is answered, and is saved there", async () => {
		const after = await movedWhileSaving([([one, ...rest]) => [...rest, one!]])
		assert.deepStrictEqual(after, { shown: "Two, typed Three One", kept: "Two, typed Three One" })
	})

	it("and moved back while that move is on its way, is back for good", async () => {
		const after = await movedWhileSaving([
			([one, ...rest]) => [...rest, one!],
			(blocks) => [blocks.at(-1)!, ...blocks.slice(0, -1)],
		])
		assert.deepStrictEqual(after, { shown: "One Two, typed Three", kept: "One Two, typed Three" })
	})
})
