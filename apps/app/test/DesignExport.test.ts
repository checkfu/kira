import { assert, describe, it } from "vitest"
import { pictureOf, storedIn } from "../src/design/Export.ts"

const HTML =
	'<div style="display: flex">\n  <img alt="Logo" src="/api/files/file_a1">\n  <img alt="Logo" src="/api/files/file_a1">\n  <div>A &amp; B</div>\n</div>'

describe("a layer as a picture", () => {
	it("names each stored picture the HTML draws once", () => {
		assert.deepStrictEqual(storedIn(HTML), ["/api/files/file_a1"])
		assert.deepStrictEqual(storedIn('<img src="https://elsewhere.example/a.png">'), [])
	})

	it("is an SVG of the layer's size, holding its pictures and fetching nothing", () => {
		const picture = pictureOf(
			HTML,
			{ width: 320.4, height: 200 },
			new Map([["/api/files/file_a1", "data:image/png;base64,AAAA"]]),
		)
		assert.isTrue(
			picture.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"'),
		)
		assert.notInclude(picture, "/api/files/")
		assert.strictEqual(picture.split('src="data:image/png;base64,AAAA"/>').length, 3)
		assert.include(picture, "A &amp; B")
		// a picture whose bytes were not read is left empty, not fetched
		assert.include(pictureOf(HTML, { width: 1, height: 1 }, new Map()), 'src=""/>')
	})
})
