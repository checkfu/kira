import { assert, describe, it } from "vitest"
import { emptyTable, fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// SEEN: a table just added to a doc (three rows, the first its header) came back from a reload
// with two. Its header row had no words yet, and Markdown written that way read back as "a table
// with no header", which dropped the row.

const table = (fields: NonNullable<Block["table"]>): Block => ({
	id: "t",
	type: "table",
	content: [],
	table: fields,
})
const shape = (blocks: ReadonlyArray<Block>) =>
	blocks.flatMap((block) =>
		block.type === "table"
			? [
					{
						header: block.table?.header === true,
						rows: (block.table?.rows ?? []).map((row) =>
							row.map((cell) => cell.map((part) => part.text).join("")),
						),
					},
				]
			: [],
	)
const again = (block: Block) => shape(fromMarkdown(toMarkdown([block])))

describe("a doc's table, written as Markdown and read back", () => {
	it("keeps every row of a table just added, its unnamed header row too", () => {
		assert.deepStrictEqual(again(table(emptyTable())), [
			{
				header: true,
				rows: [
					["", "", ""],
					["", "", ""],
					["", "", ""],
				],
			},
		])
		// and again: a second save does not lose or gain a row
		const twice = fromMarkdown(toMarkdown(fromMarkdown(toMarkdown([table(emptyTable())]))))
		assert.deepStrictEqual(shape(twice), [
			{
				header: true,
				rows: [
					["", "", ""],
					["", "", ""],
					["", "", ""],
				],
			},
		])
	})

	it("keeps an unnamed header over rows that have words", () => {
		const block = table({
			header: true,
			rows: [
				[[], []],
				[[{ text: "a" }], [{ text: "b" }]],
			],
		})
		assert.deepStrictEqual(again(block), [
			{
				header: true,
				rows: [
					["", ""],
					["a", "b"],
				],
			},
		])
	})

	it("keeps a named header as it was written before", () => {
		const block = table({
			header: true,
			rows: [
				[[{ text: "Name" }], []],
				[[], [{ text: "z" }]],
			],
		})
		assert.strictEqual(toMarkdown([block]).includes("<!---->"), false)
		assert.deepStrictEqual(again(block), [
			{
				header: true,
				rows: [
					["Name", ""],
					["", "z"],
				],
			},
		])
	})

	it("still reads and writes a table with no header as one", () => {
		const block = table({
			rows: [
				[[{ text: "a" }], [{ text: "b" }]],
				[[], []],
			],
		})
		assert.deepStrictEqual(again(block), [
			{
				header: false,
				rows: [
					["a", "b"],
					["", ""],
				],
			},
		])
		// Markdown saved before this, an empty first line, is still a table with no header
		assert.deepStrictEqual(shape(fromMarkdown("|   |   |\n| --- | --- |\n| a | b |")), [
			{ header: false, rows: [["a", "b"]] },
		])
	})

	it("keeps a cell with a pipe in its words or in its code, and the columns around it", () => {
		const cell = (text: string, code = false) => [
			code ? { text, marks: ["code" as const] } : { text },
		]
		const block = table({
			header: true,
			rows: [
				[cell("name"), cell("example"), cell("note")],
				[cell("or"), cell("a || b", true), cell("one | two")],
				[cell("pipe"), cell("|", true), cell(String.raw`a\|b`)],
			],
		})
		assert.deepStrictEqual(again(block), [
			{
				header: true,
				rows: [
					["name", "example", "note"],
					["or", "a || b", "one | two"],
					["pipe", "|", String.raw`a\|b`],
				],
			},
		])
	})
})
