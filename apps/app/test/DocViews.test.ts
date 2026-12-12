import { assert, describe, it } from "vitest"
import { withoutCards } from "../src/DocCards.ts"
import { listOf, viewsIn, withViews } from "../src/DocViews.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// A live list in a doc: a line that is only a link to a filtered issue list.

const SITE = "https://kira.test"
const line = (id: string, text: string, href?: string): Block => ({
	id,
	type: "paragraph",
	content: [href === undefined ? { text } : { text, href }],
})

describe("a live list in a doc", () => {
	it("is a link to one of this workspace's issue lists with a filter, and nothing else", () => {
		assert.deepStrictEqual(listOf("/?status=todo", SITE)?.chosen.status, ["todo"])
		assert.strictEqual(listOf(`${SITE}/my-issues?priority=urgent`, SITE)?.list, "mine")
		assert.strictEqual(listOf("/project/proj_a/issues?status=done", SITE)?.project, "proj_a")
		// a list with no filter, or one only the address could not read, is a link
		assert.isUndefined(listOf("/", SITE))
		assert.isUndefined(listOf("/?status=flying", SITE))
		assert.isUndefined(listOf("/?view=board", SITE))
		// another site's list, another page of this one, a protocol-relative address
		assert.isUndefined(listOf("https://elsewhere.test/?status=todo", SITE))
		assert.isUndefined(listOf("/docs", SITE))
		assert.isUndefined(listOf("//elsewhere.test/?status=todo", SITE))
	})

	it("is a link to a saved view, whose own filter it reads when drawn", () => {
		assert.strictEqual(listOf("/view/v1", SITE)?.saved, "v1")
		assert.strictEqual(listOf(`${SITE}/view/v1?layout=board`, SITE)?.saved, "v1")
		assert.isNull(listOf("/?status=todo", SITE)?.saved ?? null)
	})

	it("is a link to a table, drawn as the table's rows", () => {
		assert.strictEqual(listOf("/table/table_a", SITE)?.table, "table_a")
		assert.strictEqual(listOf(`${SITE}/table/table_a`, SITE)?.table, "table_a")
		assert.isNull(listOf("/view/v1", SITE)?.table ?? null)
	})

	it("draws such a line as a database block and writes it back word for word", () => {
		const blocks = [
			line("a", "Open bugs", "/?status=todo,in_progress"),
			line("b", "Just words"),
			line("c", "Home", "/"),
		]
		assert.deepStrictEqual(
			viewsIn(blocks, SITE).map((view) => [view.block, view.label, view.chosen.status]),
			[["a", "Open bugs", ["todo", "in_progress"]]],
		)
		const drawn = withViews(blocks, SITE)
		assert.deepStrictEqual(
			drawn.map((block) => block.type),
			["database", "paragraph", "paragraph"],
		)
		assert.deepStrictEqual(withoutCards(drawn), blocks)
	})
})
