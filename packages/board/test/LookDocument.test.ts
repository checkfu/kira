import { assert, describe, it } from "vitest"
import { PicturesHtml } from "../src/CanvasHtml.ts"
import { stillPage, stillSaid } from "../src/LookDocument.ts"

const LOOK = {
	_tag: "Picture" as const,
	html: PicturesHtml.make('<div data-layer="a"><img src="/api/files/file_a1"></div>'),
	layer: "a</script><script>alert(1)</script>",
	fonts: [],
	scale: 1,
	region: null,
}

describe("a design as a page for a browser that has nothing of kira's", () => {
	it("holds its pictures, fetches nothing, and runs only its own script", () => {
		const page = stillPage(
			LOOK,
			new Map([["/api/files/file_a1", "data:image/png;base64,AA=="]]),
			[],
			"n0nce",
		)
		assert.include(page, 'src="data:image/png;base64,AA=="')
		assert.notInclude(page, "/api/files/")
		assert.include(page, "default-src 'none'; img-src data:; font-src data:")
		// what was asked can't end the script or start another
		assert.lengthOf(page.match(/<script/gu) ?? [], 1)
		assert.lengthOf(page.match(/<\/script/gu) ?? [], 1)
		assert.include(page, '<script nonce="n0nce">')
	})

	it("holds still, so what eases or fades in is drawn as it is at rest", () => {
		assert.include(
			stillPage(LOOK, new Map(), [], "n0nce"),
			"[data-ground] * { transition: none !important; animation: none !important; }",
		)
	})

	it("is read for what its script said, never for what the design says", () => {
		const said = btoa('{"_tag":"Layout","layers":[]}')
		assert.strictEqual(
			stillSaid(`<!DOCTYPE html><html data-look="${said}"><body></body></html>`),
			'{"_tag":"Layout","layers":[]}',
		)
		assert.isUndefined(
			stillSaid(`<!DOCTYPE html><html><body><p data-look="${said}">x</p></body></html>`),
		)
	})
})
