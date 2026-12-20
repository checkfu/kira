import { assert, describe, it } from "vitest"
import { linkRuns } from "../src/KeyLinks.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// SEEN 2026-12-19 (KIR-1284): a link whose address holds parentheses lost its ")" on reload
// (…/Venus_(planet), and a ")" that was never typed stood in the words after it. Markdown keeps a
// ")" that closes a "(" inside the address.

const VENUS = "https://en.wikipedia.org/wiki/Venus_(planet)"

const words = (blocks: ReadonlyArray<Block>) =>
	blocks.flatMap((block) => ("content" in block ? block.content : []))

describe("an address with parentheses", () => {
	it("reads back from a doc into one link with the whole address, and nothing stray after it", () => {
		const read = words(fromMarkdown(`[Venus](${VENUS}) here.`, () => "b1"))
		assert.deepStrictEqual(
			read.map((inline) => [inline.text, inline.href]),
			[
				["Venus", VENUS],
				[" here.", undefined],
			],
		)
		assert.strictEqual(
			toMarkdown(fromMarkdown(`[Venus](${VENUS}) here.`, () => "b1")),
			`[Venus](${VENUS}) here.`,
		)
	})

	it("reads a picture whose address holds parentheses as a picture", () => {
		const [block] = fromMarkdown("![chart](https://example.com/img_(1).png)", () => "b1")
		assert.strictEqual(block?.type, "image")
	})

	it("is one link in a message, written as [words](address) or on its own", () => {
		assert.deepStrictEqual(linkRuns(`see [Venus](${VENUS}) and`), [
			{ _tag: "Words", text: "see " },
			{ _tag: "Link", text: "Venus", href: VENUS, outside: true },
			{ _tag: "Words", text: " and" },
		])
		assert.deepStrictEqual(linkRuns(`see ${VENUS} and (${VENUS}).`), [
			{ _tag: "Words", text: "see " },
			{ _tag: "Link", text: VENUS, href: VENUS, outside: true },
			{ _tag: "Words", text: " and (" },
			{ _tag: "Link", text: VENUS, href: VENUS, outside: true },
			{ _tag: "Words", text: ")." },
		])
	})
})
