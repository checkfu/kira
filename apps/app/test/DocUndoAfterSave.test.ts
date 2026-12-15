import { person } from "@kira/board/Values"
import type { Op } from "@kira/board/Body"
import type { Board } from "@kira/board/Board"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { EditDocBody } from "../src/Kira.ts"
import { sameWords } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { withOutside } from "./outside.ts"
import { heldOf, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// Undo after a save, in a doc of one line. SEEN on a stage: type "hello", wait for Saved, delete
// its words (or the whole line), wait for that save, Cmd+Z: an empty line came back, and a reload
// showed nothing. The board took the emptied line out of the doc on its own and told the page
// nothing of it, so the page drew a doc that was no longer the board's, and the editor took that
// redraw as a step to undo. Here the page's own blocks after each save are what the editor is
// handed: they must say what the editor says (so they are no step to undo), and the undo that
// follows is saved.

const seeded = (text = "hello\n") =>
	world((board) => {
		board.docs.create({ id: "d", title: "Plan", text }, person(BEA, 2), "k1")
	})

/** The board as a fresh read of the doc has it: what a reload shows. */
const reread = (board: Board) => board.docs.get("d")?.text

/** Every save the page sent, each op of it, as the board was asked. */
const recording = (board: Board, sent: Array<ReadonlyArray<Op>>) =>
	EditDocBody.toLayer(
		Effect.succeed(({ id, since, ops }) =>
			Effect.sync(() => {
				if (ops.length > 0) {
					sent.push(ops)
				}
				return board.docs.editBody(
					id,
					since,
					ops,
					person(BEA, 60 + sent.length),
					`save:${sent.length}`,
				)
			}),
		),
	)

describe("undo after a save, in a doc of one line", () => {
	it("words deleted and saved come back on undo, and are saved", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const sent: Array<ReadonlyArray<Op>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "hello"))
			const pause = Effect.gen(function* () {
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
			})
			yield* pause
			const typed = page.root.model()?.blocks ?? []
			// the words chosen and deleted: the line stays, empty
			const emptied = typed.map((block) => ({ ...block, content: [] }))
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: emptied }))
			yield* pause
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			// what the save's answer hands the editor says what the editor says: no step to undo
			const echo = page.root.model()?.blocks ?? []
			assert.isTrue(sameWords(emptied, echo), JSON.stringify(echo))
			// Cmd+Z: the line says "hello" again, and that is saved
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: typed }))
			yield* pause
			assert.include(JSON.stringify(sent.at(-1)), "hello")
			assert.strictEqual(reread(board), "hello\n")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording(board, sent)]),
			Effect.runPromise,
		)
	})

	it("a line inside a toggle and a column, deleted and saved, comes back there", async () => {
		const text =
			"- More <!-- block: toggle column=0 -->\n\n  hello <!-- block: indent=1 column=0 color=red -->\n\nBeside. <!-- block: column=1 -->\n"
		const { board, layer } = seeded(text)
		const held = heldOf(board)
		const sent: Array<ReadonlyArray<Op>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 1, "hello"))
			const pause = Effect.gen(function* () {
				yield* TestHost.settle
				yield* TestClock.adjust("10 seconds")
				yield* TestHost.settle
			})
			yield* pause
			const typed = page.root.model()?.blocks ?? []
			const left = typed.filter((_, index) => index !== 1)
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: left }))
			yield* pause
			assert.notInclude(reread(board) ?? "", "hello")
			assert.isTrue(sameWords(left, page.root.model()?.blocks ?? []))
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: typed }))
			yield* pause
			assert.strictEqual(reread(board), text)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording(board, sent)]),
			Effect.runPromise,
		)
	})

	it("a whole line deleted and saved comes back on undo, and is saved", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const sent: Array<ReadonlyArray<Op>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "hello"))
			const pause = Effect.gen(function* () {
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
			})
			yield* pause
			const typed = page.root.model()?.blocks ?? []
			// the line taken out: the editor always keeps one line to type on, a new one
			const left: ReadonlyArray<Block> = [{ id: "line_new", type: "paragraph", content: [] }]
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: left }))
			yield* pause
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			const echo = page.root.model()?.blocks ?? []
			assert.isTrue(sameWords(left, echo), JSON.stringify(echo))
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: typed }))
			yield* pause
			assert.include(JSON.stringify(sent.at(-1)), "hello")
			assert.strictEqual(reread(board), "hello\n")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording(board, sent)]),
			Effect.runPromise,
		)
	})
})
