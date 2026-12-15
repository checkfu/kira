import {
	applyAll,
	empty,
	fromMarkdown as itemsFrom,
	settled,
	shown,
	toMarkdown as textOf,
} from "@kira/board/Body"
import type { Body } from "@kira/board/Body"
import { assert, describe, it } from "vitest"
import {
	drawn,
	merged,
	opsFor,
	ownersOf,
	redrawn,
	sentOf,
	tookOf,
	wanted,
} from "../src/doc/Items.ts"
import type { Held, Told } from "../src/doc/Items.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// The two directions between a doc's items on the board and the editor's blocks.

const ids = (prefix: string) => {
	let made = 0
	return () => `${prefix}${(made += 1)}`
}

/** A board body holding a text, and what a page holds of it. */
const boardOf = (text: string) => applyAll(empty, itemsFrom(empty, text, ids("i"))).body
const heldOf = (body: Body, seq = 1): Held => ({
	seq,
	items: shown(body).map((item): Told => ({ ...item, seq })),
})

/** The editor's blocks changed by `edit`, sent as ops, applied to the board: the text it then has. */
const saved = (body: Body, edit: (blocks: ReadonlyArray<Block>) => ReadonlyArray<Block>) => {
	const held = heldOf(body)
	const page = drawn(held.items)
	const want = wanted(edit(page.blocks), page.owners, held)
	const ops = opsFor(held, want, ids("op"))
	const after = applyAll(body, ops)
	assert.isTrue(
		after.outcomes.every((outcome) => outcome === "applied"),
		JSON.stringify(after.outcomes),
	)
	return { ops, body: after.body, text: textOf(after.body), want }
}

const paragraph = (id: string, words: string): Block => ({
	id,
	type: "paragraph",
	content: [{ text: words }],
})
const retyped = (block: Block, words: string): Block => ({ ...block, content: [{ text: words }] })

/** The blocks with the first of them folded. */
const fold = (blocks: ReadonlyArray<Block>) =>
	blocks.map((block, index) => (index === 0 ? { ...block, collapsed: true } : block))

/** A toggle the reader folded, and what another person does to it. */
describe("a folded toggle", () => {
	const board = boardOf("- more <!-- block: toggle -->\n\ninside <!-- block: indent=1 -->\n")
	it("is no edit of the doc, and stays folded when someone else changes its words", () => {
		const held = heldOf(board)
		const page = drawn(held.items)
		assert.deepStrictEqual(saved(board, fold).ops, [])
		const theirs = {
			...held,
			items: held.items.map((item, index) =>
				index === 0 ? { ...item, content: "- most <!-- block: toggle -->" } : item,
			),
		}
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const after = redrawn(fold(page.blocks), page.owners, agreed, theirs)
		assert.strictEqual(after.blocks[0]?.content[0]?.text, "most")
		assert.strictEqual(after.blocks[0]?.collapsed, true)
	})
})

const TEXTS = [
	"One.\n\nTwo.\n\nThree.\n",
	"# Plan\n\nWords here.\n\n- a\n- b\n  - b1\n- c\n\n1. one\n2. two\n\n> quoted\n\n```\ncode\n```\n",
	"- [ ] to do\n- [x] done\n\n---\n\nAfter the rule.\n",
]

describe("a doc's items and the editor's blocks", () => {
	it("an untouched doc sends nothing", () => {
		for (const text of TEXTS) {
			const { ops } = saved(boardOf(text), (blocks) => blocks)
			assert.deepStrictEqual(ops, [], text)
		}
	})

	it("each item draws as blocks that carry its id", () => {
		const held = heldOf(boardOf("One.\n\n- a\n- b\n"))
		const page = drawn(held.items)
		assert.deepStrictEqual(
			page.blocks.map((block) => page.owners[block.id]),
			held.items.map((item) => item.id),
		)
		assert.deepStrictEqual(
			page.blocks.map((block) => block.type),
			["paragraph", "bulleted", "bulleted"],
		)
	})

	it("typing in one block is one op on its item", () => {
		const body = boardOf("One.\n\nTwo.\n\nThree.\n")
		const { ops, text } = saved(body, (blocks) =>
			blocks.map((block, index) => (index === 1 ? retyped(block, "Two, changed.") : block)),
		)
		assert.deepStrictEqual(
			ops.map((op) => [op.item, op.slot, op.after]),
			[[shown(body)[1]?.id, "content", "Two, changed."]],
		)
		assert.strictEqual(text, "One.\n\nTwo, changed.\n\nThree.\n")
	})

	it("a new block is a new item between its neighbours, which get no op", () => {
		const body = boardOf("One.\n\nThree.\n")
		const { ops, text } = saved(body, (blocks) => [
			...blocks.slice(0, 1),
			paragraph("new", "Two."),
			...blocks.slice(1),
		])
		assert.deepStrictEqual([...new Set(ops.map((op) => op.item))], ["new"])
		assert.strictEqual(text, "One.\n\nTwo.\n\nThree.\n")
	})

	it("a new list item sits tight in its list, and a new first block has no blank line before it", () => {
		const list = saved(boardOf("- a\n- c\n"), (blocks) => [
			...blocks.slice(0, 1),
			{ id: "b", type: "bulleted", content: [{ text: "b" }] },
			...blocks.slice(1),
		])
		assert.strictEqual(list.text, "- a\n- b\n- c\n")
		const top = saved(boardOf("Two.\n"), (blocks) => [paragraph("first", "One."), ...blocks])
		assert.strictEqual(top.text, "One.\n\nTwo.\n")
	})

	it("a removed block marks its item deleted", () => {
		const body = boardOf("One.\n\nTwo.\n\nThree.\n")
		const { ops, text } = saved(body, (blocks) => blocks.filter((_, index) => index !== 1))
		assert.deepStrictEqual(
			ops.map((op) => [op.item, op.slot, op.after]),
			[[shown(body)[1]?.id, "deleted", "1"]],
		)
		assert.strictEqual(text, "One.\n\nThree.\n")
	})

	it("a moved block moves its item and no other", () => {
		const body = boardOf("One.\n\nTwo.\n\nThree.\n")
		const { ops, text } = saved(body, (blocks) => [...blocks.slice(2), ...blocks.slice(0, 2)])
		assert.strictEqual(text, "Three.\n\nOne.\n\nTwo.\n")
		assert.isTrue(
			ops.every((op) => op.slot === "place" || op.slot === "gap"),
			JSON.stringify(ops),
		)
	})

	it("a paragraph made a heading is a new item: a kind never changes", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const { ops, text } = saved(body, (blocks) =>
			blocks.map((block, index) => (index === 1 ? { ...block, type: "heading1" as const } : block)),
		)
		assert.strictEqual(text, "One.\n\n# Two.\n")
		assert.isTrue(ops.some((op) => op.action === "add" && op.kind === "heading"))
		assert.isTrue(ops.some((op) => op.item === shown(body)[1]?.id && op.slot === "deleted"))
	})

	it("whatever the editor holds, the board ends with the editor's text", () => {
		for (const from of TEXTS) {
			for (const to of TEXTS) {
				const { text } = saved(boardOf(from), () => fromMarkdown(to))
				assert.strictEqual(text, settled(toMarkdown(fromMarkdown(to))), `${from} -> ${to}`)
			}
		}
	})
})

/** What the board tells a page that asks after others edited: the whole body. */
const told = (body: Body, seq: number) => ({
	seq,
	whole: true,
	items: shown(body).map((item): Told => ({ ...item, seq })),
})

describe("the editor after others' edits", () => {
	it("an item the reader has not touched is drawn as the board has it now", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const theirs = applyAll(
			body,
			itemsFrom(body, "One.\n\nTwo, by Ben.\n\nThree, new.\n", ids("t")),
		).body
		const now = merged(held, told(theirs, 2))
		const after = redrawn(page.blocks, page.owners, agreed, now)
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nTwo, by Ben.\n\nThree, new.")
		// the first block is the very one the reader had: its caret stays
		assert.strictEqual(after.blocks[0], page.blocks[0])
	})

	it("an item the reader is typing in is left as they have it", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = page.blocks.map((block, index) =>
			index === 0 ? retyped(block, "One, mine.") : block,
		)
		const theirs = applyAll(body, itemsFrom(body, "One, theirs.\n\nTwo, theirs.\n", ids("t"))).body
		const after = redrawn(typing, page.owners, agreed, merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One, mine.\n\nTwo, theirs.")
	})

	it("an item someone deleted goes, and a block the reader just made stays", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = [...page.blocks, paragraph("mine", "Just typed.")]
		const theirs = applyAll(body, itemsFrom(body, "One.\n", ids("t"))).body
		const after = redrawn(typing, page.owners, agreed, merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nJust typed.")
	})

	it("words the reader typed in an item the board no longer shows stay, as a block of no item", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = page.blocks.map((block, index) =>
			index === 1 ? retyped(block, "Two, mine.") : block,
		)
		const theirs = applyAll(body, itemsFrom(body, "One.\n", ids("t"))).body
		const after = redrawn(typing, page.owners, agreed, merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nTwo, mine.")
		// it belongs to no item now: the next save sends it as new
		assert.deepStrictEqual(Object.keys(after.owners), [page.blocks[0]?.id])
	})

	it("an item the reader added that the board never took stays", () => {
		const body = boardOf("One.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = [...page.blocks, paragraph("mine", "Just typed.")]
		// sent, so the block has its item; the board answered that it took nothing
		const owners = ownersOf(wanted(typing, page.owners, held))
		const theirs = applyAll(body, itemsFrom(body, "One, theirs.\n", ids("t"))).body
		const after = redrawn(typing, owners, agreed, merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One, theirs.\n\nJust typed.")
	})

	it("a kept block never shares its id with a block an item draws", () => {
		const body = boardOf("One.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		// the reader made the paragraph a heading: sent as a new item, which the board did not take
		const first = page.blocks[0]
		const typing: ReadonlyArray<Block> = first === undefined ? [] : [{ ...first, type: "heading1" }]
		const owners = ownersOf(wanted(typing, page.owners, held))
		const after = redrawn(typing, owners, agreed, merged(held, told(body, 2)))
		assert.strictEqual(new Set(after.blocks.map((block) => block.id)).size, after.blocks.length)
		// and the paragraph it was is not drawn beside it
		assert.strictEqual(toMarkdown(after.blocks), "# One.")
	})

	it("an item the reader took out stays out while the board has the words they saw", () => {
		const body = boardOf("One.\n\nTwo.\n\nThree.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = page.blocks.filter((_, index) => index !== 1)
		// read again with the reader's change unsent: the board still has all three
		const after = redrawn(typing, page.owners, agreed, merged(held, told(body, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nThree.")
		// the next save still says it is gone
		const ops = opsFor(held, wanted(after.blocks, after.owners, held), ids("op"))
		assert.deepStrictEqual(
			ops.map((op) => [op.item, op.slot, op.after]),
			[[held.items[1]?.id, "deleted", "1"]],
		)
	})

	it("an item the reader took out is drawn again when someone changed its words since", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = page.blocks.filter((_, index) => index !== 1)
		const theirs = applyAll(body, itemsFrom(body, "One.\n\nTwo, theirs.\n", ids("t"))).body
		const after = redrawn(typing, page.owners, agreed, merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nTwo, theirs.")
	})

	it("an item someone else added is drawn: the page never agreed on it", () => {
		const body = boardOf("One.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const theirs = applyAll(body, itemsFrom(body, "One.\n\nTwo, theirs.\n", ids("t"))).body
		const after = redrawn(page.blocks, page.owners, agreed, merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nTwo, theirs.")
	})

	it("after a save the blocks belong to the items sent", () => {
		const body = boardOf("One.\n")
		const { want } = saved(body, (blocks) => [...blocks, paragraph("new", "Two.")])
		assert.deepStrictEqual(Object.values(ownersOf(want)), [shown(body)[0]?.id, "new"])
	})
})

describe("what a save carried, against what the board answered", () => {
	const body = boardOf("One.\n\nTwo.\n")
	const held = heldOf(body)
	const page = drawn(held.items)
	const want = wanted(
		[...page.blocks.map((block) => retyped(block, "Mine.")), paragraph("new", "Three.")],
		page.owners,
		held,
	)
	const ops = opsFor(held, want, ids("op"))
	const one = held.items[0]?.id ?? ""
	const two = held.items[1]?.id ?? ""

	it("carries each op's item in order, and the words of every item whose ops all went", () => {
		const sent = sentOf(ops, want, 200)
		assert.deepStrictEqual(sent.ops, [one, two, "new", "new"])
		assert.deepStrictEqual(sent.words, {
			[one]: "Mine.",
			[two]: "Mine.",
			new: "Three.",
		})
		// an item with an op past the call's size is not said whole by this call
		assert.deepStrictEqual(sentOf(ops, want, 3).words, {
			[one]: "Mine.",
			[two]: "Mine.",
		})
	})

	it("the board took an item only when it took every op for it", () => {
		const sent = sentOf(ops, want, 200)
		assert.deepStrictEqual(tookOf(sent, ["applied", "applied", "applied", "applied"]), sent.words)
		assert.deepStrictEqual(tookOf(sent, ["nothing", "applied", "applied", "nothing"]), sent.words)
		// words that met newer ones, or were refused, are not agreed
		assert.deepStrictEqual(tookOf(sent, ["Changed", "applied", "applied", "Refused"]), {
			[two]: "Mine.",
		})
		assert.deepStrictEqual(tookOf(sent, ["Changed", "Changed", "Changed", "Changed"]), {})
		// an answer shorter than what was sent took nothing of the rest
		assert.deepStrictEqual(tookOf(sent, ["applied"]), { [one]: "Mine." })
	})
})
