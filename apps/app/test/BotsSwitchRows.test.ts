import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser: on a bot's page each switch sat beside its own label ("Pause", "Trust",
// sharing), where Settings puts what a row is at the left, what it means under that, and the
// switch at the row's end. And making a bot, the picked look was marked with a ring of the text's
// color, read as a focus ring that was not the app's.
//
// So a bot's switches are Settings' rows, and the picked look is filled as the emoji picker's
// chosen one is, the focus ring left for focus.

const source = (path: string) =>
	readFileSync(new URL(`../src/bots/${path}`, import.meta.url), "utf8")

/** The style `name` in a file's `stylex.create`, as written: on lines of its own, or on one. */
const style = (file: string, name: string) =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(file)?.[1] ??
	new RegExp(`^\\t${name}: \\{(.*)\\},?$`, "mu").exec(file)?.[1] ??
	""

describe("the switches in a bot's settings", () => {
	for (const path of ["Choices.ts", "BotSettings.ts"]) {
		it(`are Settings' rows, with no label beside the switch, in ${path}`, () => {
			const file = source(path)
			assert.include(file, 'from "../settings/parts.ts"')
			assert.match(file, /\brow\(\s*h,/u)
			// a switch given `label` draws it beside itself; in a row it is named with `ariaLabel`
			for (const call of file.matchAll(/\bSwitch\(h, \{[\s\S]*?\}\)/gu)) {
				assert.notMatch(call[0], /\blabel:/u, call[0])
				assert.match(call[0], /\bariaLabel:/u, call[0])
			}
		})
	}
})

describe("the picked look, making a bot", () => {
	const file = source("Face.ts")

	it("is filled with the selected color, not ringed", () => {
		const picked = style(file, "markPicked")
		assert.include(picked, "color.selected")
		assert.notInclude(picked, "borderColor")
	})

	it("leaves the focus ring to focus", () => {
		assert.include(style(file, "mark"), "${color.focusRing}")
	})
})
