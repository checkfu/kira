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

	// SEEN live at the default sidebar width: with a column for the tools on hover, a title showed about
	// twelve characters and fewer while hovered. The title now takes two lines always, and the tools
	// float at the foot of the row, over its time, and take no room from it.
	it("float over the time at the foot of a side row, and take no column from its words", () => {
		const columns = style("rowSideTools")
		assert.notMatch(columns, /":hover"/u)
		assert.notMatch(columns, /":focus-within"/u)
		// a finger has no hover: its tools keep a column beside the words
		assert.match(columns, /"@media \(pointer: coarse\)": "28px minmax\(0, 1fr\) auto"/u)
		assert.match(style("sideOver"), /position: \{ default: "absolute"/u)
		assert.match(style("toolsSide"), /position: \{ default: "absolute"/u)
		assert.match(style("toolsSide"), /top: \{ default: "auto"/u)
		// the time keeps its room while it fades, so the words do not move under the pointer
		assert.notMatch(style("timeSide"), /ancestor/u)
	})

	it("let a side row's title wrap to a second line before it is cut", () => {
		assert.match(source, /\(item\.fixed === true \|\| side\) && styles\.titleAsks/u)
		assert.match(style("titleAsks"), /WebkitLineClamp: 2/u)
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
		assert.match(style("sideOver"), /gridColumn: \{[^}]*"@media \(pointer: coarse\)": "3"/u)
		assert.match(style("sideOver"), /gridRow: \{[^}]*"@media \(pointer: coarse\)": "1"/u)
	})
})
