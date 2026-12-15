import { assert, describe, it } from "vitest"
import { titleIn } from "../src/PageTitle.ts"

describe("a web page's title", () => {
	it("is the one it gives to be shared by, else its own", () => {
		const own = "<html><head><title>Own</title>"
		assert.strictEqual(titleIn(own), "Own")
		assert.strictEqual(titleIn(`${own}<meta property="og:title" content="Shared">`), "Shared")
		assert.strictEqual(titleIn(`${own}<meta content='Shared' name='og:title'/>`), "Shared")
		assert.strictEqual(titleIn(`${own}<meta property="og:title" content=" ">`), "Own")
		assert.strictEqual(titleIn(`${own}<meta property="og:title:alt" content="No">`), "Own")
	})

	it("is words on one line, with nothing that isn't seen", () => {
		assert.strictEqual(
			titleIn("<title>\n A &amp; B &#39;c&#x27;\n d&nbsp;&mdash; e </title>"),
			"A & B 'c' d — e",
		)
		assert.strictEqual(titleIn("<title>a‮b\u0000&#0;&#xD800;&unknown;</title>"), "ab&unknown;")
		// markup in a title is words, never markup
		assert.strictEqual(titleIn("<title>&lt;script&gt;x</title>"), "<script>x")
	})

	it("is cut when long, and none when there is none", () => {
		assert.strictEqual([...(titleIn(`<title>${"é".repeat(900)}</title>`) ?? "")].length, 200)
		for (const none of ["", "<title></title>", "%PDF-1.7", "<p>title</p>"]) {
			assert.isUndefined(titleIn(none))
		}
	})
})
