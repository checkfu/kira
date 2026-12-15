import { assert, describe, it } from "vitest"
import { heldProblem, heldWords, pickEntries } from "../src/AutomationPick.ts"

// KIR-332: a "Run another automation" step is picked by name, from those that are on.
const all = [
	{ id: "a1", title: "Morning summary", on: true },
	{ id: "a2", title: "Triage new issues", on: true },
	{ id: "a3", title: "Old digest", on: false },
]

describe("picking the automation a step runs", () => {
	it("offers those that are on, by name", () => {
		assert.deepStrictEqual(
			pickEntries("", all).map((entry) => ("label" in entry ? entry.label : null)),
			["Morning summary", "Triage new issues"],
		)
		assert.strictEqual(heldWords("", all), "Pick an automation")
		assert.strictEqual(heldWords("a2", all), "Triage new issues")
		assert.isNull(heldProblem("a2", all))
		assert.isNull(heldProblem("", all))
	})

	it("keeps one turned off since by its name, dimmed, saying it is off, and not to be picked", () => {
		const entries = pickEntries("a3", all)
		const off = entries.find((entry) => "value" in entry && entry.value === "a3")
		assert.deepStrictEqual(
			off && "label" in off ? [off.label, "disabled" in off ? off.disabled : null] : null,
			["Old digest (off)", true],
		)
		assert.strictEqual(heldWords("a3", all), "Old digest (off)")
		assert.strictEqual(
			heldProblem("a3", all),
			"Old digest is off, so it can't run. Turn it on, or pick another.",
		)
	})

	it("says so when the one held is not to be found, and offers none that is off", () => {
		assert.strictEqual(heldWords("gone", all), "An automation that isn't here")
		assert.strictEqual(
			heldProblem("gone", all),
			"This automation isn't here any more. Pick another.",
		)
		assert.lengthOf(pickEntries("gone", all), 2)
	})
})
