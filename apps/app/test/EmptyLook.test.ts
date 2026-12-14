import { assert, describe, it } from "vitest"
import { emptyLook } from "../src/ui/uicontext/components/Property.ts"

// SEEN at 390: an issue with no project kept an empty slot at the start of its row's second
// line, pushing the date in. The list left out only a column that said "blank" outright, while
// the cell drew nothing for any column that said nothing at all.

describe("how a property with no value reads", () => {
	it("is nothing unless its column says otherwise, and a ring for a person", () => {
		assert.strictEqual(emptyLook({ kind: "select" }), "blank")
		assert.strictEqual(emptyLook({ kind: "number" }), "blank")
		assert.strictEqual(emptyLook({ kind: "person" }), "ring")
	})

	it("is what its column says, where it says", () => {
		assert.strictEqual(emptyLook({ kind: "person", emptyAs: "dash" }), "dash")
		assert.strictEqual(emptyLook({ kind: "person", emptyAs: "blank" }), "blank")
		assert.strictEqual(emptyLook({ kind: "select", emptyAs: "label" }), "label")
	})
})
