import { assert, describe, it } from "vitest"
import { DOC_BLOCKS } from "../src/DocBlocks.ts"
import type { Block, Edit } from "../src/ui/uicontext/components/Blocks.ts"
import {
	blockShortcut,
	insertText,
	lineAfter,
	opensRule,
	pressEnter,
} from "../src/ui/uicontext/components/Blocks.ts"

// Enter where a line is more than a line. Inside an open toggle it writes in the toggle; after a
// rule's three dashes it ends the rule, as it does in markdown, and leaves no empty line between
// the rule and what is typed next; and a code block that ends a doc can be left.

const line = (id: string, text: string): Block => ({
	id,
	type: "paragraph",
	content: text === "" ? [] : [{ text }],
})
const at = (edit: Edit) => ({ anchor: edit.caret, focus: edit.caret })
const ids = () => {
	let made = 0
	return () => `new${++made}`
}
/** What a typed shortcut makes of a line that holds just it. */
const typed = (text: string): Edit => {
	const edit = blockShortcut(
		[line("a", text)],
		{ block: "a", offset: text.length },
		ids(),
		new Set(DOC_BLOCKS),
	)
	assert.isNotNull(edit, text)
	return edit
}

describe("Enter at the end of a toggle", () => {
	const titled = (() => {
		const toggle = typed("> ")
		return insertText(toggle.blocks, at(toggle), "Title")
	})()

	it("writes inside it when it is open", () => {
		const next = pressEnter(titled.blocks, at(titled), ids())
		assert.deepStrictEqual(
			next.blocks.map((block) => [block.type, block.indent ?? 0]),
			[
				["toggle", 0],
				["paragraph", 1],
			],
		)
		assert.strictEqual(next.caret.block, next.blocks[1]?.id)
	})

	it("steps out again from an empty line", () => {
		const inside = pressEnter(titled.blocks, at(titled), ids())
		const out = pressEnter(inside.blocks, at(inside), ids())
		assert.deepStrictEqual(
			out.blocks.map((block) => [block.type, block.indent ?? 0]),
			[
				["toggle", 0],
				["paragraph", 0],
			],
		)
	})
})

describe("Enter in a callout or a quote", () => {
	const written = (type: "callout" | "quote", text: string): Edit => {
		const blocks: ReadonlyArray<Block> = [{ id: "a", type, content: [{ text }] }]
		return { blocks, caret: { block: "a", offset: text.length } }
	}
	const textOf = (block: Block | undefined) =>
		(block?.content ?? []).map((inline) => inline.text).join("")

	for (const type of ["callout", "quote"] as const) {
		it(`makes a new line in the ${type}, which stays one block`, () => {
			const start = written(type, "Ship it")
			const next = pressEnter(start.blocks, at(start), ids())
			assert.deepStrictEqual(
				next.blocks.map((block) => [block.type, textOf(block)]),
				[[type, "Ship it\n"]],
			)
			assert.deepStrictEqual(next.caret, { block: "a", offset: 8 })
		})

		it(`breaks the ${type}'s line where the caret is, in the middle of it too`, () => {
			const start = written(type, "Ship it")
			const next = pressEnter(
				start.blocks,
				{ anchor: { block: "a", offset: 4 }, focus: { block: "a", offset: 4 } },
				ids(),
			)
			assert.strictEqual(textOf(next.blocks[0]), "Ship\n it")
			assert.deepStrictEqual(next.caret, { block: "a", offset: 5 })
		})

		it(`leaves the ${type} from an empty last line, which is not kept`, () => {
			const first = pressEnter(written(type, "Ship it").blocks, at(written(type, "Ship it")), ids())
			const out = pressEnter(first.blocks, at(first), ids())
			assert.deepStrictEqual(
				out.blocks.map((block) => [block.type, textOf(block)]),
				[
					[type, "Ship it"],
					["paragraph", ""],
				],
			)
			assert.strictEqual(out.caret.block, out.blocks[1]?.id)
			assert.strictEqual(out.caret.offset, 0)
		})

		it(`turns an empty ${type} into text, as an empty line of any block does`, () => {
			const start = written(type, "")
			const next = pressEnter(start.blocks, at(start), ids())
			assert.deepStrictEqual(
				next.blocks.map((block) => block.type),
				["paragraph"],
			)
		})
	}
})

describe("Enter right after a rule's dashes", () => {
	const ruled = typed("---")

	it("is the rule's own: the caret is already on the line under it", () => {
		assert.deepStrictEqual(
			ruled.blocks.map((block) => block.type),
			["divider", "paragraph"],
		)
		assert.isTrue(opensRule(ruled.blocks, at(ruled)))
	})

	it("is the line's once something is written there", () => {
		const written = insertText(ruled.blocks, at(ruled), "Next")
		assert.isFalse(opensRule(written.blocks, at(written)))
	})

	it("is the line's under anything but a rule", () => {
		const blocks = [line("a", "One."), line("b", "")]
		assert.isFalse(opensRule(blocks, at({ blocks, caret: { block: "b", offset: 0 } })))
	})
})

describe("leaving a code block", () => {
	const code: Block = { id: "a", type: "code", content: [{ text: "one\n" }] }

	it("goes to a new line of text after it, the code as it was", () => {
		const left = lineAfter([code], "a", ids())
		assert.deepStrictEqual(left.blocks, [code, line("new1", "")])
		assert.deepStrictEqual(left.caret, { block: "new1", offset: 0 })
	})

	it("goes to the empty line already there", () => {
		const left = lineAfter([code, line("b", "")], "a", ids())
		assert.strictEqual(left.blocks.length, 2)
		assert.strictEqual(left.caret.block, "b")
	})

	it("takes blank lines in the code as code, and leaves from the third Enter", () => {
		const one = pressEnter([code], at({ blocks: [code], caret: { block: "a", offset: 4 } }), ids())
		assert.strictEqual(one.blocks.length, 1)
		const two = pressEnter(one.blocks, at(one), ids())
		assert.deepStrictEqual(
			two.blocks.map((block) => [block.type, block.content]),
			[
				["code", [{ text: "one" }]],
				["paragraph", []],
			],
		)
	})
})
