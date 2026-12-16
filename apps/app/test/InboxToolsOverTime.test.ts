import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser at 1280 with a mouse: pressing Done on a hovered notice did nothing. The
// row's time fades out by opacity while the tools show in its place. An element with opacity
// under 1 is a layer of its own, and the time comes after the tools in the row, so the unseen
// time lay over the tools and took their clicks. Keys worked, which is why scenes never saw it:
// a scene presses the button itself, not the point on the screen.
//
// So two things hold, and each alone is enough: the tools are raised above the time, and the
// time, while faded, is not there to press.

const source = readFileSync(
	new URL("../src/ui/uicontext/components/Inbox.ts", import.meta.url),
	"utf8",
)

/** The body of the style `name` in the kit's inbox. */
const style = (name: string): string =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(source)?.[1] ?? ""

describe("an inbox row's tools, shown in place of its time", () => {
	it("are raised above the time they cover", () => {
		assert.match(style("tools"), /^\t\tposition: \{ default: "absolute"/mu)
		assert.match(style("tools"), /^\t\tzIndex: 1,$/mu)
	})

	it("and the time, while faded, cannot be pressed", () => {
		const time = style("time")
		// faded on hover and while the row holds focus
		assert.match(time, /opacity: \{[\s\S]*?when\.ancestor\(":hover", inboxRow\)[\s\S]*?: 0,?\s*\}/u)
		// and for those same two, nothing to press
		const pointer = /pointerEvents: \{([\s\S]*?)^\t\t\},/mu.exec(time)?.[1] ?? ""
		assert.match(pointer, /when\.ancestor\(":hover", inboxRow\)\]: \{[^}]*"none",?\s*\}/u)
		assert.match(pointer, /when\.ancestor\(":focus-within", inboxRow\)\]: "none"/u)
	})

	// SEEN in the side column: the pointer over one row showed every row's tools. The frame's sidebar
	// carries the default marker too, and the pointer was in it.
	it("answer to their own row, not to whatever holds the list", () => {
		assert.notInclude(source, "defaultMarker")
		assert.notMatch(source, /when\.ancestor\("[^"]+"\)/u)
	})

	// SEEN in the side column: the tools lay over the end of the title and of the line under it, on
	// the row under the pointer and on the one that takes focus after a Done
	it("stand beside a side row's words, not over them", () => {
		// the row makes a column for them, and they come into it, for a pointer and for focus alike
		assert.match(style("rowSideTools"), /":hover": \{[^}]*"28px minmax\(0, 1fr\) auto",?\s*\}/u)
		assert.match(style("rowSideTools"), /":focus-within": "28px minmax\(0, 1fr\) auto"/u)
		for (const [name, shown] of [
			["sideOver", "relative"],
			["toolsSide", "static"],
		] as const) {
			const position = /position: \{([\s\S]*?)^\t\t\},/mu.exec(style(name))?.[1] ?? ""
			assert.match(
				position,
				new RegExp(`ancestor\\(":hover", inboxRow\\)\\]: \\{[^}]*"${shown}",?\\s*\\}`, "u"),
			)
			assert.match(position, new RegExp(`":focus-within", inboxRow\\)\\]: "${shown}"`, "u"))
		}
	})

	it("reads the styles it is meant to read", () => {
		// a guard that reads nothing passes: both styles are found, with something in them
		assert.isAbove(style("tools").length, 100)
		assert.isAbove(style("time").length, 100)
	})

	// SEEN at 390 on a phone: each notice had a line of its own under it for Done. A finger has no
	// hover to bring the tools, but the place they take is the same one a pointer's gets: beside the words
	it("on a touch screen take that place always, not a row of their own", () => {
		assert.match(style("rowSide"), /"@media \(pointer: coarse\)": "28px minmax\(0, 1fr\) auto"/u)
		assert.match(
			style("rowSideTools"),
			/"@media \(pointer: coarse\)": "28px minmax\(0, 1fr\) auto"/u,
		)
		const column = /gridColumn: \{([\s\S]*?)^\t\t\},/mu.exec(style("sideOver"))?.[1] ?? ""
		const row = /gridRow: \{([\s\S]*?)^\t\t\},/mu.exec(style("sideOver"))?.[1] ?? ""
		assert.match(column, /"@media \(pointer: coarse\)": "3"/u)
		assert.match(row, /"@media \(pointer: coarse\)": "1"/u)
	})
})
