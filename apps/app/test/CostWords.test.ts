import { assert, describe, it } from "vitest"
import { costWhy, costWords } from "../src/CostWords.ts"

describe("a cost in words", () => {
	it("is a sum, at least a sum, or not known, and never $0 for want of a price", () => {
		assert.strictEqual(costWords({ _tag: "Known", micros: 420_000 }), "$0.42")
		assert.strictEqual(costWords({ _tag: "Known", micros: 900 }), "<$0.01")
		assert.strictEqual(costWords({ _tag: "AtLeast", micros: 1_250_000 }), "at least $1.25")
		assert.strictEqual(costWords({ _tag: "NotKnown" }), "not known")
		assert.isNull(costWhy({ _tag: "Known", micros: 1 }))
		assert.match(costWhy({ _tag: "AtLeast", micros: 1 }) ?? "", /more than this/u)
		assert.match(costWhy({ _tag: "NotKnown" }) ?? "", /no price/u)
	})
})
