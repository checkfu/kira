import { assert, describe, it } from "vitest"
import { costOfTurn, costWhy, costWords } from "../src/CostWords.ts"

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

describe("what a turn cost", () => {
	const turn = (at: number) => ({ startedAt: new Date(at).toISOString() })
	const known = (at: number, micros: number) =>
		({ turn: at, at, cost: { _tag: "Known", micros } }) as const

	it("is what settled from when it was asked until the next was, and null before any did", () => {
		const costs = [known(1500, 10), known(1900, 5), known(2100, 7)]
		assert.deepStrictEqual(costOfTurn(costs, turn(1000), turn(2000)), {
			_tag: "Known",
			micros: 15,
		})
		assert.deepStrictEqual(costOfTurn(costs, turn(2000), undefined), { _tag: "Known", micros: 7 })
		assert.strictEqual(costOfTurn(costs, turn(3000), undefined), null)
	})
})
