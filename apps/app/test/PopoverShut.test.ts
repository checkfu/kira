import { readdirSync, readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser: on a phone the thread's Close could not be tapped. A channel's details
// popover, shut, lay unseen over it and took the tap. Its style said `display: "flex"` outright,
// which outranks the browser's own rule that a shut popover is not drawn (opacity made it unseen,
// nothing made it gone).
//
// So a style given to a popover sets `display` only for when it is open:
// `display: { default: null, ":popover-open": "flex" }`.

const ROOT = new URL("../src/", import.meta.url)

/** Every TypeScript file under src that is ours (the vendored kit styles its own), as a path from it. */
const files = (dir = ""): ReadonlyArray<string> =>
	readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory()
			? entry.name === "uicontext"
				? []
				: files(`${dir}${entry.name}/`)
			: entry.name.endsWith(".ts")
				? [`${dir}${entry.name}`]
				: [],
	)

/** The styles a file hands to a popover: `style: styles.name` inside a `Popover(h, {` call. */
const popoverStyles = (source: string): ReadonlyArray<string> =>
	[...source.matchAll(/\bPopover\(h, \{[\s\S]*?\bstyle: styles\.(\w+)/gu)].map((match) => match[1]!)

/** Whether the style `name` in `source` sets `display` to one value, open or shut. */
const alwaysDrawn = (source: string, name: string) => {
	const block =
		new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(source)?.[1] ?? ""
	return /^\t\tdisplay:\s*["'`]/mu.test(block)
}

describe("a style given to a popover", () => {
	it("sets display only for when the popover is open", () => {
		const wrong = files().flatMap((path) => {
			const source = readFileSync(new URL(path, ROOT), "utf8")
			return [...new Set(popoverStyles(source))].flatMap((name) =>
				alwaysDrawn(source, name) ? [`${path}: styles.${name}`] : [],
			)
		})
		assert.deepStrictEqual(
			wrong,
			[],
			`A display said outright keeps a shut popover laid out, unseen, over the page, where it takes taps. Write display: { default: null, ":popover-open": "flex" } in ${wrong.join(", ")}.`,
		)
	})

	it("finds the popovers it is meant to read", () => {
		// the matcher is proven on the file the fault was in: a guard that reads nothing passes
		const chat = readFileSync(new URL("ChatPage.ts", ROOT), "utf8")
		assert.deepStrictEqual([...new Set(popoverStyles(chat))], ["details"])
		assert.isTrue(
			alwaysDrawn(
				'const styles = stylex.create({\n\tdetails: {\n\t\tdisplay: "flex",\n\t},\n})',
				"details",
			),
		)
	})

	// SEEN at 390: the emoji picker, opened from a button mid-row, ran off the page's edge. It was
	// wider than the room on either side of its button, and those were the only places it tried
	it("is held to the page's edge when neither side of its button has room", () => {
		const kit = readFileSync(new URL("ui/uicontext/components/Popover.ts", ROOT), "utf8")
		assert.match(
			kit,
			/^\t\tpositionTryFallbacks: `flip-block, flip-inline, \$\{pinned\}, flip-block \$\{pinned\}`,$/mu,
		)
	})
})
