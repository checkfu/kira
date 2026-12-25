import { assert, describe, it } from "vitest"
import { LINK_MOST, linkAddress } from "../src/ui/uicontext/components/canvas/ShapeLink.ts"
import { typedAddress } from "../src/whiteboard/LinkDialog.ts"

// KIR-365: a link on a shape is a web address, and nothing else.
describe("a shape's link", () => {
	it("is an http or https address, as the browser reads it", () => {
		assert.strictEqual(linkAddress("https://example.com/plan"), "https://example.com/plan")
		assert.strictEqual(linkAddress("  http://example.com  "), "http://example.com/")
		assert.strictEqual(linkAddress("https://example.com/a b"), "https://example.com/a%20b")
	})

	it("is none for anything that is not one, or runs a script", () => {
		for (const text of [
			"",
			"   ",
			"example.com",
			"/doc/doc_1",
			"javascript:alert(1)",
			"JaVaScRiPt:alert(1)",
			"data:text/html,<b>x</b>",
			"file:///etc/passwd",
			"mailto:a@example.com",
			"https://",
			`https://example.com/${"a".repeat(LINK_MOST)}`,
		]) {
			assert.isNull(linkAddress(text), text)
		}
	})

	it("is typed as people name a site, and is still nothing that runs a script", () => {
		assert.strictEqual(typedAddress(" example.com/a?b=1 "), "https://example.com/a?b=1")
		assert.strictEqual(typedAddress("example.com:8080"), "https://example.com:8080/")
		assert.strictEqual(typedAddress("http://example.com"), "http://example.com/")
		for (const text of [
			"notes",
			"a@example.com",
			"javascript:alert(1)",
			"java.script:alert(1)",
			"data:text/html,<b>x</b>",
			"/doc/doc_1",
		]) {
			assert.isNull(typedAddress(text), text)
		}
	})
})
