import { assert, describe, it } from "vitest"
import { fixedOf } from "../src/bots/StandingList.ts"

describe("the fields a standing approval fixes, as a person writes them", () => {
	it("reads a line each as name = value, and says which line it can't read", () => {
		assert.deepStrictEqual(fixedOf("channel = #ops\n\n to= sam@example.com "), {
			channel: "#ops",
			to: "sam@example.com",
		})
		assert.deepStrictEqual(fixedOf(""), {})
		assert.strictEqual(
			fixedOf("just words"),
			`Write each field as name = value: "just words" isn't.`,
		)
	})
})
