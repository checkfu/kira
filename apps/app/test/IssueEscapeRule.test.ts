import { describe, it, assert } from "vitest"
import { escapeDoes } from "../src/issue/Escape.ts"

// Escape on an issue's page: it leaves only with nothing open and nothing focused on the page.
describe("what Escape does on an issue's page", () => {
	it("leaves from the page itself, with nothing open", () => {
		assert.strictEqual(escapeDoes("page", false), "leave")
	})

	it("lets go of a field or a control first", () => {
		assert.strictEqual(escapeDoes("field", false), "blur")
		assert.strictEqual(escapeDoes("control", false), "blur")
	})

	it("is the popup's while one is open, wherever focus is", () => {
		assert.strictEqual(escapeDoes("page", true), "stay")
		assert.strictEqual(escapeDoes("field", true), "stay")
		assert.strictEqual(escapeDoes("control", true), "stay")
	})
})
