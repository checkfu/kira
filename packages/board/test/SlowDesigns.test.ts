import { assert, describe, it } from "vitest"
import { fromHtml } from "../src/CanvasHtml.ts"
import { asksForIcons, withIcons } from "../src/Icons.ts"
import { listed } from "../src/StyleValues.ts"
import { readTheme } from "../src/ThemeCss.ts"

// Whoever sends a drawing chooses its letters, and a workspace does one thing at a time: a drawing as
// long as one may be, made to be slow to read, holds nobody else up. Each of these took many seconds.

const over = (part: string) => part.repeat(Math.ceil(400_000 / part.length))

const inTime = (read: () => void) => {
	const from = performance.now()
	read()
	assert.isBelow(performance.now() - from, 2000)
}

describe("a drawing made to be slow to read", () => {
	it("is read in time, whatever is never closed in it", () => {
		for (const html of [
			over("<style>"),
			over("<style "),
			over("<"),
			`<style>@theme{${over("--")}}</style>`,
			`<style>${over("@theme{")}</style>`,
			`<style>${over("\n/*a")}</style>`,
			`<svg>${over("<svg ")}</svg>`,
			`<div style="background:a${over(" ")}b">x</div>`,
			`<div style="transition-duration:${",".repeat(1990)}">x</div>`.repeat(190),
			`<div style="width:${"1".repeat(1990)}">x</div>`.repeat(190),
		]) {
			inTime(() => fromHtml(html))
		}
		inTime(() => asksForIcons(over("<svg ")))
		inTime(() => asksForIcons(over(`<svg "`)))
	})
})

describe("what is read of a drawing", () => {
	it("keeps the words around a lone < in one text", () => {
		const read = fromHtml("<div><div>x</div>1 < 2</div>")
		assert.isObject(read)
		const words = typeof read === "string" ? [] : read.layers[0]?.inside.map((each) => each.content)
		assert.deepStrictEqual(words, ["x", "1 < 2"])
	})

	it("finds an empty icon inside a drawing that never ends", () => {
		const icons = [{ name: "a", words: [], shapes: "<path/>" }]
		assert.isTrue(asksForIcons(`<svg "<svg data-icon="a"/>`))
		assert.match(withIcons(`<svg '<svg data-icon="a"/>`, icons), /^<svg '<svg .*<path\/><\/svg>$/u)
	})

	it("takes a comma in brackets as part of the value it is in", () => {
		assert.deepStrictEqual(listed("steps(2, end), ease,"), ["steps(2, end)", "ease", ""])
	})

	it("reads a block within a block apart, and one that never closes to the end", () => {
		const { tokens } = readTheme("@theme { --a: red; @keyframes k { --b: 1px; } --c: blue")
		assert.deepStrictEqual(
			tokens.map(({ name, value }) => [name, value]),
			[
				["a", "red"],
				["c", "blue"],
			],
		)
	})
})
