import { assert, describe, it } from "vitest"
import { isCode } from "../src/design/ReadCode.ts"

describe("a paste of code", () => {
	it("is told from HTML and from words about code", () => {
		for (const code of [
			'<div className="p-4">Hi</div>',
			"<Card title={name} />",
			"<><p>One</p>{two}<p>Two</p></>",
			"export function Card() {\n\treturn (\n\t\t<p>Hi</p>\n\t)\n}",
			'"use client"\n// a card\nimport { x } from "y"\nconst Card = () => <p>Hi</p>',
			'/* Add to your CSS, after @import "tailwindcss":\n@theme {}\n*/\nexport function A() {\n  return (\n    <div />\n  )\n}',
		]) {
			assert.isTrue(isCode(code), code)
		}
		for (const other of [
			'<div class="p-4">Hi</div>',
			'<div data-layer="a" style="color: red"><p>{name}</p></div>',
			"<!doctype html><html><body><script>const A = () => <p/></script></body></html>",
			'<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>',
			"import duty is 5% < 6%",
			"The <Card> element takes className= as HTML takes class",
			"export function sum(a, b) { return a < b ? a : b }",
		]) {
			assert.isFalse(isCode(other), other)
		}
	})
})
