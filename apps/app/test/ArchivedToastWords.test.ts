import { assert, describe, it } from "vitest"
import { archivedBy, archivedOnce } from "../src/ArchivedToast.ts"
import { accepted, pending, refused } from "../src/ui/uicontext/components/domain/Outcome.ts"

describe("the notice of archived issues", () => {
	it("hands Undo the issues as the notice names them, ids and numbers", () => {
		assert.deepStrictEqual(archivedBy(["a", "1", "b", "22"]), [
			{ id: "a", number: 1 },
			{ id: "b", number: 22 },
		])
		assert.deepStrictEqual(archivedBy(["a", "x", "b"]), [])
	})

	it("waits for every request of the batch, and names only those the board kept", () => {
		const batch = [accepted("bulk:a:3"), pending("bulk:b:3"), refused("bulk:c:3", "No.")]
		assert.deepStrictEqual(archivedOnce(batch, "bulk:a:3"), [])
		const done = [accepted("bulk:a:3"), accepted("bulk:b:3"), refused("bulk:c:3", "No.")]
		assert.deepStrictEqual(archivedOnce(done, "bulk:a:3"), ["a", "b"])
		// another batch's requests are not this one's
		assert.deepStrictEqual(archivedOnce([...done, accepted("bulk:d:4")], "bulk:a:3"), ["a", "b"])
		assert.deepStrictEqual(archivedOnce([refused("bulk:a:3", "No.")], "bulk:a:3"), [])
	})
})
