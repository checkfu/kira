import { assert, describe, it } from "vitest"
import { pickedProjectChange } from "../src/ProjectPickers.ts"

// KIR-666: picking a person in a project's Members adds them, and picking one who is in takes them out.

const pick = (value: string, members: string | null) =>
	pickedProjectChange("members", value, null, null, members)

describe("picking a member", () => {
	it("adds a person who is not in", () => {
		assert.deepStrictEqual(pick("ben@example.com", null), { members: "ben@example.com" })
		assert.deepStrictEqual(pick("ben@example.com", "ada@example.com"), {
			members: "ada@example.com ben@example.com",
		})
	})

	it("takes a person who is in out, and the last one out leaves none", () => {
		assert.deepStrictEqual(pick("ada@example.com", "ada@example.com ben@example.com"), {
			members: "ben@example.com",
		})
		assert.deepStrictEqual(pick("ada@example.com", "ada@example.com"), { members: null })
	})
})
