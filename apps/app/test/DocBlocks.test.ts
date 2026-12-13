import { assert, describe, it } from "vitest"
import { DOC_BLOCKS } from "../src/DocBlocks.ts"
import {
	blockShortcut,
	fromMarkdown,
	inlineShortcut,
	toMarkdown,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { BlockType } from "../src/ui/uicontext/components/Blocks.ts"

// A doc's text is kept as markdown and edited as blocks. Whatever the editor may hold has to
// come back from markdown as the same blocks, or a save would quietly change the doc.

const SAMPLE = {
	paragraph: "Plain **bold**, _italic_, `code` and [a link](https://example.com).",
	heading1: "# One",
	heading2: "## Two",
	heading3: "### Three",
	bulleted: "- first\n  - inside\n- second",
	numbered: "1. first\n2. second",
	todo: "- [ ] open\n- [x] done",
	quote: "> said",
	callout: "> [!NOTE]\n> mind this",
	code: "```ts\nconst a = 1\n```",
	divider: "---",
	table: "| A | B |\n| --- | --- |\n| 1 | 2 |",
	image: `![A screen](/api/files/file_${"a".repeat(32)})`,
} satisfies Record<(typeof DOC_BLOCKS)[number], string>

const byName = (a: string, b: string) => a.localeCompare(b)

const shape = (markdown: string) =>
	fromMarkdown(markdown).map((block) => ({
		type: block.type,
		indent: block.indent ?? 0,
		checked: block.checked ?? null,
		language: block.language ?? null,
	}))

describe("the blocks a doc may hold", () => {
	it("has a sample for every allowed block, and each sample is that block", () => {
		assert.deepStrictEqual(Object.keys(SAMPLE).toSorted(byName), DOC_BLOCKS.toSorted(byName))
		for (const type of DOC_BLOCKS) {
			const types = new Set<BlockType>(fromMarkdown(SAMPLE[type]).map((block) => block.type))
			assert.deepStrictEqual([...types], [type], type)
		}
	})

	it("each comes back from markdown as the same blocks, and its markdown is stable", () => {
		for (const type of DOC_BLOCKS) {
			const written = toMarkdown(fromMarkdown(SAMPLE[type]))
			assert.deepStrictEqual(shape(written), shape(SAMPLE[type]), type)
			assert.strictEqual(toMarkdown(fromMarkdown(written)), written, type)
		}
	})

	it("a doc holding every allowed block survives a save and a load unchanged", () => {
		const whole = DOC_BLOCKS.map((type) => SAMPLE[type]).join("\n\n")
		const written = toMarkdown(fromMarkdown(whole))
		assert.deepStrictEqual(shape(written), shape(whole))
		assert.strictEqual(toMarkdown(fromMarkdown(written)), written)
		// and a second save of what was loaded writes the very same text: no drift
		assert.strictEqual(toMarkdown(fromMarkdown(toMarkdown(fromMarkdown(written)))), written)
	})
})

describe("what typing makes in a doc", () => {
	const allowed = new Set<BlockType>(DOC_BLOCKS)
	/** The block a line typed at the start of an empty paragraph turns into, or null for none. */
	const typed = (line: string) => {
		const edit = blockShortcut(
			[{ id: "b", type: "paragraph", content: [{ text: line }] }],
			{ block: "b", offset: line.length },
			() => "n",
			allowed,
		)
		return edit === null ? null : (edit.blocks[0]?.type ?? null)
	}

	it("turns every shortcut into a block the doc can keep, or leaves the words as typed", () => {
		for (const line of [
			"# ",
			"## ",
			"- ",
			"* ",
			"1. ",
			"[] ",
			"[x] ",
			"> ",
			"|> ",
			'" ',
			"! ",
			"```",
			"---",
		]) {
			const type = typed(line)
			assert.ok(type === null || allowed.has(type), `${JSON.stringify(line)} made ${type}`)
		}
	})

	it("reads > as markdown does: a quote, which comes back as one", () => {
		assert.strictEqual(typed("> "), "quote")
		assert.strictEqual(typed("|> "), null)
	})
})

/** What the line holds once its last letter is typed, and where the caret goes. */
const typedLink = (line: string) => {
	const edit = inlineShortcut([{ id: "b", type: "paragraph", content: [{ text: line }] }], {
		block: "b",
		offset: line.length,
	})
	return edit === null ? null : { content: edit.blocks[0]?.content, caret: edit.caret.offset }
}

describe("a link typed as markdown", () => {
	it("becomes a link on its closing bracket, its words kept and the caret after them", () => {
		assert.deepStrictEqual(typedLink("See [the plan](https://example.com/plan)"), {
			content: [{ text: "See " }, { text: "the plan", href: "https://example.com/plan" }],
			caret: 12,
		})
		assert.deepStrictEqual(typedLink("[home](/docs)")?.content, [{ text: "home", href: "/docs" }])
	})

	it("stays as typed when it isn't one a page may follow, or isn't a link at all", () => {
		assert.strictEqual(typedLink("[run](javascript:alert(1))"), null)
		assert.strictEqual(typedLink("[x](javascript:void)"), null)
		assert.strictEqual(typedLink("![a picture](https://example.com/a.png)"), null)
		assert.strictEqual(typedLink("[](https://example.com)"), null)
		assert.strictEqual(typedLink("f(x)"), null)
		assert.strictEqual(typedLink("[a] (b)"), null)
	})

	it("is kept by the doc as the same markdown", () => {
		const edit = inlineShortcut(
			[{ id: "b", type: "paragraph", content: [{ text: "[it](/docs)" }] }],
			{
				block: "b",
				offset: 11,
			},
		)
		assert.strictEqual(toMarkdown(edit?.blocks ?? []).trim(), "[it](/docs)")
	})
})
