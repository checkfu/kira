import { person } from "@kira/board/Values"
import type { Op } from "@kira/board/Body"
import type { Board } from "@kira/board/Board"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { Case, TestHost } from "effect/ui/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { DocBody, DocBodyMessage } from "../src/doc/Body.ts"
import { drawn } from "../src/doc/Items.ts"
import type { Held } from "../src/doc/Items.ts"
import { DIRTY as UNSENT } from "../src/doc/Sync.ts"
import { EditDocBody } from "../src/Kira.ts"
import { sameWords } from "../src/ui/uicontext/components/EditorMount.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// Undo after a save, in a doc of one line. SEEN on a stage: type "hello", wait for Saved, delete
// its words (or the whole line), wait for that save, Cmd+Z: an empty line came back, and a reload
// showed nothing. The board took the emptied line out of the doc on its own and told the page
// nothing of it, so the page drew a doc that was no longer the board's, and the editor took that
// redraw as a step to undo. Here the page's own blocks after each save are what the editor is
// handed: they must say what the editor says (so they are no step to undo), and the undo that
// follows is saved.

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
		board.docs.create({ id: "d", title: "Plan", text: "hello\n" }, person(BEA, 2), "k1")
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
