import { assert, describe, it } from "vitest"
import { fromMarkdown as pageBlocks } from "../src/Blocks.ts"
import {
	applyAll,
	blocksOf,
	editsToOps,
	empty,
	fromMarkdown,
	keepingNote,
	plainBlocks,
	revertOps,
	shown,
} from "../src/Body.ts"
import { linksOwn, linksWhole, namesPath, tablesNamed } from "../src/DocLinks.ts"
import { bareAddress } from "../src/LinkAddress.ts"

// A workspace does one thing at a time, so a doc made to be slow would hold up everyone in it: marks
// that nothing closes, or one block of a letter after another. Each reader here goes through such a
// text once, in some hundreds of milliseconds at most; starting over from every mark took from
// seconds to minutes.

const LONG = 100_000
const over = (words: string, length = LONG) => words.repeat(Math.ceil(length / words.length))
const halves = (open: string, close: string) => over(open, LONG / 2) + over(close, LONG / 2)
const ids = () => {
	let made = 0
	return () => `i${(made += 1)}`
}
const table = `${over("|", 50_000)}\n|---|\n${over("|\n", 50_000)}`

const MARKS: ReadonlyArray<string> = [
	over("["),
	`${over("[", 50_000)}](${over("a", 50_000)}`,
	over("`a``b```c"),
	over("`a` "),
	over("**a** "),
	over("a* "),
	halves("*a ", "a* "),
	halves("**a *b ", "b* a** "),
	halves("*a ", "a_ "),
	over("<u>"),
	over("<u>`"),
	`https://a.b/${over(")")}`,
	`a${over(" ")}b`,
	`\`\`\`${over(" ")}!`,
	over("- a\\\n"),
	table,
]
const BLOCKS: ReadonlyArray<string> = [over("a\n\n"), over("- a\n"), over("a\n\n- b\n\n")]

const quick = (name: string, texts: ReadonlyArray<string>, read: (text: string) => unknown) => {
	it(`${name} goes through each once`, () => {
		for (const text of texts) {
			const from = performance.now()
			read(text)
			assert.isBelow(performance.now() - from, 3000, text.slice(0, 20))
		}
	})
}

describe("a doc made to be slow", () => {
	quick("the reader of a page's blocks", [...MARKS, ...BLOCKS], (text) => pageBlocks(text, ids()))
	quick("the reader of a body's blocks", [...MARKS, ...BLOCKS], blocksOf)
	quick("the reader of a comment's quote", [...MARKS, ...BLOCKS], plainBlocks)
	quick("a body made from its text", BLOCKS, (text) =>
		applyAll(empty, fromMarkdown(empty, text, ids())),
	)
	quick("an edit by block", BLOCKS, (text) =>
		editsToOps(empty, [{ _tag: "Insert", markdown: text, after: null }], ids()),
	)
	quick("an undo", BLOCKS, (text) => {
		const { body } = applyAll(empty, fromMarkdown(empty, text, ids()))
		return revertOps(body, `x\n\n${text}`, `y\n\n${text.replaceAll("a", "b")}`, ids())
	})
	quick("the keeper of a block's note", [`a${over(" ")}b`], (text) => keepingNote(text, text))
	quick(
		"the reader of a doc's links",
		[over("](/a"), over("[](/table/a"), over("["), over("/doc/dd")],
		(text) => {
			linksWhole(text, (path) => `https://kira.test${path}`)
			linksOwn(text, (path) => `https://kira.test${path}`)
			tablesNamed(text, () => "Costs")
			return namesPath(text, "/doc/d")
		},
	)
	quick("the reader of an address", [`https://a.b/${over(")")}`], bareAddress)

	it("gives the blocks of a long doc places of a few digits, in order", () => {
		const { body } = applyAll(empty, fromMarkdown(empty, over("a\n\n"), ids()))
		const items = shown(body)
		assert.isAbove(items.length, 33_000)
		assert.isBelow(Math.max(...items.slice(0, 1000).map((item) => item.place.length)), 10)
	})

	it("fills up a table's short rows, but not one too large to hold", () => {
		const [small] = pageBlocks("|a|b|\n|---|---|\n|c|\n", ids())
		assert.deepStrictEqual(
			small?.table?.rows.map((row) => row.length),
			[2, 2],
		)
		const [large] = pageBlocks(table, ids())
		assert.strictEqual(large?.table?.rows.at(-1)?.length, 1)
	})
})
