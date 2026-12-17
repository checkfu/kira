import { assert, describe, it } from "vitest"
import {
	locate,
	offsetOf,
	pressed,
	runsOf,
	spokenOf,
	tokenWords,
	valueOf,
	without,
} from "../src/AutomationPills.ts"

// The {{…}} of a step's text drawn as chips: the text stays as written, a chip is one stop for the
// keys, and a token nobody knows stays text.

const known = (id: string) => (id === "post" ? "Post" : undefined)
const said = (token: string) => tokenWords(token, known)

describe("a step's text as runs and chips", () => {
	it("says what started the run and what a step gave back, and nothing for any other token", () => {
		assert.strictEqual(said("{{trigger.body}}"), "What started it")
		assert.strictEqual(said("{{trigger.body.customer.email}}"), "customer › email")
		assert.strictEqual(said("{{nodes.post.output}}"), "Post")
		assert.strictEqual(said("{{nodes.post.output.id}}"), "Post › id")
		// a field of a record is called what a person calls it, never by its column
		assert.strictEqual(tokenWords("{{trigger.body.created_at}}", known, "issue"), "time made")
		assert.strictEqual(tokenWords("{{trigger.body.due}}", known, "issue"), "due date")
		// a cell of a row by its column; a webhook's own "cells" is only a path
		assert.strictEqual(tokenWords("{{trigger.body.cells.Stage}}", known, "row"), "Stage")
		assert.strictEqual(said("{{trigger.body.cells.Stage}}"), "cells › Stage")
		assert.isUndefined(said("{{nodes.gone.output.id}}"))
		assert.isUndefined(said("{{trigger.day}}"))
		assert.isUndefined(said("{{whatever}}"))
	})

	it("splits at the tokens it knows and keeps any other where it is, so the value is the same text", () => {
		const text = "Hi {{trigger.body.name}}, on {{trigger.day}} see {{nodes.post.output.id}}!"
		const runs = runsOf(text, said)
		assert.deepStrictEqual(runs.pills, ["{{trigger.body.name}}", "{{nodes.post.output.id}}"])
		assert.deepStrictEqual(runs.texts, ["Hi ", ", on {{trigger.day}} see ", "!"])
		assert.strictEqual(valueOf(runs), text)
		assert.deepStrictEqual(runsOf("plain", said), { texts: ["plain"], pills: [] })
	})

	it("puts a caret in the run that holds it, and one inside a chip after it", () => {
		const runs = runsOf("ab{{trigger.body.x}}cd", said)
		assert.deepStrictEqual(locate(runs, 1), { run: 0, at: 1 })
		assert.deepStrictEqual(locate(runs, 2), { run: 0, at: 2 })
		assert.deepStrictEqual(locate(runs, 5), { run: 1, at: 0 })
		assert.deepStrictEqual(locate(runs, 100), { run: 1, at: 2 })
		assert.strictEqual(offsetOf(runs, 1), 2 + "{{trigger.body.x}}".length)
	})

	it("takes a chip out with Backspace at the start of the run after it, or Delete at the end of the run before", () => {
		const runs = runsOf("ab{{trigger.body.x}}cd", said)
		assert.deepStrictEqual(pressed(runs, 1, "Backspace", 0), {
			_tag: "Edited",
			value: "abcd",
			caret: 2,
		})
		assert.deepStrictEqual(pressed(runs, 0, "Delete", 2), {
			_tag: "Edited",
			value: "abcd",
			caret: 2,
		})
		// elsewhere the field takes the key as it is
		assert.isUndefined(pressed(runs, 1, "Backspace", 1))
		assert.isUndefined(pressed(runs, 0, "Backspace", 0))
		assert.isUndefined(pressed(runs, 1, "Delete", 2))
		assert.isUndefined(pressed(runs, 0, "a", 2))
		assert.isUndefined(without(runs, 3))
	})

	it("steps over a chip with the arrows", () => {
		const runs = runsOf("ab{{trigger.body.x}}cd", said)
		assert.deepStrictEqual(pressed(runs, 1, "ArrowLeft", 0), { _tag: "Stepped", run: 0, at: 2 })
		assert.deepStrictEqual(pressed(runs, 0, "ArrowRight", 2), { _tag: "Stepped", run: 1, at: 0 })
		assert.isUndefined(pressed(runs, 0, "ArrowLeft", 0))
		assert.isUndefined(pressed(runs, 1, "ArrowRight", 2))
	})
})

describe("a step's text as a line of words", () => {
	it("says each token kira knows as its chip does, and leaves any other as written", () => {
		assert.strictEqual(
			spokenOf(
				"Tell {{trigger.body.name}} about {{nodes.post.output.id}} {{nodes.gone.output}}",
				said,
			),
			"Tell name about Post › id {{nodes.gone.output}}",
		)
	})
})
