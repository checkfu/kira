import { assert, describe, it } from "vitest"
import { DOC_BLOCKS } from "../src/DocBlocks.ts"
import {
	fromMarkdown,
	setType,
	setTypes,
	toMarkdown,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block, BlockType } from "../src/ui/uicontext/components/Blocks.ts"
import { blockMenuEntries } from "../src/ui/uicontext/components/Editor.ts"

// Turn into changes what a block is and nothing else it says. Every kind is tried against every
// other, saved as a doc's text and read back; and what the new kind can say too (a tick, a
// language, whether it is closed) is kept, so choosing To-do for a list unticks nothing.

const WORDY = DOC_BLOCKS.filter(
	(type) => type !== "divider" && type !== "table" && type !== "toc" && type !== "image",
)
const block = (type: BlockType, more: Partial<Block> = {}): Block => ({
	id: "x",
	type,
	content: [{ text: "Words" }],
	...(type === "todo" ? { checked: false } : {}),
	...more,
})
const turned = (from: Block, type: BlockType, toggle?: boolean) =>
	setTypes([from], ["x"], type, toggle)[0]!
const read = (blocks: ReadonlyArray<Block>) =>
	fromMarkdown(toMarkdown(blocks, { lossless: true })).map(({ id: _, ...rest }) => rest)

describe("turning a block into another kind", () => {
	it.each(WORDY.flatMap((from) => WORDY.map((to) => [from, to] as const)))(
		"%s into %s keeps its words, its color and what its note says, through a save",
		(from, to) => {
			const next = turned(block(from, { color: "red", note: "later=1" }), to)
			const { id: _, ...rest } = next
			assert.strictEqual(next.type, to)
			assert.deepStrictEqual(next.content, [{ text: "Words" }])
			assert.strictEqual(next.color, "red")
			assert.strictEqual(next.note, "later=1")
			assert.deepStrictEqual(read([next]), [rest])
		},
	)

	it("changes nothing of one that is that kind already", () => {
		for (const same of [
			block("todo", { checked: true }),
			block("toggle", { collapsed: true }),
			block("code", { language: "ts" }),
			block("numbered", { start: 5 }),
			block("heading1", { toggle: true, collapsed: true }),
		]) {
			const page = [same]
			assert.strictEqual(setTypes(page, ["x"], same.type), page)
		}
		// several at once: the ticked one stays ticked
		const list = [block("todo", { id: "a", checked: true }), block("paragraph", { id: "b" })]
		assert.deepStrictEqual(
			setTypes(list, ["a", "b"], "todo").map((b) => b.checked),
			[true, false],
		)
	})

	it("makes a heading fold, and stop folding", () => {
		const folding = turned(block("heading2"), "heading2", true)
		assert.isTrue(folding.toggle)
		assert.isUndefined(turned(folding, "heading2", false).toggle)
		// another size said without a word on folding keeps it
		assert.isTrue(turned(folding, "heading1").toggle)
		// a closed toggle is a closed heading
		assert.isTrue(turned(block("toggle", { collapsed: true }), "heading1", true).collapsed)
	})

	it("lets what was nested step out when the new kind can't hold it", () => {
		const page = [
			block("toggle", { id: "a", collapsed: true }),
			block("toggle", { id: "b", indent: 1 }),
			block("paragraph", { id: "c", indent: 2 }),
			block("paragraph", { id: "d" }),
		]
		const depths = (blocks: ReadonlyArray<Block>) => blocks.map((b) => b.indent ?? 0)
		assert.deepStrictEqual(depths(setTypes(page, ["a"], "code")), [0, 0, 1, 0])
		assert.deepStrictEqual(depths(setTypes(page, ["a", "b"], "heading1", false)), [0, 0, 0, 0])
		assert.deepStrictEqual(depths(setType(page, "a", "heading1", { toggle: true })), [0, 1, 2, 0])
		assert.deepStrictEqual(depths(setTypes(page, ["a"], "quote")), [0, 1, 2, 0])
	})
})

describe("Turn into, in a block's menu", () => {
	const offered = (blocks: ReadonlyArray<Block>) => {
		const turn = blockMenuEntries(
			{ id: "doc", label: "Doc text", blocks, blockTypes: DOC_BLOCKS },
			blocks.map((b) => b.id),
		).find((entry) => "value" in entry && entry.value === "turn")
		const kinds = turn?._tag === "Submenu" ? turn.entries[0] : undefined
		assert(kinds?._tag === "Radio")
		return { value: kinds.value, options: kinds.options.map((option) => option.value) }
	}

	it("offers every kind made of words, and headings that fold", () => {
		const { options } = offered([block("paragraph")])
		assert.sameMembers(
			[...options],
			[...WORDY, "heading1-toggle", "heading2-toggle", "heading3-toggle"],
		)
	})

	it("marks the one it is, and none when they differ", () => {
		assert.strictEqual(offered([block("heading1", { toggle: true })]).value, "heading1-toggle")
		assert.strictEqual(offered([block("heading1")]).value, "heading1")
		assert.isNull(offered([block("todo", { id: "a" }), block("quote", { id: "b" })]).value)
	})
})
