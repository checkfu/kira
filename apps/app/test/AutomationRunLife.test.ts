import { AutomationRun } from "@kira/board/Automations"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { lifeOf, lifeWords } from "../src/AutomationWords.ts"

// KIR-1090: a run's answer says where it is as one life; one from a board before that is read the
// same way from its state and how it ended.
describe("a run's life", () => {
	const before = {
		id: "a1.1",
		automation: "a1",
		number: 1,
		version: 1,
		cause: { kind: "manual", by: "ada@example.com" },
		triggerKey: "k1",
		forPerson: "ada@example.com",
		outside: false,
		budget: 100,
		spent: 0,
		depth: 0,
		state: "ended",
		endedHow: "failed",
		createdAt: 1,
		startedAt: 2,
		endedAt: 3,
	}

	it("is worked out from an older board's answer, which has none", () => {
		const run = Schema.decodeUnknownSync(AutomationRun)(before)
		assert.isNull(run.life)
		assert.deepStrictEqual(lifeOf(run), { _tag: "Ended", how: "failed" })
		assert.strictEqual(lifeWords(lifeOf(run)), "Failed")
	})

	it("is the board's own when it sends one: a filter's end, done, with its step", () => {
		const run = Schema.decodeUnknownSync(AutomationRun)({
			...before,
			endedHow: "done",
			life: { _tag: "Ended", how: "filtered", step: "only_big" },
		})
		assert.deepStrictEqual(lifeOf(run), { _tag: "Ended", how: "filtered", step: "only_big" })
		assert.strictEqual(lifeWords(lifeOf(run)), "Filtered out")
	})
})
