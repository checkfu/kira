import { assert, describe, it } from "vitest"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { blockMenuEntries } from "../src/ui/uicontext/components/Editor.ts"

// A block's menu offers a link to it only when the link will find it: a block typed just now has
// no id of its own on the board until its words are saved.

const block = (id: string): Block => ({
	id,
	type: "paragraph",
	content: [{ text: "Words" }],
})

const offers = (anchors: Record<string, string> | undefined, targets: ReadonlyArray<string>) =>
	blockMenuEntries(
		{
			id: "doc",
			label: "Doc text",
			blocks: [block("typed"), block("kept")],
			blockLink: "https://kira.test/doc/d1",
			...(anchors === undefined ? {} : { blockAnchors: anchors }),
		},
		targets,
	).some((entry) => "value" in entry && entry.value === "copy-link")

describe("the link to a block, in its menu", () => {
	it("is offered for a block the board has, and not yet for one just typed", () => {
		assert.isTrue(offers({ kept: "item_1" }, ["kept"]))
		assert.isFalse(offers({ kept: "item_1" }, ["typed"]))
		// an app whose ids are the ones it stores names each by its own
		assert.isTrue(offers(undefined, ["typed"]))
	})

	it("is for one block at a time", () => {
		assert.isFalse(offers({ kept: "item_1", typed: "item_2" }, ["kept", "typed"]))
	})
})
