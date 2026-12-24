import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { BOOT_SCRIPT } from "@kira/board/ScreensDoor"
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
		assert.match(page, /<button type="button">Reload<\/button>/u)
	})

	it("tells a screen reader only what needs doing: the app names the page once it is there", () => {
		assert.match(page, /<div aria-hidden="true">kira<\/div>/u)
		assert.match(page, /class="boot-line" aria-hidden="true"/u)
		assert.match(page, /class="boot-stopped" role="alert"/u)
	})
})

// SEEN on a fresh stage and live right after a deploy: the app's files not yet served everywhere,
// and a person who opened the link the moment it was printed was told kira could not be loaded.
/** A press, as far as the script asks: what it was on. */
interface Pressed {
	readonly target: { readonly closest: (part: string) => object | null }
}

describe("when the app's files do not come at once", () => {
	const script = /<script>([\s\S]*?)<\/script>/u.exec(page)?.[1] ?? ""

	it("is the one inline script the page may run, by its hash", () => {
		assert.strictEqual(page.split("<script>").length, 2)
		assert.notMatch(page, /\son\w+=/u)
		assert.strictEqual(
			`sha256-${createHash("sha256").update(script).digest("base64")}`,
			BOOT_SCRIPT,
		)
	})

	/** The page's own inline script, run against a stand-in window: what it does as errors come. */
	const boot = (placeholder: boolean, tried = 0) => {
		const dataset: Record<string, string> = {}
		const kept = new Map<string, string>(tried === 0 ? [] : [["kira-boot-tries", String(tried)]])
		const listeners = new Map<string, (event: Pressed) => void>()
		const later: Array<() => void> = []
		let reloads = 0
		runInNewContext(script, {
			document: {
				documentElement: { dataset },
				querySelector: () => (placeholder ? {} : null),
			},
			localStorage: { getItem: () => null },
			sessionStorage: {
				getItem: (key: string) => kept.get(key) ?? null,
				setItem: (key: string, value: string) => void kept.set(key, value),
			},
			addEventListener: (type: string, listener: (event: Pressed) => void) =>
				void listeners.set(type, listener),
			setTimeout: (run: () => void) => void later.push(run),
			location: { reload: () => void (reloads += 1) },
		})
		return {
			dataset,
			fail: () => listeners.get("error")?.({ target: { closest: () => null } }),
			press: (on: string) =>
				listeners.get("click")?.({ target: { closest: (part) => (part === on ? {} : null) } }),
			passTime: () => later.splice(0).forEach((run) => run()),
			reloads: () => reloads,
		}
	}

	it("says it is starting and tries again by itself, before it says it could not load", () => {
		const first = boot(true)
		first.fail()
		first.fail()
		assert.strictEqual(first.dataset["boot"], "retrying")
		first.passTime()
		// one failure after another in one load is one try, not two
		assert.strictEqual(first.reloads(), 1)
		assert.include(page, "kira is starting")
		assert.match(page, /:root\[data-boot="retrying"\] \.boot-retrying \{\s*display: block;/u)
	})

	it("stops and offers Reload once it has tried three times", () => {
		const last = boot(true, 3)
		last.fail()
		assert.strictEqual(last.dataset["boot"], "stopped")
		last.passTime()
		assert.strictEqual(last.reloads(), 0)
	})

	it("loads again as Reload is pressed, and as nothing else is", () => {
		const last = boot(true, 3)
		last.press("a")
		assert.strictEqual(last.reloads(), 0)
		last.press(".boot-stopped button")
		assert.strictEqual(last.reloads(), 1)
	})

	it("leaves a running app alone: an error after it started is no reason to reload the page", () => {
		const running = boot(false)
		running.fail()
		running.passTime()
		assert.isUndefined(running.dataset["boot"])
		assert.strictEqual(running.reloads(), 0)
	})

	it("forgets its tries once the app has started", () => {
		assert.include(entry, 'sessionStorage.removeItem("kira-boot-tries")')
	})
})
