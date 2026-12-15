import { applyAll, empty, fromMarkdown as itemsFrom, shown, toMarkdown } from "@kira/board/Body"
import type { Body } from "@kira/board/Body"
import { assert, describe, it } from "vitest"
import { foundOf } from "../src/DocComments.ts"
import { DOC_BLOCKS } from "../src/DocBlocks.ts"
import { drawn, opsFor, wanted } from "../src/doc/Items.ts"
import type { Held, Told } from "../src/doc/Items.ts"
import { blockItems } from "../src/ui/uicontext/components/Editor.core.ts"
import {
	fromMarkdown,
	isHeadingType,
	isTextBlock,
	sameWords,
	toMarkdown as written,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block, BlockType } from "../src/ui/uicontext/components/Blocks.ts"

// What a doc's blocks are written as. Its text is all there is of a doc: whatever the menu
// offers must come back from that text, wherever it stands and whatever its color; a doc that
// needs none of the notes must not change by a byte; and what this editor doesn't know must
// go back as it came.

const ids = (prefix: string) => {
	let made = 0
	return () => `${prefix}${(made += 1)}`
}
const heldOf = (body: Body): Held => ({
	seq: 1,
	items: shown(body).map((item): Told => ({ ...item, seq: 1 })),
})
const boardOf = (text: string) => applyAll(empty, itemsFrom(empty, text, ids("i"))).body

/** A doc's text after the page saved what `edit` made of its blocks, and the ops that took. */
const saved = (text: string, edit: (blocks: ReadonlyArray<Block>) => ReadonlyArray<Block>) => {
	const body = boardOf(text)
	const held = heldOf(body)
	const page = drawn(held.items)
	const ops = opsFor(held, wanted(edit(page.blocks), page.owners, held), ids("op"))
	return { ops, text: toMarkdown(applyAll(body, ops).body) }
}

const words = [{ text: "words" }]
const EXTRA: Partial<Record<BlockType, Partial<Block>>> = {
	todo: { checked: true },
	code: { language: "ts" },
	divider: { content: [] },
	toc: { content: [] },
	table: {
		content: [],
		table: {
			header: true,
			rows: [
				[words, words],
				[words, []],
			],
		},
	},
	image: { image: { src: `/api/files/file_${"a".repeat(32)}` } },
}

/** Every block the menu offers in a doc, and the plain ones it starts from. */
const OFFERED = [
	...DOC_BLOCKS.map((type) => ({ type, toggle: false })),
	...blockItems
		.filter((item) => DOC_BLOCKS.some((type) => type === item.type) && item.toggle === true)
		.map((item) => ({ type: item.type, toggle: true })),
]

const PLACES: ReadonlyArray<Partial<Block>> = [undefined, 1, 3].flatMap((indent) =>
	[undefined, 0, 1].flatMap((column) =>
		([undefined, "red"] as const).map((color) => ({
			...(indent === undefined ? {} : { indent }),
			...(column === undefined ? {} : { column }),
			...(color === undefined ? {} : { color }),
		})),
	),
)

const withoutId = ({ id: _, ...block }: Block) => block

describe("every block a doc offers", () => {
	it("comes back from a save as itself: nested, in a column and colored, in every combination", () => {
		assert.deepStrictEqual(
			OFFERED.filter((each) => each.toggle).map((each) => each.type),
			["heading1", "heading2", "heading3"],
		)
		for (const { type, toggle } of OFFERED) {
			for (const place of PLACES) {
				const block: Block = {
					id: "new",
					type,
					content: words,
					...EXTRA[type],
					...(toggle ? { toggle: true } : {}),
					...place,
				}
				// put into a doc that has words before it and after it, saved, and read again
				const { text } = saved("Before.\n\nAfter.\n", (blocks) => [
					...blocks.slice(0, 1),
					block,
					...blocks.slice(1),
				])
				const again = drawn(heldOf(boardOf(text)).items).blocks
				const named = `${toggle ? "toggle " : ""}${type} ${JSON.stringify(place)}: ${text}`
				assert.lengthOf(again, 3, named)
				assert.deepStrictEqual(again.slice(1, 2).map(withoutId), [withoutId(block)], named)
			}
		}
	})
})

// docs as people and agents write them, not as this editor does
const REAL = [
	`# Launch plan

Owner: Ada. *Draft*, please __comment__.

Setext heading
--------------

* one
* two
    * deeper
+ three

1) first
2) second

| Who | What |
|-----|:----:|
| Ada | the list |

***

> a quote
> over two lines

Done.
`,
	`## Notes on the API

Call \`GET /v1/items\` with <https://example.com>; see [the guide](https://example.com/a_b).

\`\`\`json
{ "a": "<!-- not a note -->" }
\`\`\`

<!-- a comment of someone's -->

<details>
<summary>More</summary>

Inside.

</details>

- [ ] open
- [X] done
`,
	`Line one  
line two\\
line three

5. five
6. six

![shot](https://example.com/a.png)

a < b && c > d, 2 * 3 * 4, snake_case_name
`,
]

describe("a doc that uses none of it", () => {
	it("is read and saved without a byte changed", () => {
		for (const text of REAL) {
			const { ops, text: after } = saved(text, (blocks) => blocks)
			assert.deepStrictEqual(ops, [])
			assert.strictEqual(after, text)
			const blocks = fromMarkdown(text)
			assert.strictEqual(written(blocks, { lossless: true }), written(blocks))
		}
	})

	it("keeps every other block as it was written when one is edited", () => {
		for (const text of REAL) {
			const first = text.slice(0, text.indexOf("\n"))
			const { text: after } = saved(text, (blocks) =>
				blocks.map((block, index) => (index === 0 ? { ...block, content: words } : block)),
			)
			const lead = isHeadingType(fromMarkdown(first)[0]?.type ?? "paragraph")
				? `${first.split(" ")[0]} `
				: ""
			const rest = text.slice(text.indexOf("\n\n"))
			assert.strictEqual(after, `${lead}words${rest}`)
		}
	})
})

describe("a note this editor doesn't know", () => {
	it("goes back as it came when the block's words change, with what it does know", () => {
		for (const [text, after] of [
			[
				"- more <!-- block: toggle width=50 pinned column=1 -->\n",
				"- words <!-- block: toggle column=1 width=50 pinned -->\n",
			],
			["Text. <!-- block: toggle -->\n", "words <!-- block: toggle -->\n"],
			[
				"# T <!-- block: color=teal Size:40% -->\n",
				"# words <!-- block: color=teal Size:40% -->\n",
			],
		] as const) {
			const edit = saved(text, (blocks) => blocks.map((block) => ({ ...block, content: words })))
			assert.strictEqual(edit.text, after)
			// and once written, reading it is no change
			assert.deepStrictEqual(saved(after, (blocks) => blocks).ops, [])
		}
	})
})

describe("whether two docs say the same", () => {
	it("a color, a column or a depth someone else changed is a change; what is folded is not", () => {
		const toggle: ReadonlyArray<Block> = [{ id: "a", type: "toggle", content: words }]
		const changes: ReadonlyArray<Partial<Block>> = [{ color: "red" }, { column: 1 }, { indent: 1 }]
		for (const change of changes) {
			assert.isFalse(
				sameWords(
					toggle,
					toggle.map((block) => ({ ...block, ...change })),
				),
			)
		}
		assert.isTrue(
			sameWords(
				toggle,
				toggle.map((block) => ({ ...block, collapsed: true })),
			),
		)
	})
})

describe("a comment inside a toggle and a column", () => {
	it("finds its words, by its block's item first", () => {
		const text =
			"- more <!-- block: toggle -->\n\nShip it. <!-- block: indent=1 -->\n\nShip it. <!-- block: column=0 -->\n\nShip it. <!-- block: column=1 color=red -->\n"
		const { blocks, owners } = drawn(heldOf(boardOf(text)).items)
		assert.isTrue(blocks.every(isTextBlock))
		for (const at of [1, 2, 3]) {
			const item = owners[blocks[at]?.id ?? ""]
			const found = foundOf(blocks, owners, { quote: "Ship it.", at: 0, item })
			assert.deepStrictEqual([found._tag, found._tag === "Words" && found.index], ["Words", at])
		}
	})
})
