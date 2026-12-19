import { assert, describe, it } from "vitest"
import { createAppTheme } from "../src/ui/uicontext/components/AppTheme.ts"
import { mergeBlocks } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { encodeView, viewOf } from "../src/ui/uicontext/components/domain/Record.ts"

// What the kit's untyped walks over objects did, pinned as their values got types of their own.

const block = (id: string, more: Partial<Block> = {}): Block => ({
	id,
	type: "paragraph",
	content: [{ text: id }],
	...more,
})

describe("the kit's walks over plain values", () => {
	it("merges a block's other parts one by one: mine where I changed one, theirs elsewhere", () => {
		const base = [block("a")]
		const mine = [block("a", { color: "red", indent: 1 })]
		const theirs = [block("a", { checked: true, indent: 2, color: undefined })]
		const [merged] = mergeBlocks(base, mine, theirs)
		assert.deepInclude(merged, { id: "a", color: "red", indent: 1, checked: true })
		assert.deepStrictEqual(merged?.content, [{ text: "a" }])
	})

	it("writes a view as one text, without the keys left undefined", () => {
		const view = viewOf({ groupBy: "status" })
		assert.strictEqual(
			encodeView(view),
			'{"layout":"table","filter":{"conditions":[],"match":"all"},"sort":[],"groupBy":"status","hidden":[]}',
		)
		assert.strictEqual(encodeView({ ...view, order: undefined }), encodeView(view))
	})

	it("sets a token's custom property only for a token the group has", () => {
		// a page's own options may name a token the kit doesn't have
		const color = { app: "#123456", nothing: "#654321" }
		const theme = createAppTheme({ color })
		assert.isTrue(Object.values(theme.vars).some((value) => value.includes("#123456")))
		assert.isFalse(Object.values(theme.vars).some((value) => value.includes("#654321")))
	})
})
