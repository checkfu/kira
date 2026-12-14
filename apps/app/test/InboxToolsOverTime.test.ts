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
		assert.match(time, /opacity: \{[\s\S]*?when\.ancestor\(":hover"\)[\s\S]*?: 0 \}/u)
		// and for those same two, nothing to press
		const pointer = /pointerEvents: \{([\s\S]*?)^\t\t\},/mu.exec(time)?.[1] ?? ""
		assert.match(pointer, /when\.ancestor\(":hover"\)\]: \{[^}]*"none" \}/u)
		assert.match(pointer, /when\.ancestor\(":focus-within"\)\]: "none"/u)
	})

	it("reads the styles it is meant to read", () => {
		// a guard that reads nothing passes: both styles are found, with something in them
		assert.isAbove(style("tools").length, 100)
		assert.isAbove(style("time").length, 100)
	})
})
