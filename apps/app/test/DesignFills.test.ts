import { assert, describe, it } from "vitest"
import { readStyles } from "@kira/board/CanvasHtml"
import {
	carried,
	graded,
	homeOf,
	paintedAs,
	pictured,
	readFills,
	refilled,
	solid,
	writeFills,
} from "../src/design/Fills.ts"
import type { Fill } from "../src/design/Fills.ts"
import { FIRST_GRADIENT, runAs } from "../src/design/Gradient.ts"

// A layer's fills are the CSS it keeps, read as a stack and written back: what is copied or
// exported is the same CSS, so what is checked here is what every one of them carries.

const PICTURE = "/api/files/photo-1"
const haze = graded({
	...FIRST_GRADIENT,
	stops: [
		{ color: "rgba(0, 0, 0, 0.5)", at: 0 },
		{ color: "#ffffff80", at: 100 },
	],
})
const three = [pictured(PICTURE), haze, solid("#ff0000")]

/** The styles a layer keeps once these are set on it: those cleared are gone. */
const kept = (fills: ReadonlyArray<Fill>, text = false) =>
	Object.fromEntries(writeFills(fills, text).filter(([, value]) => value !== ""))

/** The same styles after a trip through HTML, checked as the board checks them. */
const throughHtml = (styles: ReturnType<typeof kept>) => {
	const read = readStyles(
		Object.entries(styles)
			.map(([prop, value]) => `${prop}: ${value}`)
			.join("; "),
		(address) => address === PICTURE,
	)
	assert.deepStrictEqual(read.left, [])
	return Object.fromEntries(read.styles)
}

describe("a layer's fills", () => {
	it("stacks a picture over a gradient over a color", () => {
		assert.deepStrictEqual(kept(three), {
			"background-color": "#ff0000",
			"background-image": `url("${PICTURE}"), linear-gradient(180deg, rgba(0, 0, 0, 0.5) 0%, #ffffff80 100%)`,
			"background-size": "cover, auto",
			"background-position": "center, 0% 0%",
			"background-repeat": "no-repeat, repeat",
		})
	})

	it("reads back what it wrote, in any order, with any of them hidden, through HTML", () => {
		const sizes = ["cover", "contain", "auto", "200px", "50% 20px", "auto 40px"]
		for (const text of [false, true]) {
			for (const size of sizes) {
				for (const order of [three, three.toReversed(), [three[1], three[2], three[0]]]) {
					const stack = order.flatMap((each) =>
						each === undefined ? [] : [each.paint._tag === "Image" ? { ...each, size } : each],
					)
					for (const index of [-1, 0, 1, 2]) {
						const fills = refilled(stack, index, { hidden: true })
						assert.deepStrictEqual(readFills(throughHtml(kept(fills, text)), text), fills)
					}
				}
			}
		}
	})

	it("draws a hidden fill nothing wide, and shows it as it was", () => {
		const hidden = refilled(three, 0, { hidden: true })
		assert.strictEqual(kept(hidden)["background-size"], "0px 1px, auto")
		assert.deepStrictEqual(kept(refilled(hidden, 0, { hidden: false })), kept(three))
		// a color alone, hidden, is no longer the layer's color
		assert.deepStrictEqual(kept(refilled([solid("#ff0000")], 0, { hidden: true })), {
			"background-image": "linear-gradient(#ff0000, #ff0000)",
			"background-size": "0px 3px",
		})
	})

	it("reads a layer kept before there were stacks as a list of one", () => {
		assert.deepStrictEqual(readFills({ "background-color": "#fff" }, false), [solid("#fff")])
		assert.deepStrictEqual(
			readFills(
				{
					"background-image": `url("${PICTURE}")`,
					"background-size": "cover",
					"background-position": "center",
					"background-repeat": "no-repeat",
				},
				false,
			),
			[pictured(PICTURE)],
		)
		assert.deepStrictEqual(readFills({}, false), [])
	})

	it("keeps CSS it does not show as it is written", () => {
		const css = "repeating-linear-gradient(red, blue 10%)"
		const fills = readFills({ "background-image": `${css}, linear-gradient(red, red)` }, false)
		assert.deepStrictEqual(
			fills.map((fill) => fill.paint),
			[
				{ _tag: "Css", css },
				{ _tag: "Solid", color: "red" },
			],
		)
	})

	it("paints a text by its color alone, and by its background cut to its letters with more", () => {
		assert.deepStrictEqual(kept([solid("red")], true), { color: "red" })
		assert.deepStrictEqual(kept([haze, solid("red")], true), {
			"background-color": "red",
			"background-image": "linear-gradient(180deg, rgba(0, 0, 0, 0.5) 0%, #ffffff80 100%)",
			"background-clip": "text",
			color: "transparent",
		})
		// back to one color, nothing of the cut is left
		assert.deepStrictEqual(
			writeFills([solid("red")], true).filter(([, value]) => value !== ""),
			[["color", "red"]],
		)
	})

	it("says which property a fill's color is kept in", () => {
		assert.strictEqual(homeOf(three, 2, false), "background-color")
		assert.strictEqual(homeOf(three, 1, false), "background-image")
		assert.strictEqual(homeOf([solid("red")], 0, true), "color")
		assert.strictEqual(homeOf([haze, solid("red")], 1, true), "background-color")
		assert.strictEqual(
			homeOf(refilled([solid("red")], 0, { hidden: true }), 0, false),
			"background-image",
		)
	})

	it("carries one to another place, and turns one into another kind with its color", () => {
		assert.deepStrictEqual(carried(["a", "b", "c"], 0, 2), ["b", "c", "a"])
		assert.deepStrictEqual(carried(["a", "b", "c"], 2, 0), ["c", "a", "b"])
		assert.deepStrictEqual(carried(["a", "b"], 1, 2), ["a", "b"])
		const conic = paintedAs({ _tag: "Solid", color: "red" }, "Conic")
		assert.strictEqual(
			conic._tag === "Gradient" ? conic.gradient.stops[0]?.color : undefined,
			"red",
		)
		assert.deepStrictEqual(paintedAs(conic, "Solid"), { _tag: "Solid", color: "red" })
		assert.deepStrictEqual(paintedAs(conic, "Linear"), {
			_tag: "Gradient",
			gradient: {
				...runAs(FIRST_GRADIENT, "Linear"),
				stops: [
					{ color: "red", at: 0 },
					{ color: "#3b82f6", at: 100 },
				],
			},
		})
	})
})
