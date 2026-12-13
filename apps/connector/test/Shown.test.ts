import { describe, expect, it } from "vitest"
import { shownEnd } from "../src/Shown.ts"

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
