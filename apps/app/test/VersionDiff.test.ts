import { assert, describe, it } from "vitest"
import { compared, countsOf } from "../src/doc/VersionDiff.ts"

// An earlier version of a doc against the text now, block by block.

const shape = (then: string, now: string) =>
	compared(then, now).map((run) => [run.kind, run.blocks] as const)

describe("comparing a version with the text now", () => {
	it("the same text is one run, and an empty one is none", () => {
		assert.deepStrictEqual(shape("One.\n\nTwo.\n", "One.\n\nTwo.\n"), [["same", ["One.", "Two."]]])
		assert.deepStrictEqual(shape("", ""), [])
		// blank lines between blocks say nothing
		assert.deepStrictEqual(shape("One.\n\n\n\nTwo.", "One.\n\nTwo.\n"), [
			["same", ["One.", "Two."]],
		])
	})

	it("says what only the version has and what only the text now has, in reading order", () => {
		const then = "# Plan\n\nOne.\n\nTwo.\n\nThree.\n"
		const now = "# Plan\n\nOne, retyped.\n\nTwo.\n\nThree.\n\nFour.\n"
		const runs = compared(then, now)
		assert.deepStrictEqual(
			runs.map((run) => [run.kind, run.blocks]),
			[
				["same", ["# Plan"]],
				["then", ["One."]],
				["now", ["One, retyped."]],
				["same", ["Two.", "Three."]],
				["now", ["Four."]],
			],
		)
		assert.deepStrictEqual(countsOf(runs), { then: 1, now: 2 })
	})

	it("a block that moved is out of one place and in at another; the rest is the same", () => {
		assert.deepStrictEqual(shape("A\n\nB\n\nC\n\nD\n", "B\n\nC\n\nA\n\nD\n"), [
			["then", ["A"]],
			["same", ["B", "C"]],
			["now", ["A"]],
			["same", ["D"]],
		])
	})

	it("all of a version against nothing, and nothing against all of the text", () => {
		assert.deepStrictEqual(shape("One.\n\nTwo.\n", ""), [["then", ["One.", "Two."]]])
		assert.deepStrictEqual(shape("", "One.\n"), [["now", ["One."]]])
	})
})
