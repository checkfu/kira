import { assert, describe, it } from "vitest"
import { SECTIONS } from "../src/Sections.ts"
import { iconPaths } from "../src/ui/uicontext/components/icons/paths.ts"

/** The icon of the section with this id. */
const iconOf = (id: string) => SECTIONS.find((section) => section.id === id)?.icon

describe("the rail's icons", () => {
	it("gives each section a mark of its own, and Designs a palette (KIR-271)", () => {
		const icons = SECTIONS.map((section) => section.icon)
		assert.strictEqual(new Set(icons).size, icons.length)
		assert.strictEqual(iconOf("designs"), "palette")
		// KIR-269 and KIR-270: the inbox is a tray, docs are a page
		assert.strictEqual(iconOf("inbox"), "inbox")
		assert.strictEqual(iconOf("docs"), "doc")
	})

	it("draws every mark a section names, from path data", () => {
		for (const { icon } of SECTIONS) {
			if (icon !== "home") {
				assert.isAbove(iconPaths[icon].length, 0)
			}
		}
	})
})
