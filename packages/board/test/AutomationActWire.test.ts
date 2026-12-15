import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	ACT_BOUNDARY_LENGTH,
	bodyFits,
	bodyOf,
	filledInput,
	piecesOf,
	templatedIn,
} from "../src/AutomationActWire.ts"

// What an act step's request carries is only the values filled in at run time, framed by a boundary
// made new each time the automation is sent: a value is only ever a value.

const BOUNDARY = "0123456789abcdef0123456789abcdef"
const INPUT = {
	title: "Re: {{trigger.body.title}}",
	description: "{{trigger.body.text}}",
	labels: ["fixed", "{{trigger.body.label}}"],
	status: "todo",
}

describe("the values an act step takes in", () => {
	it("are one piece for each string that holds a template, in the order they are read", () => {
		assert.deepStrictEqual(templatedIn(INPUT), [
			"Re: {{trigger.body.title}}",
			"{{trigger.body.text}}",
			"{{trigger.body.label}}",
		])
		assert.deepStrictEqual(templatedIn({ none: "here", n: 3, ok: true, no: null }), [])
	})

	it("come back as they were sent, whatever they hold: quotes, braces, newlines, even an empty value", () => {
		const sent = ['Re: say "hi", {x}', "line one\nline two\n", ""]
		const body = bodyOf(BOUNDARY, sent)
		assert.deepStrictEqual(piecesOf(body), sent)
		assert.deepStrictEqual(filledInput(INPUT, sent), {
			title: 'Re: say "hi", {x}',
			description: "line one\nline two\n",
			labels: ["fixed", ""],
			status: "todo",
		})
	})

	it("cannot add a field or change one: a value that tries is only that value", () => {
		const trick = 'x","project":"Other","status":"done'
		const filled = filledInput(INPUT, [trick, "b", "c"])
		assert.deepStrictEqual(Object.keys(filled as object), [
			"title",
			"description",
			"labels",
			"status",
		])
		assert.strictEqual((filled as { title: string }).title, trick)
		assert.strictEqual((filled as { status: string }).status, "todo")
	})

	it("cannot end its piece early with a guess at the boundary", () => {
		const guess = "ffffffffffffffffffffffffffffffff"
		const body = bodyOf(BOUNDARY, [`one\n${guess}\ntwo`, "b", "c"])
		// the guess is no boundary of this body: the pieces are still three, the first holding it whole
		assert.deepStrictEqual(piecesOf(body), [`one\n${guess}\ntwo`, "b", "c"])
		// a value that holds the real boundary breaks the count, and is refused
		const broken = bodyOf(BOUNDARY, [`one\n${BOUNDARY}\ntwo`, "b", "c"])
		const pieces = piecesOf(broken)
		assert.isUndefined(pieces === undefined ? undefined : filledInput(INPUT, pieces))
	})

	it("are refused when their count is not the version's, or the body is not framed", () => {
		assert.isUndefined(filledInput(INPUT, ["a", "b"]))
		assert.isUndefined(filledInput(INPUT, ["a", "b", "c", "d"]))
		assert.isUndefined(piecesOf("not framed\na\nnot framed"))
		assert.isUndefined(piecesOf(`${BOUNDARY}\nno end`))
	})

	it("fit in the four kilobytes the agent service takes only while the fixed words are short", () => {
		assert.isTrue(bodyFits(["{{trigger.body.x}}"], 32))
		assert.isFalse(bodyFits(["{{trigger.body.x}}".repeat(300)], 32))
	})

	it("are measured with the boundary the runner will make, not the placeholder", () => {
		// 4040 characters fit beside a 19-long boundary and not beside the real 32
		const text = `{{${"x".repeat(4036)}}}`
		assert.isTrue(bodyFits([text], 19))
		assert.isFalse(bodyFits([text], ACT_BOUNDARY_LENGTH))
		assert.strictEqual(ACT_BOUNDARY_LENGTH, 32)
	})
})
