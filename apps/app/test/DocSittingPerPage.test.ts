import { person } from "@kira/board/Values"
import type { Op } from "@kira/board/Body"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { EditDocBody } from "../src/Kira.ts"
import { withOutside } from "./outside.ts"
import { heldOf, retyped, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// KIR-1088: words typed on an earlier visit were in the same line of history as this page's, and
// the undo key took back both. The page's saves say the edit count it first read the doc at, and
// its typing begins a line of its own.

describe("a doc page's typing", () => {
	it("begins a line of its own, so the undo key leaves an earlier visit's words", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(BEA, 2), "k")
		})
		const before = heldOf(board)
		const item = before.items[0]
		const op: Op = {
			id: "earlier",
			item: item?.id ?? "",
			action: "set",
			slot: "content",
			before: item?.content ?? "",
			after: "One. first",
		}
		board.docs.editBody("d", before.seq, [op], person(BEA, 10), "earlier")
		const opened: Array<number | undefined> = []
		const recording = EditDocBody.toLayer(
			Effect.succeed(({ id, since, opened: from, ops }) =>
				Effect.sync(() => {
					if (ops.length > 0) {
						opened.push(from)
					}
					return board.docs.editBody(id, since, ops, person(BEA, 60), `save:${since}`, from)
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, "", { unread: true }))
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			const read = page.root.model()?.held?.seq
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: blocks.map((block, at) =>
						at === 0 ? retyped(block, "One. first second") : block,
					),
				}),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(opened, [read])
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One. first second\n")
		board.undoLast(person(BEA, 100), 50, "undo", { type: "doc", id: "d" })
		assert.strictEqual(board.docs.get("d")?.text, "One. first\n")
	})
})
