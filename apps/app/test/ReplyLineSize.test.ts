import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN: under a message with replies, "1 reply · Last reply 2h ago" was set larger than the
// message's own words, so the note about the thread outweighed the thread.

const px = (source: string, name: string) =>
	Number.parseFloat(new RegExp(`\\t${name}: "([0-9.]+)px"`, "u").exec(source)?.[1] ?? "NaN")

describe("the line under a message that says how many replies it has", () => {
	it("is set in the small secondary size, smaller than a message's words", () => {
		const panel = readFileSync(new URL("../src/ThreadPanel.ts", import.meta.url), "utf8")
		const row = /\tthreadRow: \{[\s\S]*?\n\t\},/u.exec(panel)?.[0] ?? ""
		assert.match(row, /fontSize: font\.base,/u)
		const sizes = readFileSync(
			new URL("../src/ui/uicontext/components/tokens.stylex.ts", import.meta.url),
			"utf8",
		)
		assert.isBelow(px(sizes, "base"), px(sizes, "prose"))
	})
})
