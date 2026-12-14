import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// REPORTED, not seen here: hovering a message that follows another by the same person showed
// "1:18" for 11:18, its first figure cut off. That message has its time where the avatar would
// be, in a column as wide as the avatar (20px), aligned to the column's end so it sits by the
// words. "11:18" at 10px is wider than 20px, and an end-aligned box that overflows spills out of
// its start: past the left edge of the scrolling list of messages, which cuts off what is there.
//
// So: what does not fit spills toward the words, never out of the start ("safe" alignment); the
// figures are the font's own, narrower than tabular ones, since one time shows at a time; and the
// column stays the avatar's width, so the words start where a head message's words do.

const source = readFileSync(new URL("../src/thread/MessageView.ts", import.meta.url), "utf8")

/** The body of the style `name` in the message's styles. */
const style = (name: string): string =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(source)?.[1] ?? ""

describe("the time beside a message that follows its author's last one", () => {
	it("spills toward the words when it is wider than its column, never out of its start", () => {
		// a line of text overflows at its end only; a flex row packed to its end overflows at its start
		assert.match(style("gutter"), /^\t\tdisplay: "block",$/mu)
		assert.match(style("gutter"), /^\t\ttextAlign: "end",$/mu)
		assert.notMatch(style("gutter"), /justifyContent/u)
		assert.match(style("gutter"), /^\t\twhiteSpace: "nowrap",$/mu)
	})

	it("is set in the font's own figures, which are narrower than tabular ones", () => {
		assert.notMatch(style("gutter"), /tabular-nums/u)
	})

	it("keeps the avatar's column, so the words do not move", () => {
		const column = /^\t\tinlineSize: (\d+),$/mu.exec(style("gutter"))?.[1]
		const avatar = /Avatar\(h, \{ id: message\.author, name: author \}, (\d+)\)/u.exec(source)?.[1]
		assert.isDefined(column)
		assert.strictEqual(column, avatar)
	})

	it("reads the style it is meant to read", () => {
		// a guard that reads nothing passes: the style is found, with something in it
		assert.isAbove(style("gutter").length, 100)
	})
})
