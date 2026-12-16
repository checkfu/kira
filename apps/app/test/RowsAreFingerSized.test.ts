import { afterEach, assert, describe, it, vi } from "vitest"

// SEEN at 390 by touch: list rows were 40px (42 drawn), under the 44px a finger needs. A list's row
// is read once, when the page loads: 44 on a coarse pointer, 40 on a mouse.

const rowOn = async (coarse: boolean | null) => {
	vi.resetModules()
	if (coarse !== null) {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: coarse && query === "(pointer: coarse)",
		}))
	}
	return (await import("../src/Density.ts")).LIST_ROW
}

describe("a list's row", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("is 44px under a finger and 40px under a pointer", async () => {
		assert.strictEqual(await rowOn(true), 44)
		assert.strictEqual(await rowOn(false), 40)
	})

	it("is 40px where there is no media query to ask", async () => {
		assert.strictEqual(await rowOn(null), 40)
	})
})
