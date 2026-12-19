import { describe, expect, it } from "vitest"
import { readPaste } from "../src/ui/uicontext/components/canvas/Clipboard.ts"

// KIR-1076: a pasted button kept its grey background over the one its style gave it, and its words
// sat at its top; a paste and a design's DesignDraw now read a tag's look from one table.
describe("a pasted button", () => {
	it("takes the background its style gives it, and has its words in its middle", () => {
		const read = readPaste({
			html: '<div style="width:390px"><button style="height:40px;background:#2563eb;color:#fff">Continue</button></div>',
			text: "",
		})
		const shapes = read?._tag === "Layers" ? read.shapes : []
		const text = shapes.find((shape) => shape.kind === "text")
		expect(text?.font).toMatchObject({
			align: "center",
			valign: "middle",
		})
		expect(JSON.stringify(shapes)).toContain("#2563EB")
		expect(JSON.stringify(shapes)).not.toContain("#EFEFEF")
	})
})
