import { person } from "@kira/board/Values"
import type { Op } from "@kira/board/Body"
import type { Board } from "@kira/board/Board"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { Case, Locator, TestHost } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { DOC_REFUSED, DocBody, DocBodyMessage } from "../src/doc/Body.ts"
import { drawn } from "../src/doc/Items.ts"
import type { Held } from "../src/doc/Items.ts"
import { DIRTY as UNSENT } from "../src/doc/Sync.ts"
import { EditDocBody } from "../src/Kira.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// Undo in a doc goes down the same path to the board as typing: the editor's history puts blocks
// back, the page sees its blocks change, and what it then says is saved. SEEN on live: a line
// deleted by a stray Backspace and brought back with Cmd+Z showed on the page, "Not saved yet"
// never went, and a reload showed the line gone: the board refused to add again an item it had
// deleted, and the restored line was never written.

const SITE = "https://kira.test"

const heldOf = (board: Board): Held => {
	const read = board.docs.editBody("d", 0, [], person(BEA, 5), "held")
	return { seq: read.seq, items: read.items }
}

const retyped = (block: Block, words: string): Block => ({ ...block, content: [{ text: words }] })

const typing = (
	board: Board,
	held: Held,
	index: number,
	words: string,
	added: ReadonlyArray<Block> = [],
	/** what else the reader did to the blocks: one taken out, one made another kind */
	shaped: (blocks: ReadonlyArray<Block>) => ReadonlyArray<Block> = (blocks) => blocks,
) => {
	const doc = board.docs.get("d")
	const page = drawn(held.items)
	return Case.make(DocBody, {
		typed: {
			props: {
				id: "d",
				title: "Plan",
				text: doc?.text ?? "",
				body: doc?.body ?? "",
				archived: false,
				restorable: false,
				by: "Bea",
				project: null,
				projectHref: null,
				projectId: null,
				top: true,
				under: null,
				home: null,
				site: SITE,
			},
			model: {
				blocks: shaped([
					...page.blocks.map((block, at) => (at === index ? retyped(block, words) : block)),
					...added,
				]),
				mentionQuery: "",
				leave: "alone" as const,
				held,
				owners: page.owners,
				agreed: Object.fromEntries(held.items.map((item) => [item.id, item.content])),
				known: [doc?.body ?? ""],
				asked: 0,
				met: false,
				sync: UNSENT,
				said: { _tag: "Quiet" as const },
				tick: 1,
				wait: 1500,
				stopped: false,
				leaving: null,
				error: null,
				title: null,
				titleSent: null,
				spot: null,
				comment: null,
				clash: {},
				letGo: null,
				commentAsks: 0,
				stored: [],
				card: null,
				here: [],
				carets: [],
				archiving: { _tag: "AsRead" as const },
			},
		},
	}).typed
}

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "d", title: "Plan", text: "One.\n\nTwo.\n" }, person(BEA, 2), "k1")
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

describe("undo in a doc is saved as typing is", () => {
	it("a deleted line brought back by undo, and again after redo, is on the board", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const sent: Array<ReadonlyArray<Op>> = []
		await Effect.gen(function* () {
			// the page as read: nothing typed yet
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
			const both = page.root.model()?.blocks ?? []
			const pause = Effect.gen(function* () {
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
			})
			yield* pause
			// a stray Backspace takes the second line out, and that is saved
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: both.slice(0, 1) }))
			yield* pause
			assert.strictEqual(reread(board), "One.\n")
			// Cmd+Z: the editor's history puts the same block back, under the same id
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: both }))
			yield* pause
			// what was sent carries the line, and a fresh read has it
			assert.include(JSON.stringify(sent.at(-1)), "Two.")
			assert.strictEqual(reread(board), "One.\n\nTwo.\n")
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			// redo takes it out again, and undo brings it back again
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: both.slice(0, 1) }))
			yield* pause
			assert.strictEqual(reread(board), "One.\n")
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: both }))
			yield* pause
			assert.strictEqual(reread(board), "One.\n\nTwo.\n")
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording(board, sent)]),
			Effect.runPromise,
		)
	})

	it("a deleted line brought back by undo before the delete's save lands is on the board", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// the board takes three seconds to answer: the undo comes while the delete's save is on its way
		const slow = EditDocBody.toLayer(
			Effect.succeed(({ id, since, ops }) =>
				Effect.sleep("3 seconds").pipe(
					Effect.andThen(
						Effect.sync(() =>
							board.docs.editBody(id, since, ops, person(BEA, 80), `slow:${since}:${ops.length}`),
						),
					),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
			const both = page.root.model()?.blocks ?? []
			yield* TestHost.settle
			yield* TestClock.adjust("5 seconds")
			yield* TestHost.settle
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: both.slice(0, 1) }))
			yield* TestHost.settle
			// the delete's save goes, and before it is answered the line is brought back
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: both }))
			yield* TestHost.settle
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			assert.strictEqual(reread(board), "One.\n\nTwo.\n")
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), slow]),
			Effect.runPromise,
		)
	})

	it("a word deleted after a save, brought back by undo, is on the board", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const sent: Array<ReadonlyArray<Op>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One two."))
			const typed = page.root.model()?.blocks ?? []
			const pause = Effect.gen(function* () {
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
			})
			yield* pause
			assert.strictEqual(reread(board), "One two.\n\nTwo.\n")
			const word = (words: string) =>
				DocBodyMessage.ChangedBlocks({
					blocks: typed.map((block, at) => (at === 0 ? retyped(block, words) : block)),
				})
			page.root.send(word("One."))
			yield* pause
			assert.strictEqual(reread(board), "One.\n\nTwo.\n")
			page.root.send(word("One two."))
			yield* pause
			assert.include(JSON.stringify(sent.at(-1)), "One two.")
			assert.strictEqual(reread(board), "One two.\n\nTwo.\n")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording(board, sent)]),
			Effect.runPromise,
		)
	})

	it("a typed word taken back by undo is on the board", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const sent: Array<ReadonlyArray<Op>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One more."))
			const typed = page.root.model()?.blocks ?? []
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(reread(board), "One more.\n\nTwo.\n")
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: typed.map((block, at) => (at === 0 ? retyped(block, "One.") : block)),
				}),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.include(JSON.stringify(sent.at(-1)), "One.")
			assert.strictEqual(reread(board), "One.\n\nTwo.\n")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), recording(board, sent)]),
			Effect.runPromise,
		)
	})

	it("a save the board answers but will not take says so, and goes again on Retry, never quietly", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const asked = { saves: 0 }
		// the board answers, as a read, and takes none of the ops
		const refusing = EditDocBody.toLayer(
			Effect.succeed(({ id, since, ops }) =>
				Effect.sync(() => {
					asked.saves += ops.length === 0 ? 0 : 1
					const read = board.docs.editBody(id, since, [], person(BEA, 70), `read:${asked.saves}`)
					return { ...read, outcomes: ops.map(() => "Refused" as const) }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 1)
			yield* page.expect(Locator.text(DOC_REFUSED)).toExist()
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			// not sent again by itself, however long the page stays open
			yield* TestClock.adjust("1 hour")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 1)
			yield* page.click(HtmlLocator.role("button", { name: "Retry" }))
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 2)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), refusing]),
			Effect.runPromise,
		)
	})
})
