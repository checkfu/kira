import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser: the round buttons at the end of an issue's, a project's and a doc's bar were
// two looks in one row. Star, follow and copy link wore a ring at rest; the More menu beside them
// was ghost. One look for all: ghost, no ring at rest, the focus ring only on keyboard focus.

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")

/** The style `name` in a file's `stylex.create`, as written over lines of its own. */
const style = (file: string, name: string) =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(file)?.[1] ?? ""

describe("a record bar's round buttons", () => {
	const button = style(source("RecordPage.ts"), "iconButton")

	it("star, follow, copy and archive have no ring at rest", () => {
		assert.notEqual(button, "")
		assert.notInclude(button, "borderColor")
		assert.match(button, /borderWidth: 0,/u)
	})

	it("keep the focus ring for keyboard focus", () => {
		assert.match(button, /":focus-visible": `2px solid \$\{color\.focusRing\}`/u)
	})

	// every record bar's copy button, round or saying Copy link in words: a doc's, a table's
	for (const path of ["doc/Body.ts", "TablePage.ts"]) {
		it(`the copy link in ${path} is ghost too, as the bar's other buttons`, () => {
			// each call to its own closing line
			const calls = [...source(path).matchAll(/CopyButton\(h, \{[\s\S]*?^\t*\}\)/gmu)]
			assert.isNotEmpty(calls)
			for (const [call] of calls) {
				assert.include(call, 'emphasis: "ghost"', call)
			}
		})
	}

	// SEEN at desktop width: on an issue's, a table's, a channel's and a doc's bar the More button
	// was 24px while Star and Copy link beside it were 28px. The bar's round buttons are 28px
	// (iconButton above); a menu button the "md" size is the same 28px, and 44px under a finger
	for (const path of ["RecordMore.ts", "doc/Body.ts"]) {
		it(`the More menu in ${path} is the size of the round buttons beside it`, () => {
			assert.match(button, /width: 28,\n\t\theight: 28,/u)
			const calls = [...source(path).matchAll(/Menu\(h, \{\n(\t*)key: "more",[\s\S]*?^\1\},?$/gmu)]
			assert.isNotEmpty(calls)
			for (const [call] of calls) {
				assert.include(call, 'size: "md"', call)
			}
		})
	}
})
