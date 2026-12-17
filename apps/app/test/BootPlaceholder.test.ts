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
		assert.match(page, /<div id="app">\s*<div class="boot">/u)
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

	it("shows it is getting on: a line after a second, words after ten", () => {
		assert.match(
			page,
			/\.boot-line \{[^}]*visibility: hidden;[^}]*animation: boot-show 0s 1s forwards;/u,
		)
		assert.match(
			page,
			/\.boot-slow \{[^}]*visibility: hidden;[^}]*animation: boot-show 0s 10s forwards;/u,
		)
		assert.include(page, "Still loading.")
	})

	it("offers Reload when the app's code can't be fetched, from a listener the files come after", () => {
		// the build writes the app's own tags anew, so the listener is the page's and not on the tag
		const listens = page.indexOf('addEventListener(\n\t\t\t\t"error"')
		assert.isAbove(listens, -1)
		assert.isBelow(listens, page.indexOf('src="/src/entry.ts"'))
		assert.include(page, 'document.documentElement.dataset.boot = "stopped"')
		assert.match(page, /:root\[data-boot="stopped"\] \.boot-stopped \{\s*display: grid;/u)
		assert.match(page, /<button type="button" onclick="location\.reload\(\)">Reload<\/button>/u)
	})

	it("tells a screen reader only what needs doing: the app names the page once it is there", () => {
		assert.match(page, /<div aria-hidden="true">kira<\/div>/u)
		assert.match(page, /class="boot-line" aria-hidden="true"/u)
		assert.match(page, /class="boot-stopped" role="alert"/u)
	})
})
