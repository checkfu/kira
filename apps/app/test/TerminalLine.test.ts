import type { ToPage } from "@kira/wire/Machine"
import { MAX_KEYS } from "@kira/wire/Machine"
import { assert, describe, it } from "vitest"
import {
	keptToDraw,
	closed,
	fitsToPage,
	heard,
	keysToSend,
	MAX_REFUSALS,
	UNHEARD,
} from "../src/TerminalLine.ts"

// What a page's terminal decides about its line, without a browser: the
// element draws, and every rule it follows is in these functions.

const say = (words: ToPage) => JSON.stringify(words)
const typed = (text: string) => new TextEncoder().encode(text)

/** A line as it stands once Kira has said who the page is to it. */
const lineFor = (steer: boolean) =>
	heard(UNHEARD, say({ _tag: "state", online: true, steer })).state

describe("a page's line to a terminal", () => {
	it("draws what was kept of a terminal with lines ended as a terminal ends them", () => {
		assert.strictEqual(keptToDraw("one\ntwo\r\nthree"), "one\r\ntwo\r\nthree")
		assert.strictEqual(keptToDraw(""), "")
	})

	it("sends nothing typed before kira has said who may type", () => {
		assert.deepStrictEqual(keysToSend(UNHEARD, typed("ls\r")), [])
	})

	it("sends the owner's keys, and none of someone's who only watches", () => {
		assert.deepStrictEqual(keysToSend(lineFor(true), typed("ls\r")), [typed("ls\r")])
		assert.deepStrictEqual(keysToSend(lineFor(false), typed("ls\r")), [])
	})

	it("stops sending the moment kira says the person may no longer type", () => {
		const mine = lineFor(true)
		const after = heard(mine, say({ _tag: "state", online: true, steer: false })).state
		assert.deepStrictEqual(keysToSend(after, typed("x")), [])
	})

	it("cuts a long paste into pieces kira takes, losing none of it", () => {
		const paste = new Uint8Array(MAX_KEYS * 2 + 10).map((_, at) => at % 251)
		const pieces = keysToSend(lineFor(true), paste)
		assert.deepStrictEqual(
			pieces.map((piece) => piece.length),
			[MAX_KEYS, MAX_KEYS, 10],
		)
		assert.deepStrictEqual(Uint8Array.from(pieces.flatMap((piece) => [...piece])), paste)
	})

	it("draws a watcher's terminal at its owner's size, and leaves the owner's to the page", () => {
		const sized = say({ _tag: "sized", cols: 120, rows: 40 })
		assert.deepStrictEqual(heard(lineFor(false), sized).drawAt, { cols: 120, rows: 40 })
		assert.isNull(heard(lineFor(true), sized).drawAt)
		assert.isTrue(fitsToPage(lineFor(true)))
		assert.isFalse(fitsToPage(lineFor(false)))
		// while its machine is away there is nothing to match: the page fits it to itself
		assert.isTrue(fitsToPage(UNHEARD))
	})

	it("clears the screen when the machine comes back, and only then", () => {
		const up = say({ _tag: "state", online: true, steer: true })
		assert.isTrue(heard(UNHEARD, up).reset)
		assert.isFalse(heard(lineFor(true), up).reset)
	})

	it("keeps why a terminal ended, and changes nothing for words it cannot read", () => {
		const mine = lineFor(true)
		assert.strictEqual(heard(mine, say({ _tag: "ended", reason: "exited" })).state.ended, "exited")
		assert.strictEqual(heard(mine, "not words").state, mine)
		assert.strictEqual(heard(mine, '{"_tag":"state","online":"yes"}').state, mine)
	})

	it("dials again when its line closes, until kira has refused it too often", () => {
		let line = closed(lineFor(true), 0)
		assert.deepStrictEqual(line, {
			state: { online: false, steer: true, ended: null },
			refusals: 1,
			again: true,
		})
		while (line.again) {
			line = closed(line.state, line.refusals)
		}
		assert.strictEqual(line.refusals, MAX_REFUSALS + 1)
		assert.strictEqual(line.state.ended, "This session's terminal can't be opened any more.")
		// a line that may not be opened is not one to type into
		assert.deepStrictEqual(keysToSend(line.state, typed("x")), [])
	})

	it("leaves a line that ended alone", () => {
		const ended = heard(lineFor(true), say({ _tag: "ended", reason: "exited" })).state
		assert.deepStrictEqual(closed(ended, 0), { state: ended, refusals: 0, again: false })
	})
})
