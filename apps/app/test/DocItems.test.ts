import {
	applyAll,
	empty,
	fromMarkdown as itemsFrom,
	settled,
	shown,
	toMarkdown as textOf,
} from "@kira/board/Body"
import type { Body } from "@kira/board/Body"
import { digestOf } from "@kira/board/TextDigest"
import { assert, describe, it } from "vitest"
import {
	drawn,
	merged,
	opsFor,
	orderAgreed,
	ownersOf,
	readWords,
	redrawn,
	sentOf,
	tookOf,
	wanted,
	withStableIds,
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

/** The order the page holds its items in. */
const order = (held: Held) => held.items.map((item) => item.id)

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
		const after = redrawn(fold(page.blocks), page.owners, agreed, order(held), theirs)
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

	it("a removed block's delete names the words its reader saw, and the board holds it to them", () => {
		const body = boardOf("One.\n\nTwo.\n\nThree.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const two = held.items[1]
		const ops = opsFor(
			held,
			wanted(
				page.blocks.filter((_, index) => index !== 1),
				page.owners,
				held,
			),
			ids("op"),
		)
		assert.strictEqual(ops.length, 1)
		assert.isTrue(ops[0]?.strict === true)
		assert.strictEqual(ops[0]?.seen, digestOf(two?.content ?? ""))
		// the words are as the reader saw them: the delete goes through
		assert.strictEqual(applyAll(body, ops).outcomes[0], "applied")
		// someone changed them since the page read them: their words are not deleted unseen
		const theirs = applyAll(body, [
			{
				id: "theirs",
				item: two?.id ?? "",
				action: "set",
				slot: "content",
				before: two?.content ?? "",
				after: "Two, reworded.",
			},
		]).body
		const refused = applyAll(theirs, ops)
		assert.deepStrictEqual(refused.outcomes, ["Changed"])
		assert.strictEqual(textOf(refused.body), "One.\n\nTwo, reworded.\n\nThree.\n")
	})

	it("gives the same unsent words the same op ids when they are worked out again, and other words, or another count, others", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const sendOf = (words: string, seq = 1) =>
			withStableIds(
				seq,
				opsFor(
					held,
					wanted(
						page.blocks.map((block, at) => (at === 0 ? retyped(block, words) : block)),
						page.owners,
						held,
					),
					ids(`fresh${words}${seq}:`),
				),
			).map((op) => op.id)
		assert.isAbove(sendOf("One, typed.").length, 0)
		assert.deepStrictEqual(sendOf("One, typed."), sendOf("One, typed."))
		assert.notDeepEqual(sendOf("One, typed."), sendOf("One, more."))
		assert.notDeepEqual(sendOf("One, typed."), sendOf("One, typed.", 2))
		assert.strictEqual(new Set(sendOf("One, typed.")).size, sendOf("One, typed.").length)
	})

	it("reads another's words for a table as its rows, cells in a line, so a notice can quote them", () => {
		assert.strictEqual(
			readWords("| Name | Size |\n| --- | --- |\n| Pie | 3 |\n| Tea | `a\\|b` |\n"),
			"Name | Size\nPie | 3\nTea | a|b",
		)
		// a line of words next to it is still read as before
		assert.strictEqual(readWords("One.\n\n| A |\n| --- |\n| b |\n"), "One.\nA\nb")
	})

	it("a long paste sent in calls lands in order, each line's place a few digits", () => {
		const want = Array.from({ length: 1500 }, (_, at) => ({
			id: `line${at}`,
			kind: "paragraph",
			content: `Line ${at}`,
			blocks: [],
		}))
		const makeId = ids("op")
		let body = boardOf("")
		for (;;) {
			const ops = opsFor(heldOf(body), want, makeId)
			if (ops.length === 0) {
				break
			}
			body = applyAll(body, ops.slice(0, 200)).body
		}
		assert.deepStrictEqual(
			shown(body).map((item) => item.id),
			want.map((item) => item.id),
		)
		assert.isAtMost(Math.max(...shown(body).map((item) => item.place.length)), 10)
	})

	it("a new line's place is the same however many are typed under it", () => {
		for (const [text, at] of [
			["", 0],
			["One.\n\nTwo.\n", 1],
			["One.\n\nTwo.\n", 2],
		] as const) {
			const held = heldOf(boardOf(text))
			const placesOf = (count: number) => {
				const want = held.items.map(({ id, kind, content }) => ({ id, kind, content, blocks: [] }))
				const added = Array.from({ length: count }, (_, nth) => ({
					id: `new${nth}`,
					kind: "paragraph",
					content: "New.",
					blocks: [],
				}))
				return opsFor(held, want.toSpliced(at, 0, ...added), ids("op")).flatMap((op) =>
					op.action === "add" ? [op.after] : [],
				)
			}
			const all = placesOf(2000)
			for (const count of [1, 2, 6, 35, 36, 37, 1295, 1296, 1297]) {
				assert.deepStrictEqual(placesOf(count), all.slice(0, count))
			}
		}
	})

	it("any mix of new, moved and removed lines ends in the order asked for, answers lost or not", () => {
		let seed = 7
		const upTo = (most: number) => {
			seed = (seed * 48_271) % 2_147_483_647
			return seed % most
		}
		const makeId = ids("op")
		let body = boardOf("One.\n\nTwo.\n\nThree.\n")
		for (let round = 0; round < 200; round += 1) {
			const want = shown(body).map(({ id, kind, content }) => ({ id, kind, content, blocks: [] }))
			for (let change = upTo(6); change >= 0; change -= 1) {
				const [taken] = want.length > 4 ? want.splice(upTo(want.length), 1) : []
				const line = { id: makeId(), kind: "paragraph", content: `Line ${change}`, blocks: [] }
				const added = upTo(3) === 0 || taken === undefined ? line : taken
				want.splice(upTo(want.length + 1), 0, added)
				if (upTo(2) === 0) {
					want.splice(upTo(want.length + 1), 0, { ...line, id: makeId() })
				}
			}
			const held = heldOf(body, round)
			const send = () => applyAll(body, withStableIds(round, opsFor(held, want, makeId)))
			body = send().body
			if (upTo(3) === 0) {
				// the answer was lost, and lines were typed under what was sent: the same again, and more
				const asked = want.length
				for (let more = upTo(4); more >= 0; more -= 1) {
					want.push({ id: makeId(), kind: "paragraph", content: `More ${more}`, blocks: [] })
				}
				const again = send()
				assert.notInclude(again.outcomes, "Refused", `round ${round}, ${asked} lines asked for`)
				assert.notInclude(again.outcomes, "Changed", `round ${round}, ${asked} lines asked for`)
				body = again.body
			}
			assert.deepStrictEqual(
				shown(body).map((item) => item.id),
				want.map((item) => item.id),
			)
		}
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
		const after = redrawn(page.blocks, page.owners, agreed, order(held), now)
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
		const after = redrawn(typing, page.owners, agreed, order(held), merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One, mine.\n\nTwo, theirs.")
	})

	it("an item someone deleted goes, and a block the reader just made stays", () => {
		const body = boardOf("One.\n\nTwo.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const typing = [...page.blocks, paragraph("mine", "Just typed.")]
		const theirs = applyAll(body, itemsFrom(body, "One.\n", ids("t"))).body
		const after = redrawn(typing, page.owners, agreed, order(held), merged(held, told(theirs, 2)))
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
		const after = redrawn(typing, page.owners, agreed, order(held), merged(held, told(theirs, 2)))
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
		const after = redrawn(typing, owners, agreed, order(held), merged(held, told(theirs, 2)))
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
		const after = redrawn(typing, owners, agreed, order(held), merged(held, told(body, 2)))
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
		const after = redrawn(typing, page.owners, agreed, order(held), merged(held, told(body, 2)))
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
		const after = redrawn(typing, page.owners, agreed, order(held), merged(held, told(theirs, 2)))
		assert.strictEqual(toMarkdown(after.blocks), "One.\n\nTwo, theirs.")
	})

	it("an item someone else added is drawn: the page never agreed on it", () => {
		const body = boardOf("One.\n")
		const held = heldOf(body)
		const page = drawn(held.items)
		const agreed = new Map(held.items.map((item) => [item.id, item.content]))
		const theirs = applyAll(body, itemsFrom(body, "One.\n\nTwo, theirs.\n", ids("t"))).body
		const after = redrawn(
			page.blocks,
			page.owners,
			agreed,
			order(held),
			merged(held, told(theirs, 2)),
		)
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

// An answer comes while the reader has moved a block and not yet saved it: their own save of a
// moment ago, or someone else's typing. It once put the block back where it was.
describe("a block moved before the answer comes", () => {
	const body = boardOf("One.\n\nTwo.\n\nThree.\n\nFour.\n")
	const held = heldOf(body)
	const page = drawn(held.items)
	const agreed = new Map(held.items.map((item) => [item.id, item.content]))
	/** The page's blocks in the order their numbers say. */
	const put = (...at: ReadonlyArray<number>) => at.map((index) => page.blocks[index - 1]!)
	const sends = (blocks: ReadonlyArray<Block>) => {
		const want = wanted(blocks, page.owners, held)
		const ops = opsFor(held, want, ids("op"))
		const after = applyAll(body, ops)
		return { sent: sentOf(ops, want, 400), outcomes: after.outcomes, body: after.body, ops, want }
	}
	const text = (blocks: ReadonlyArray<Block>) => toMarkdown(blocks).replaceAll("\n\n", " ")

	it("stays where it was put when someone else typed, and the next save says so", () => {
		const theirs = applyAll(
			body,
			itemsFrom(body, "One.\n\nTwo.\n\nThree.\n\nFour, theirs.\n", ids("t")),
		).body
		const now = merged(held, told(theirs, 2))
		const after = redrawn(put(3, 1, 2, 4), page.owners, agreed, order(held), now)
		assert.strictEqual(text(after.blocks), "Three. One. Two. Four, theirs.")
		const ops = opsFor(now, wanted(after.blocks, after.owners, now), ids("op"))
		assert.isTrue(ops.every((op) => op.slot === "place" || op.slot === "gap"))
		assert.strictEqual(
			textOf(applyAll(theirs, ops).body).trim().replaceAll("\n\n", " "),
			"Three. One. Two. Four, theirs.",
		)
	})

	it("stays when the save before it is answered, a move or not", () => {
		const first = sends([...put(1, 2, 3), retyped(put(4)[0]!, "Four, typed.")])
		const typed = put(3, 4, 1, 2).map((block) =>
			block.id === put(4)[0]!.id ? retyped(block, "Four, typed.") : block,
		)
		const taken = new Map([...agreed, ...Object.entries(tookOf(first.sent, first.outcomes))])
		assert.strictEqual(
			text(
				redrawn(
					typed,
					page.owners,
					taken,
					orderAgreed(held, first.sent, first.outcomes),
					merged(held, told(first.body, 2)),
				).blocks,
			),
			"Three. Four, typed. One. Two.",
		)
		// a move is on its way, and the reader takes it back before it is answered
		const move = sends(put(3, 4, 1, 2))
		assert.strictEqual(
			text(
				redrawn(
					put(1, 2, 3, 4),
					page.owners,
					agreed,
					orderAgreed(held, move.sent, move.outcomes),
					merged(held, told(move.body, 2)),
				).blocks,
			),
			"One. Two. Three. Four.",
		)
	})

	it("is where the board says when someone else moved it and the reader did not", () => {
		const theirs = sends(put(4, 1, 2, 3)).body
		const now = merged(held, told(theirs, 2))
		const read = (blocks: ReadonlyArray<Block>) =>
			text(redrawn(blocks, page.owners, agreed, order(held), now).blocks)
		assert.strictEqual(read(page.blocks), "Four. One. Two. Three.")
		// each moved one: both moves stand
		assert.strictEqual(read(put(2, 1, 3, 4)), "Two. Four. One. Three.")
	})

	it("is agreed only when the board took the whole save", () => {
		const { ops, want, outcomes } = sends(put(2, 1, 3, 4))
		const all = order(held)
		assert.deepStrictEqual(
			orderAgreed(held, sentOf(ops, want, 400), outcomes),
			want.map((item) => item.id),
		)
		assert.deepStrictEqual(orderAgreed(held, sentOf(ops, want, 0), []), all)
		assert.deepStrictEqual(orderAgreed(held, sentOf(ops, want, 400), ["Changed"]), all)
		assert.deepStrictEqual(orderAgreed(held, null, []), all)
	})
})
