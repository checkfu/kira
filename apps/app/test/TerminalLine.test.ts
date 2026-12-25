import type { ToPage } from "@kira/wire/Machine"
import { MAX_KEYS } from "@kira/wire/Machine"
import { assert, describe, it } from "vitest"
import { findNext, heard, inPieces, JOINING, LOST, waitBefore } from "../src/TerminalLine.ts"
import type { Standing } from "../src/TerminalLine.ts"

// What a page's terminal decides about its line, without a browser.

const after = (first: Standing, ...said: ReadonlyArray<ToPage>) => said.reduce(heard, first)._tag
const online = (is: boolean): ToPage => ({ _tag: "state", online: is })
const OPENED: ToPage = { _tag: "opened", bytes: 12 }

describe("a page's line to a shell", () => {
	it("is open only once its machine shows the shell, and no longer once the machine is away", () => {
		assert.strictEqual(after(JOINING, online(true)), "Joining")
		assert.strictEqual(after(JOINING, online(true), OPENED), "Open")
		assert.strictEqual(after(JOINING, online(true), OPENED, online(false)), "Away")
		assert.strictEqual(after(JOINING, OPENED, online(false), online(true)), "Joining")
		assert.strictEqual(after(LOST, online(true)), "Joining")
		assert.deepStrictEqual(heard(JOINING, { _tag: "ended", reason: "The shell ended." }), {
			_tag: "Ended",
			why: "The shell ended.",
		})
	})

	it("sends a long paste in pieces kira takes, whole and in order", () => {
		const paste = Uint8Array.from({ length: MAX_KEYS * 2 + 3 }, (_, at) => at % 251)
		const pieces = inPieces(paste)
		assert.deepStrictEqual(
			pieces.map(({ length }) => length),
			[MAX_KEYS, MAX_KEYS, 3],
		)
		assert.deepStrictEqual(
			pieces.flatMap((piece) => [...piece]),
			[...paste],
		)
		assert.deepStrictEqual(inPieces(new Uint8Array()), [])
	})

	it("dials again soon, then less and less often", () => {
		assert.deepStrictEqual([0, 1, 2, 9].map(waitBefore), [1000, 2000, 4000, 30_000])
	})
})

it("finds words up from the end, or down, and goes on from the other end", () => {
	const lines = ["Error one", "fine", "error two, ERROR three"]
	const last = findNext(lines, "error", null, "up")
	assert.deepStrictEqual(last, { line: 2, at: 11 })
	assert.deepStrictEqual(findNext(lines, "error", last, "up"), { line: 2, at: 0 })
	assert.deepStrictEqual(findNext(lines, "error", { line: 2, at: 0 }, "up"), { line: 0, at: 0 })
	assert.deepStrictEqual(findNext(lines, "error", { line: 0, at: 0 }, "up"), last)
	assert.deepStrictEqual(findNext(lines, "error", last, "down"), { line: 0, at: 0 })
	assert.strictEqual(findNext(lines, "nothing", null, "up"), null)
	assert.strictEqual(findNext(lines, "", null, "up"), null)
})
