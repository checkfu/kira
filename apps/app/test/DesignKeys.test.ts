import { assert, describe, it } from "vitest"
import { DESIGN_KEYS } from "../src/design/Keys.ts"

// The keys ⌘/ lists on a design: each once, each written as the frame's list reads them.

describe("a design's keys", () => {
	it("lists each key once, in the frame's spelling", () => {
		const keys = DESIGN_KEYS.map((each) => each.keys)
		assert.strictEqual(new Set(keys).size, keys.length)
		for (const each of keys) {
			// pressed together with "+", lower case, and never "++": the list splits on "+"
			assert.match(each, /^(?:(?:mod|shift|alt)\+)*(?:[a-z0-9]|f2|[=\-[\]]|backspace|escape)$/u)
		}
	})
})
