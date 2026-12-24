import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import {
	colorsOf,
	cssOf,
	hardToRead,
	isDark,
	READY,
	readable,
	SURFACES,
	themeIn,
	themeOf,
	themeText,
} from "../src/OwnTheme.ts"
import { WithOwnTheme } from "../src/OwnThemeHere.ts"
import { Appearance } from "../src/settings/Appearance.ts"
import { contrastRatio } from "../src/ui/uicontext/components/contrast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

const INKS = [
	"muted",
	"faint",
	"danger",
	"warning",
	"caution",
	"info",
	"success",
	"done",
	"neutral",
	"agent",
] as const

/** Backgrounds from black to white by every hue: what a person may pick, the awkward middling ones too. */
const BACKGROUNDS = ["00", "33", "66", "77", "99", "cc", "ff"].flatMap((r, _, all) =>
	all.flatMap((g) => all.map((b) => `#${r}${g}${b}`)),
)

/** What is under its least contrast in a theme, in words. */
const poorIn = (background: string) => {
	const { accent, accentFg, code, color, focusRing, syntax } = colorsOf({
		background,
		text: "#808080",
		accent: "#c04080",
	})
	const poor: Array<string> = []
	const check = (name: string, ink: string, grounds: ReadonlyArray<string>, least: number) => {
		for (const ground of grounds) {
			const ratio = contrastRatio(ink, ground)
			if (ratio < least) {
				poor.push(`${name} ${ink} on ${ground} of ${background}: ${ratio.toFixed(2)}`)
			}
		}
	}
	const grounds = SURFACES.map((name) => color[name])
	for (const name of INKS) {
		check(name, color[name], grounds, 4.5)
	}
	check("the text on the accent", accentFg, [accent, color.accentDeep], 4.5)
	check("a control's edge", color.controlLine, grounds, 3)
	check("the focus ring", focusRing, grounds, 3)
	return { poor, code, syntax, check }
}

describe("a theme worked out from three colors", () => {
	it("reads on every surface, whatever the background is", () => {
		assert.deepStrictEqual(
			BACKGROUNDS.flatMap((each) => poorIn(each).poor),
			[],
		)
	})

	it("passes, ready-made, the checks the app's own colors pass, code in a diff among them", () => {
		for (const each of READY) {
			assert.deepStrictEqual(hardToRead(each), [], each.name)
			assert.deepStrictEqual(themeOf(each).issues, [], each.name)
			const { check, code, poor, syntax } = poorIn(each.background)
			for (const [kind, ink] of Object.entries(syntax)) {
				check(kind, ink, code, 4.5)
			}
			assert.deepStrictEqual(poor, [], each.name)
		}
	})

	it("says which picked color is hard to read, and moves only that one until it is not", () => {
		const picked = { background: "#101418", text: "#3a3f45", accent: "#8fb0ff" }
		assert.deepStrictEqual(
			hardToRead(picked).map(({ which }) => which),
			["text"],
		)
		const better = readable(picked)
		assert.deepStrictEqual(hardToRead(better), [])
		assert.deepStrictEqual({ ...better, text: "" }, { ...picked, text: "" })
		assert.deepStrictEqual(
			BACKGROUNDS.flatMap((background) => hardToRead(readable({ ...picked, background }))),
			[],
		)
	})

	it("is light or dark by its background, over the device's and the app's own", () => {
		assert.isTrue(isDark("#101418"))
		assert.isFalse(isDark("#f8f3e7"))
		const css = cssOf({ background: "#101418", text: "#e6edf3", accent: "#8fb0ff" })
		assert.include(css, "color-scheme:dark!important")
		assert.include(css, "body{background:#101418!important}")
	})

	it("is copied as text and read back, and out of a longer message", () => {
		const theme = { background: "#101418", text: "#e6edf3", accent: "#8fb0ff" }
		assert.strictEqual(themeText(theme), "background #101418, text #e6edf3, accent #8fb0ff")
		assert.deepStrictEqual(themeIn(themeText(theme)), theme)
		assert.deepStrictEqual(
			themeIn("try this:\nAccent: #8FB0FF\nText: #E6EDF3\nBackground: #101418\n"),
			theme,
		)
		assert.isNull(themeIn("background #101418, text #e6edf3"))
		assert.isNull(themeIn("background #101418, text red, accent url(https://example.com)"))
	})
})

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						WithOwnTheme(h, { key: "own-theme", view: () => Appearance(h, { key: "appearance" }) }),
				}),
		}),
})

const button = (name: string) => HtmlLocator.role("button", { name })

describe("Appearance, with colors of a person's own", () => {
	// the page's own pick of light or dark, as ChangeScheme sets it
	const root = {
		dataset: {} satisfies Record<string, string>,
		setAttribute: () => undefined,
		removeAttribute: () => undefined,
	}
	beforeEach(() => {
		vi.stubGlobal("document", { documentElement: root })
		vi.stubGlobal("requestAnimationFrame", (then: () => void) => then())
	})
	afterEach(() => vi.unstubAllGlobals())

	it("puts on ready-made ones, takes a pasted theme, and goes back to the app's own", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Your colors")).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "Yours" }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.preferences.of(BEA).theme, {
				on: true,
				background: "#fafafa",
				text: "#18181b",
				accent: "#1d56d8",
			})
			yield* page.click(button("Forest"))
			yield* TestHost.settle
			yield* page.expect(button("Pick the background color, #0f1a15")).toExist()

			yield* page.type(
				HtmlLocator.label("Paste a theme"),
				"background #101418, text #3a3f45, accent #8fb0ff",
			)
			yield* TestHost.settle
			yield* page.expect(button("Pick the text color, #3a3f45")).toExist()
			yield* page.expect(button("Make it readable")).toExist()
			yield* page.click(button("Make it readable"))
			yield* TestHost.settle
			yield* page.expect(button("Make it readable")).toBeAbsent()

			yield* page.click(HtmlLocator.role("radio", { name: "Dark" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Your colors")).toBeAbsent()
			const kept = board.preferences.of(BEA).theme
			assert.strictEqual(kept?.on, false)
			assert.strictEqual(kept?.background, "#101418")
			assert.deepStrictEqual(root.dataset, { scheme: "dark" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
