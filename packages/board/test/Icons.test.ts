import { assert, describe, it } from "vitest"
import { drawingSrc, fromHtml } from "../src/CanvasHtml.ts"
import { asksForIcons, findIcons, iconOf, iconsIn, iconSwapped, withIcons } from "../src/Icons.ts"
import { ICON_SET } from "../src/IconSet.ts"

const ICONS = iconsIn(ICON_SET)
const named = (name: string) => {
	const icon = ICONS.find((each) => each.name === name)
	if (icon === undefined) {
		throw new Error(name)
	}
	return icon
}
const found = (text: string) => findIcons(ICONS, text).map((icon) => icon.name)

describe("the icons a design offers", () => {
	it("are found by name first, then by how a name starts, then by what is in it, then by a word", () => {
		const few = iconsIn(
			["up|arrow|", "big-arrow||", "arrow-up||", "arrow||", "x|quarrow|"].join("\n"),
		)
		assert.deepStrictEqual(
			findIcons(few, "Arrow").map((icon) => icon.name),
			["arrow", "arrow-up", "big-arrow", "up"],
		)
		assert.isAbove(found("arrow").length, 100)
		assert.isTrue(found("arrow")[0]?.startsWith("arrow"))
		assert.strictEqual(found("arrow up")[0], "arrow-up")
		assert.include(found("delete"), "trash")
		assert.lengthOf(found("nothingisnamedso"), 0)
		assert.lengthOf(found(" "), ICONS.length)
	})

	it("hold only shapes that take their line's color", () => {
		for (const { name, shapes } of ICONS) {
			assert.match(name, /^[a-z0-9-]+$/u)
			assert.match(
				shapes,
				/^(?:<(?:path|circle|rect|line|polyline|polygon|ellipse) [^<>]*\/>)+$/u,
				name,
			)
			assert.notMatch(shapes, /fill|stroke|style|href|on\w+=/iu, name)
		}
	})

	it("are drawn where an empty svg names one, in the look and the size it asks for", () => {
		const html = withIcons(
			'<div style="width: 90px; display: flex"><svg data-icon="bell"></svg><svg data-icon="lucide/Star" width="16" height="16" stroke="var(--color-ink)" data-name="Rating" /></div>',
			ICONS,
		)
		const read = fromHtml(html)
		assert.isNotString(read)
		const [bell, star] = typeof read === "string" ? [] : (read.layers[0]?.inside ?? [])
		assert.deepStrictEqual(typeof read === "string" ? [] : read.left, [])
		assert.strictEqual(bell?.name, "bell")
		assert.deepStrictEqual(Object.fromEntries(bell?.styles ?? []), {
			width: "24px",
			height: "24px",
		})
		assert.strictEqual(iconOf(bell?.content ?? ""), "bell")
		assert.include(bell?.content, named("bell").shapes)
		assert.include(bell?.content, 'stroke="currentColor"')
		assert.strictEqual(star?.name, "Rating")
		assert.strictEqual(star?.styles.get("width"), "16px")
		assert.include(star?.content, 'stroke="var(--color-ink)"')
		assert.notInclude(star?.content, "currentColor")
	})

	it("leave a name that is none's out, and say so", () => {
		const html = withIcons('<svg data-icon="no-such-icon"></svg>', ICONS)
		const read = fromHtml(html)
		assert.isNotString(read)
		if (typeof read !== "string") {
			assert.lengthOf(read.layers, 0)
			assert.deepStrictEqual(read.left, ["the icon no-such-icon, which there is none of"])
		}
	})

	it("are only needed for HTML that names one: a drawing of an icon is one already", () => {
		assert.isTrue(asksForIcons('<p>Hi</p><svg data-icon="bell"/>'))
		assert.isFalse(asksForIcons('<svg viewBox="0 0 1 1"></svg>'))
		const drawn = withIcons('<svg data-icon="bell"></svg>', ICONS)
		assert.isFalse(asksForIcons(drawn))
		assert.strictEqual(withIcons(drawn, ICONS), drawn)
	})

	it("are swapped for each other, the look staying as it was", () => {
		const bell = withIcons('<svg data-icon="bell" stroke="#ff0000" stroke-width="1"></svg>', ICONS)
		const star = iconSwapped(bell, named("star"))
		assert.strictEqual(iconOf(star), "star")
		assert.include(star, 'stroke="#ff0000"')
		assert.include(star, 'stroke-width="1"')
		assert.include(star, named("star").shapes)
		assert.notInclude(star, named("bell").shapes)
	})

	it("keep the new icon name or a custom name when the swapped drawing is imported again", () => {
		for (const [attribute, expected] of [
			["", "star"],
			[' data-name="Favorite"', "Favorite"],
		] as const) {
			const bell = withIcons(`<svg data-icon="bell"${attribute}></svg>`, ICONS)
			const star = fromHtml(iconSwapped(bell, named("star")))
			assert.strictEqual(typeof star === "string" ? star : star.layers[0]?.name, expected)
		}
	})

	it("are drawn in the color of the words around them, unless they have one", () => {
		const markup = '<svg data-icon="lucide/x" stroke="currentColor"><path d="M0 0"/></svg>'
		const tokens = [{ name: "color-ink", value: "#123456" }]
		const src = decodeURIComponent(drawingSrc(markup, tokens, "var(--color-ink)"))
		assert.include(src, ' color="#123456"')
		const own = '<svg stroke="#fff"><path d="M0 0"/></svg>'
		assert.strictEqual(drawingSrc(own, tokens, "red"), drawingSrc(own))
	})
})
