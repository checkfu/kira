import { assert, describe, it } from "vitest"
import { modelsOfTurns, settingsUnder, settingWords } from "../src/SessionModel.ts"

// Where a conversation says its model changed, and which model each turn is said to have run on.

const at = (minute: number) => Date.UTC(2026, 0, 1, 9, minute)
const turn = (id: string, from: number, to: number | null) => ({
	id,
	startedAt: new Date(at(from)).toISOString(),
	endedAt: to === null ? null : new Date(at(to)).toISOString(),
})
const TURNS = [turn("one", 0, 2), turn("two", 4, 6), turn("three", 8, null)]
const model = (to: string, from: string | null, minute: number, seq: number) => ({
	set: { _tag: "Model" as const, model: to, from },
	seq,
	at: at(minute),
})

describe("a session's model, changed while it goes", () => {
	it("names on each turn the model it ran on, not the one it runs on now", () => {
		const lines = [model("b", "a", 3, 1), model("c", "b", 7, 2)]
		const ranOn = modelsOfTurns(lines)
		assert.deepStrictEqual(
			TURNS.map((each) => ranOn(each, "c")),
			["a", "b", "c"],
		)
		assert.strictEqual(modelsOfTurns([])({ endedAt: null }, "a"), "a")
	})

	it("is said after the last turn that was over by then", () => {
		const line = model("b", "a", 3, 1)
		// an agent on a machine is set in the middle of its turn
		const during = {
			set: { _tag: "Option" as const, name: "Effort", to: "High" },
			seq: 2,
			at: at(5),
		}
		assert.deepStrictEqual(
			[...settingsUnder(TURNS, [line, during])],
			[
				["one", [line]],
				["two", [during]],
			],
		)
	})

	it("says what a new model does not know, and when the one picked was not taken", () => {
		assert.strictEqual(
			settingWords({ _tag: "Model", model: "gpt-6.2-sol", from: null }),
			"Model changed to GPT-6.2 Sol. It has read the messages above, not what was run.",
		)
		assert.include(settingWords({ _tag: "ModelRefused", model: "gpt-6" }), "did not take GPT-6")
	})
})
