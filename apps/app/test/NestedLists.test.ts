import { assert, describe, it } from "vitest"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// SEEN 2026-12-19 (KIR-1303): a list under a numbered item was written two spaces in, which the
// markdown standard reads as a second item of the same list: a child starts at its parent's words.

const shape = (blocks: ReadonlyArray<Block>) =>
	blocks.map((block) => [
		block.type,
		block.indent ?? 0,
		"content" in block ? block.content[0]?.text : "",
	])

describe("a list inside a list, as markdown", () => {
	it("is written under the words of its parent's marker, whatever the marker's width", () => {
		const source = [
			"1. first",
			"   1. nested",
			"   - bullet under number",
			"- bullet",
			"  1. number under bullet",
			"    - deeper",
		].join("\n")
		const blocks = fromMarkdown(
			source,
			(() => {
				let n = 0
				return () => `b${(n += 1)}`
			})(),
		)
		assert.deepStrictEqual(shape(blocks), [
			["numbered", 0, "first"],
			["numbered", 1, "nested"],
			["bulleted", 1, "bullet under number"],
			["bulleted", 0, "bullet"],
			["numbered", 1, "number under bullet"],
			["bulleted", 2, "deeper"],
		])
		assert.strictEqual(
			toMarkdown(blocks),
			[
				"1. first",
				"   1. nested",
				"   - bullet under number",
				"- bullet",
				"  1. number under bullet",
				"     - deeper",
			].join("\n"),
		)
	})

	it("is four spaces under a tenth item, and reads back as the same blocks", () => {
		const items = Array.from({ length: 10 }, (_, at) => `${at + 1}. item ${at + 1}`)
		const source = [...items, "    - under ten"].join("\n")
		const blocks = fromMarkdown(
			source,
			(() => {
				let n = 0
				return () => `b${(n += 1)}`
			})(),
		)
		assert.deepStrictEqual(blocks.at(-1)?.indent, 1)
		const written = toMarkdown(blocks)
		assert.strictEqual(written.split("\n").at(-1), "    - under ten")
		assert.deepStrictEqual(shape(fromMarkdown(written)), shape(blocks))
	})

	it("still reads what two spaces under a number wrote before, as nested", () => {
		const blocks = fromMarkdown("1. first\n  1. nested")
		assert.deepStrictEqual(shape(blocks), [
			["numbered", 0, "first"],
			["numbered", 1, "nested"],
		])
	})
})
