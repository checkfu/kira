import { assert, describe, it } from "vitest"
import { fromMarkdown, inlineShortcut, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// SEEN 2026-12-19 (KIR-1427): a bare web address in a description or a doc was text that could not
// be clicked, and <https://…> showed its brackets, while a comment linked both.

const words = (blocks: ReadonlyArray<Block>) =>
	blocks.flatMap((block) => ("content" in block ? block.content : []))

describe("an address standing in the words of a description or a doc", () => {
	it("is a link, with what a sentence puts after it left outside", () => {
		const read = words(
			fromMarkdown(
				"Visit https://example.com/path. Also (https://example.org/x) and <https://example.net> and www.example.io today.",
				() => "b1",
			),
		)
		assert.deepStrictEqual(
			read.map((inline) => [inline.text, inline.href]),
			[
				["Visit ", undefined],
				["https://example.com/path", "https://example.com/path"],
				[". Also (", undefined],
				["https://example.org/x", "https://example.org/x"],
				[") and ", undefined],
				["https://example.net", "https://example.net"],
				[" and ", undefined],
				["www.example.io", "http://www.example.io"],
				[" today.", undefined],
			],
		)
	})

	it("is not one inside a word, a link's own words, or underscores that are the address's", () => {
		const read = words(
			fromMarkdown(
				"[see https://a.example/x](https://b.example/y) and https://c.example/a_b_c",
				() => "b1",
			),
		)
		assert.deepStrictEqual(
			read.map((inline) => [inline.text, inline.href]),
			[
				["see https://a.example/x", "https://b.example/y"],
				[" and ", undefined],
				["https://c.example/a_b_c", "https://c.example/a_b_c"],
			],
		)
	})

	it("is written back as a link, and read back as the same one", () => {
		const once = toMarkdown(fromMarkdown("Go to https://example.com/p now", () => "b1"))
		assert.strictEqual(once, "Go to [https://example.com/p](https://example.com/p) now")
		assert.strictEqual(toMarkdown(fromMarkdown(once, () => "b1")), once)
	})
})

describe("an address typed in a doc", () => {
	it("becomes a link when a space follows it", () => {
		const typed = "typed https://typed.example.com "
		const [block] = fromMarkdown(typed.trim(), () => "b1")
		const plain = block === undefined ? [] : [{ ...block, content: [{ text: typed }] }]
		const edit = inlineShortcut(plain, { block: "b1", offset: typed.length })
		assert.deepStrictEqual(
			words(edit?.blocks ?? []).map((inline) => [inline.text, inline.href]),
			[
				["typed ", undefined],
				["https://typed.example.com", "https://typed.example.com"],
				[" ", undefined],
			],
		)
	})
})
