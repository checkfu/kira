import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// index.html paints the app's background and its name before the bundle has loaded, so a cold
// load (and the reload after joining) is never a white page. Mounting adds to #app and does not
// empty it, so the entry removes the placeholder itself, by the selector this test holds it to.

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8")
const tokens = readFileSync(
	new URL("../src/ui/uicontext/components/tokens.stylex.ts", import.meta.url),
	"utf8",
)
const entry = readFileSync(new URL("../src/entry.ts", import.meta.url), "utf8")
const token = (name: string) => new RegExp(`\\t${name}: "([^"]+)"`, "u").exec(tokens)?.[1]

describe("what a cold load shows before the app", () => {
	it("is #app's one child, and the entry removes exactly that before it starts the app", () => {
		assert.match(page, /<div id="app"><div class="boot"[^>]*>Kira<\/div><\/div>/u)
		assert.strictEqual(page.split('class="boot"').length - 1, 1)
		const remove = entry.indexOf('document.querySelector("#app > .boot")?.remove()')
		assert.isAbove(remove, -1)
		assert.isBelow(remove, entry.indexOf("app.run("))
	})

	it("is drawn in the theme's own background and quiet text colour, in both schemes", () => {
		const app = token("app")
		const muted = token("muted")
		assert.isDefined(app)
		assert.isDefined(muted)
		assert.include(page, `background: ${app}`)
		assert.include(page, `color: ${muted}`)
	})

	it("says nothing to a screen reader: the app names the page once it is there", () => {
		assert.match(page, /class="boot" aria-hidden="true"/u)
	})
})
