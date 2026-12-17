import { describe, expect, it } from "vitest"
import { keptOf, shownEnd } from "../src/Shown.ts"

describe("the end of what a terminal showed", () => {
	it("is all of it when it is no more than is kept", () => {
		expect(shownEnd("one\ntwo\n", 100)).toBe("one\ntwo\n")
		expect(shownEnd("", 100)).toBe("")
	})

	it("is its last whole lines when there is more, never more bytes than are kept", () => {
		const text = ["first line", "second line", "third line", "fourth"].join("\n")
		const end = shownEnd(text, 20)
		expect(end).toBe("third line\nfourth")
		expect(new TextEncoder().encode(end).byteLength).toBeLessThanOrEqual(20)
	})

	it("counts bytes, not letters, and never cuts a letter in two", () => {
		// each é is two bytes
		const text = `${"é".repeat(10)}\n${"é".repeat(6)}`
		expect(shownEnd(text, 12)).toBe("é".repeat(6))
		// one line longer than all that is kept: its end, on a whole letter
		expect(shownEnd("é".repeat(10), 5)).toBe("éé")
	})

	it("is nothing when all a terminal showed is blank", () => {
		expect(shownEnd("  \n\n \n", 100)).toBe("")
	})
})

describe("what kira keeps of a reading", () => {
	it("is what was read when all of it was", () => {
		expect(keptOf({ text: "one\ntwo", complete: true, why: null })).toBe("one\ntwo")
		// a core that does not say whether it read all of it
		expect(keptOf({ text: "one\ntwo" })).toBe("one\ntwo")
	})

	it("says above it when only the screen was read, and why", () => {
		expect(keptOf({ text: "the screen", complete: false, why: "working" })).toBe(
			"[Only the screen: the lines above it cannot be read while its agent works.]\nthe screen",
		)
		expect(keptOf({ text: "the screen", complete: false, why: null })).toBe(
			"[Some of what it showed may be missing.]\nthe screen",
		)
	})

	it("counts that line towards what is kept, and leaves it out of a blank one", () => {
		const kept = keptOf({ text: "a line\n".repeat(100), complete: false, why: "working" }, 120)
		expect(new TextEncoder().encode(kept).byteLength).toBeLessThanOrEqual(120)
		expect(kept.startsWith("[Only the screen")).toBe(true)
		expect(keptOf({ text: " \n", complete: false, why: "working" })).toBe("")
	})
})
