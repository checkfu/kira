import { blocksOf, withoutNote } from "@kira/board/Body"
import { assert, describe, it } from "vitest"
import { DOC_BLOCKS } from "../src/DocBlocks.ts"
import {
	blockShortcut,
	fromMarkdown,
	inlineShortcut,
	toMarkdown,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block, BlockType, Inline } from "../src/ui/uicontext/components/Blocks.ts"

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
	toggle: "- more <!-- block: toggle -->",
	quote: "> said",
	callout: "> [!NOTE]\n> mind this",
	code: "```ts\nconst a = 1\n```",
	divider: "---",
	table: "| A | B |\n| --- | --- |\n| 1 | 2 |",
	toc: "[TOC]",
	image: `![A screen](/api/files/file_${"a".repeat(32)})`,
} satisfies Record<(typeof DOC_BLOCKS)[number], string>

/** Blocks as a doc keeps them. */
const kept = (blocks: ReadonlyArray<Block>) => toMarkdown(blocks, { lossless: true })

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
			const written = kept(fromMarkdown(SAMPLE[type]))
			assert.deepStrictEqual(shape(written), shape(SAMPLE[type]), type)
			assert.strictEqual(kept(fromMarkdown(written)), written, type)
		}
	})

	it("a doc holding every allowed block survives a save and a load unchanged", () => {
		const whole = DOC_BLOCKS.map((type) => SAMPLE[type]).join("\n\n")
		const written = kept(fromMarkdown(whole))
		assert.deepStrictEqual(shape(written), shape(whole))
		assert.strictEqual(kept(fromMarkdown(written)), written)
		// and a second save of what was loaded writes the very same text: no drift
		assert.strictEqual(kept(fromMarkdown(kept(fromMarkdown(written)))), written)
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

	it("makes a toggle of > and a quote of a quotation mark", () => {
		assert.strictEqual(typed("> "), "toggle")
		assert.strictEqual(typed("|> "), "toggle")
		assert.strictEqual(typed('" '), "quote")
	})
})

const loaded = (all: ReadonlyArray<Block>) => {
	let made = -1
	return fromMarkdown(kept(all), () => String((made += 1)))
}

const blocks = (all: ReadonlyArray<Omit<Block, "id">>) =>
	all.map((block, index): Block => ({ id: String(index), ...block }))

describe("what markdown can't say of a block", () => {
	const words = [{ text: "words" }]

	it("comes back after a save: what folds, its depth, its column and its color", () => {
		const table = {
			rows: [
				[words, []],
				[[], words],
			],
		}
		const all = blocks([
			{ type: "heading2", content: words, toggle: true },
			{ type: "paragraph", content: words, indent: 1 },
			{ type: "toggle", content: words, color: "blue" },
			{ type: "toggle", content: words, indent: 2, column: 0 },
			{ type: "heading1", content: words, indent: 1, column: 1 },
			{ type: "quote", content: [{ text: "two\nlines" }], indent: 3 },
			{ type: "callout", content: words, color: "red", column: 0 },
			{ type: "callout", content: [], color: "red" },
			{ type: "code", content: [{ text: "a\n\nb" }], language: "ts", indent: 1 },
			{ type: "code", content: [{ text: "a" }], column: 1 },
			{ type: "divider", content: [], column: 1 },
			{ type: "toc", content: [], column: 2 },
			{ type: "table", content: [], table, indent: 1 },
			{ type: "table", content: [], table: { ...table, header: true }, column: 0 },
			{ type: "paragraph", content: [], indent: 1, column: 1 },
			{ type: "paragraph", content: [{ text: "two\nlines" }], column: 1 },
			{ type: "todo", content: words, checked: true, color: "green", indent: 1 },
		])
		assert.deepStrictEqual(loaded(all), all)
		// each is an item of its own on the board, of the kind it is without the note
		for (const block of all) {
			const item = kept([block]).trimEnd()
			assert.deepStrictEqual(
				blocksOf(item).map((each) => [each.kind, each.content]),
				[[blocksOf(toMarkdown([block]))[0]?.kind ?? "paragraph", item]],
			)
		}
	})

	it("comes back for words too: underline, color and what is behind them, with any other mark", () => {
		const href = "https://example.com"
		const content: ReadonlyArray<Inline> = [
			{ text: "plain " },
			{ text: "under", marks: ["underline"] },
			{ text: "red", marks: ["bold"], color: "red" },
			{ text: "both", marks: ["bold", "underline"], color: "red", highlight: "blue" },
			{ text: "</mark>", marks: ["code"], highlight: "yellow" },
			{ text: " </span> <u>typed</u>", color: "green" },
			{ text: "link", href, color: "purple" },
			{ text: "two\nlines", highlight: "gray" },
		]
		const all = blocks([
			{ type: "paragraph", content },
			{ type: "quote", content },
			{ type: "todo", content, checked: false, color: "blue" },
			{ type: "table", content: [], table: { header: true, rows: [[content, words]] } },
		])
		assert.deepStrictEqual(loaded(all), all)
		assert.notInclude(toMarkdown(all), "data-color")
		assert.strictEqual(
			withoutNote(kept(blocks([{ type: "toggle", content: content.slice(0, 2) }]))),
			"- plain under",
		)
	})

	it("is left out of text for people, and which blocks are folded out of both", () => {
		const all = blocks([{ type: "toggle", content: words, collapsed: true, column: 1 }])
		assert.strictEqual(toMarkdown(all), "- words")
		assert.strictEqual(kept(all), "- words <!-- block: toggle column=1 -->")
	})

	it("is never read out of words someone typed", () => {
		const typedNote = blocks([
			{ type: "paragraph", content: [{ text: "a <!-- block: toggle column=1 -->" }] },
			{ type: "code", content: [{ text: "<!-- block: column=1 -->" }] },
		])
		assert.deepStrictEqual(loaded(typedNote), typedNote)
	})

	/** A block as a save keeps it and an opened doc reads it, which the board holds as one item. */
	const saved = (block: Block) => {
		const item = kept([block]).trimEnd()
		assert.strictEqual(blocksOf(item).length, 1, item)
		return fromMarkdown(item, () => block.id)
	}
	const line = (type: BlockType, ...content: ReadonlyArray<Inline>): Block => ({
		id: "a",
		type,
		content,
	})

	it("is never made of words that begin as another block's sign", () => {
		// a shortcut undone leaves its sign as words, and Shift+Enter lets one begin any line
		const signs = ["-", "- milk", "+ one", "1.", "1. one", "12) twelve", "---", "# a"]
		for (const words of [...signs, ...signs.map((sign) => `List:\n${sign}\nend`)]) {
			const block = line("paragraph", { text: words })
			assert.deepStrictEqual(saved(block), [block])
		}
		for (const type of ["bulleted", "numbered", "heading2", "quote"] as const) {
			const block = line(type, { text: "List:\n- milk\n1. one" })
			assert.deepStrictEqual(saved(block), [block])
		}
	})

	it("a line break after the last word is let go, never read back as a backslash", () => {
		for (const type of ["paragraph", "bulleted", "numbered", "heading1", "quote"] as const) {
			assert.deepStrictEqual(saved(line(type, { text: "one\n\n" })), [line(type, { text: "one" })])
		}
		assert.deepStrictEqual(
			saved(line("paragraph", { text: "a " }, { text: "b\n", marks: ["code"] })),
			[line("paragraph", { text: "a " }, { text: "b", marks: ["code"] })],
		)
	})

	it("a line break inside code or a link stays inside its block", () => {
		const code = line("bulleted", { text: "one\ntwo", marks: ["code"] })
		assert.deepStrictEqual(saved(code), [
			line(
				"bulleted",
				{ text: "one", marks: ["code"] },
				{ text: "\n" },
				{ text: "two", marks: ["code"] },
			),
		])
		const link = line("paragraph", { text: "one\ntwo", href: "https://example.com" })
		assert.deepStrictEqual(saved(link), [link])
	})

	it("code that shows a fence of its own is one block", () => {
		const code = line("code", { text: "```js\nlet a\n```\n\nafter" })
		assert.deepStrictEqual(saved(code), [code])
		assert.strictEqual(blocksOf("``` `` ``` is code in a line\n\nnext").length, 2)
	})

	it("a block with no words yet, or with a line break in it, comes back as that block", () => {
		const all = blocks([
			{ type: "bulleted", content: [] },
			{ type: "heading1", content: [] },
			{ type: "todo", content: [], checked: false },
			{ type: "numbered", content: [] },
			{ type: "toggle", content: [] },
			{ type: "bulleted", content: [{ text: "two\nlines" }] },
			{ type: "todo", content: [{ text: "two\nlines" }], checked: false, color: "red" },
			{ type: "heading3", content: [{ text: "two\nlines" }] },
		])
		for (const block of all) {
			const item = kept([block]).trimEnd()
			assert.deepStrictEqual(
				fromMarkdown(item, () => block.id),
				[block],
			)
			assert.notStrictEqual(blocksOf(item)[0]?.kind, "paragraph")
		}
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
	it("links only the matching label in a bracketed sentence", () => {
		const content = [
			{ text: "Decision [approved launch with " },
			{ text: "Leads", href: "/table/a" },
			{ text: " as our source]." },
		]
		const blocks = fromMarkdown("Decision [approved launch with [Leads](/table/a) as our source].")
		assert.deepStrictEqual(blocks[0]?.content, content)
		assert.deepStrictEqual(fromMarkdown(kept(blocks))[0]?.content, content)
	})

	it("keeps literal, nested and code brackets within a link", () => {
		for (const label of ["Leads [US]", String.raw`Leads \[US\]`]) {
			assert.deepStrictEqual(fromMarkdown(`[${label}](/table/a)`)[0]?.content, [
				{ text: "Leads [US]", href: "/table/a" },
			])
		}
		assert.deepStrictEqual(fromMarkdown("[Use `]`](/doc/a)")[0]?.content, [
			{ text: "Use ", href: "/doc/a" },
			{ text: "]", marks: ["code"], href: "/doc/a" },
		])
	})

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
