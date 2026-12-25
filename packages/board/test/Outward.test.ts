import { assert, describe, it } from "vitest"
import {
	answer,
	BotMode,
	modeAnswer,
	OutwardPolicy,
	startingPolicy,
	strictest,
} from "../src/Outward.ts"

describe("what leaves kira", () => {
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

	it("a bot's mode makes it ask for more, or has a second model look first, and never lets it do more", () => {
		const table = OutwardPolicy.literals.flatMap((policy) =>
			[false, true].map((marked) => [
				policy,
				marked,
				...BotMode.literals.map((mode) => modeAnswer(mode, policy, marked)),
			]),
		)
		assert.deepStrictEqual(BotMode.literals, ["careful", "usual", "reviewed", "free"])
		assert.deepStrictEqual(table, [
			["off", false, "refuse", "refuse", "refuse", "refuse"],
			["off", true, "refuse", "refuse", "refuse", "refuse"],
			["each", false, "ask", "ask", "review", "ask"],
			["each", true, "ask", "ask", "ask", "ask"],
			["ask", false, "ask", "run", "run", "run"],
			["ask", true, "ask", "ask", "ask", "ask"],
			["always", false, "run", "run", "run", "run"],
			["always", true, "run", "run", "run", "run"],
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
