import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { Choice, choiceColors, coloredField } from "../src/DataTables.ts"
import type { LabelColor } from "../src/Labels.ts"

// A choice's colour is the one picked for it, or the one its place gives: so a table made before
// choices had colours has them, and nothing is written to give it one.

const status = (...groups: ReadonlyArray<NonNullable<Choice["group"]>>) =>
	groups.map((group, at) => ({ name: `${at}`, group }))

describe("the colours of a field's choices", () => {
	const made: ReadonlyArray<{
		readonly says: string
		readonly choices: ReadonlyArray<Choice>
		readonly colors: ReadonlyArray<LabelColor>
	}> = [
		{
			says: "a status's follow where each stands in open work",
			choices: status("todo", "doing", "doing", "done", "dropped"),
			colors: ["gray", "yellow", "blue", "green", "gray"],
		},
		{
			says: "any other's follow their order, and go round when there are more than colours",
			choices: Array.from({ length: 9 }, (_, at) => ({ name: `${at}` })),
			colors: ["blue", "green", "yellow", "purple", "orange", "red", "indigo", "gray", "blue"],
		},
		{
			says: "one picked stands, and moves no other's",
			choices: [{ name: "A" }, { name: "B", color: "red" }, { name: "C" }],
			colors: ["blue", "red", "yellow"],
		},
	]
	for (const { says, choices, colors } of made) {
		it(says, () => {
			assert.deepStrictEqual<ReadonlyArray<string>>(choiceColors(choices), colors)
		})
	}

	it("are there for choices kept before they had any", () => {
		const kept = Schema.decodeSync(Schema.Array(Choice))([
			{ name: "Not yet", group: "todo" },
			{ name: "Shipped", group: "done" },
		])
		assert.deepStrictEqual(choiceColors(kept), ["gray", "green"])
	})

	it("stay as they look when one is picked", () => {
		const before = status("todo", "doing", "done")
		const changed = coloredField(
			{ id: "state", name: "State", kind: "status", retired: false, choices: before },
			{ choice: "1", color: "purple" },
		)
		const after = changed?.choices ?? assert.fail("the choice is present")
		assert.deepStrictEqual(choiceColors(after), ["gray", "purple", "green"])
		assert.deepStrictEqual(
			after.map(({ group }) => group),
			["todo", "doing", "done"],
		)
	})
})
