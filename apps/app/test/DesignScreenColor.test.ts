import { assert, describe, it } from "vitest"
import { withLook } from "../src/design/Drawing.ts"
import { paintedOver, readFills, writeFills } from "../src/design/Fills.ts"

const painted = (styles: Readonly<Record<string, string>>, text = false) =>
	Object.fromEntries(
		writeFills(paintedOver(readFills(styles, text), "#aa3311"), text).filter(
			([, value]) => value !== "",
		),
	)

describe("a color put on a layer's fills", () => {
	it("takes the place of the color on top, or goes over what is not one", () => {
		assert.deepStrictEqual(painted({}), { "background-color": "#aa3311" })
		assert.deepStrictEqual(painted({ "background-color": "red" }), {
			"background-color": "#aa3311",
		})
		assert.deepStrictEqual(painted({ color: "red" }, true), { color: "#aa3311" })
		const over = painted({ "background-image": "linear-gradient(90deg, red 0%, blue 100%)" })
		assert.include(
			over["background-image"] ?? "",
			"linear-gradient(#aa3311, #aa3311), linear-gradient(90deg",
		)
	})

	it("gives a drawing any color CSS writes, and no address", () => {
		const drawing = '<svg viewBox="0 0 8 8"><path d="M0 0h8"/></svg>'
		assert.include(
			withLook(drawing, "fill", "oklch(62% 0.19 250 / 0.5)"),
			'fill="oklch(62% 0.19 250 / 0.5)"',
		)
		for (const not of ["url(/api/files/x)", "url(//x.example/y)", 'red" onload="x']) {
			assert.strictEqual(withLook(drawing, "fill", not), drawing, not)
		}
	})
})
