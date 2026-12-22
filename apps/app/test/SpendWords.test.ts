import { assert, it } from "vitest"
import { limitFrom } from "../src/SpendWords.ts"

it("removes only a blank limit and accepts commas only between groups of three", () => {
	assert.deepStrictEqual(limitFrom("   "), { _tag: "None" })
	for (const text of ["1,50", "$", ",", "$ ,", "1,2,3", "12,3456", "1.2,34", "1,234,"]) {
		assert.strictEqual(limitFrom(text)._tag, "Refused", text)
	}
	assert.deepStrictEqual(limitFrom("1.50"), { _tag: "Limit", micros: 1_500_000 })
	assert.deepStrictEqual(limitFrom("1,234.56"), { _tag: "Limit", micros: 1_234_560_000 })
	assert.deepStrictEqual(limitFrom(" $ 1,000 "), { _tag: "Limit", micros: 1_000_000_000 })
})
