import { assert, describe, it } from "vitest"
import { answer, OutwardPolicy, startingPolicy, strictest } from "../src/Outward.ts"

describe("what leaves Kira", () => {
	it("the table is whole: four policies, marked or clean", () => {
		const table = OutwardPolicy.literals.map((policy) => [
			policy,
			answer(policy, false),
			answer(policy, true),
		])
		assert.deepStrictEqual(table, [
			["off", "refuse", "refuse"],
			["each", "ask", "ask"],
			["ask", "run", "ask"],
			["always", "run", "run"],
		])
	})

	it("marking never turns an ask into a run, nor a refusal into anything else", () => {
		for (const policy of OutwardPolicy.literals) {
			const clean = answer(policy, false)
			const marked = answer(policy, true)
			assert.isFalse(clean === "ask" && marked === "run", policy)
			assert.isFalse(clean === "refuse" && marked !== "refuse", policy)
		}
	})

	it("each kind starts where the spec puts it", () => {
		assert.deepStrictEqual(
			[
				startingPolicy("call", { readOnly: true }),
				startingPolicy("call"),
				startingPolicy("write"),
				startingPolicy("merge"),
				startingPolicy("step", { fixed: true }),
				startingPolicy("step", { fixed: false }),
				startingPolicy("reply"),
			],
			["ask", "each", "ask", "each", "always", "ask", "ask"],
		)
	})

	it("a step holding several policies answers to the strictest", () => {
		assert.strictEqual(strictest(["always", "ask"]), "ask")
		assert.strictEqual(strictest(["ask", "off", "each"]), "off")
		assert.strictEqual(strictest([]), "always")
	})
})
