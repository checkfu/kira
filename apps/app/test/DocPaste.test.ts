import { assert, describe, it } from "vitest"
import {
	fromHtml,
	fromMarkdown,
	indentOf,
	plainText,
	toHtml,
	toMarkdown,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block, HtmlNodeLike } from "../src/ui/uicontext/components/Blocks.ts"

// What is pasted into a doc comes in as the blocks a person saw where they copied it, and is the
// same once the doc is saved and read again.

const VOID = new Set(["BR", "HR", "IMG", "INPUT", "META"])
const said = (text: string) =>
	text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")

/** Well-formed HTML as the nodes a browser's parser answers, as far as `fromHtml` reads them. */
const parsed = (html: string): HtmlNodeLike => {
	const element = (name: string, attrs: ReadonlyMap<string, string>) => {
		const childNodes: Array<HtmlNodeLike> = []
		return {
			nodeType: 1,
			nodeName: name,
			childNodes,
			get textContent(): string {
				return childNodes.map((child) => child.textContent ?? "").join("")
			},
			getAttribute: (key: string) => attrs.get(key) ?? null,
		}
	}
	const body = element("BODY", new Map())
	const open = [body]
	for (const [token, close, name, attrs] of html.matchAll(
		/<(\/?)([a-z][a-z0-9]*)((?:[^>"]|"[^"]*")*)>|[^<]+/gu,
	)) {
		if (name === undefined) {
			const textContent = said(token)
			open.at(-1)?.childNodes.push({ nodeType: 3, nodeName: "#text", textContent, childNodes: [] })
		} else if (close === "/") {
			open.pop()
		} else {
			const given = [...(attrs ?? "").matchAll(/([a-z-]+)(?:="([^"]*)")?/gu)]
			const node = element(
				name.toUpperCase(),
				new Map(given.map(([, key, value]) => [key ?? "", said(value ?? "")])),
			)
			open.at(-1)?.childNodes.push(node)
			if (!VOID.has(node.nodeName)) {
				open.push(node)
			}
		}
	}
	return body
}

/** A block in one line: its type, how deep it sits, its language and its words. */
const line = (block: Block) =>
	[
		`${block.type}${block.language === undefined ? "" : `(${block.language})`}`,
		...(indentOf(block) === 0 ? [] : [String(indentOf(block))]),
		plainText(block.content),
	].join(" ")

/** What HTML is pasted as, and that saving and reading it again changes none of it. */
const pasted = (html: string) => {
	const blocks = fromHtml(parsed(html))
	const lines = blocks.map(line)
	assert.deepStrictEqual(fromMarkdown(toMarkdown(blocks)).map(line), lines, "read again")
	return lines
}

describe("a paste from a web page", () => {
	it("keeps a quote a quote, though its words are in paragraphs", () => {
		assert.deepStrictEqual(
			pasted("<blockquote><p>First <em>said</em></p><p>Second</p></blockquote><p>After</p>"),
			["quote First said", "quote Second", "paragraph After"],
		)
	})

	it("keeps a list item's paragraphs apart, in the one item", () => {
		assert.deepStrictEqual(
			pasted("<ul><li>\n<p>One</p>\n<p>more of one</p>\n</li><li><div>Two</div></li></ul>"),
			["bulleted One\nmore of one", "bulleted Two"],
		)
	})

	it("nests a list written straight inside a list, or inside an item's own box", () => {
		const nested = ["bulleted Top", "numbered 1 Under", "bulleted Next"]
		assert.deepStrictEqual(
			pasted("<ul><li>Top</li><ol><li>Under</li></ol><li>Next</li></ul>"),
			nested,
		)
		assert.deepStrictEqual(
			pasted("<ul><li><div>Top<ol><li>Under</li></ol></div></li><li>Next</li></ul>"),
			nested,
		)
		// what a doc itself copies as HTML comes back as deep as it was
		const own = fromMarkdown("- Top\n  1. Under\n- Next\n")
		assert.deepStrictEqual(pasted(toHtml(own)), nested)
	})

	it("keeps code's language, its line breaks and its spaces", () => {
		const code = "const a = 1\n\nif (a) {\n  go()\n}"
		const written = code.replaceAll("\n", "<br>")
		for (const [html, language] of [
			[`<pre><code class="hljs language-js">${code}\n</code></pre>`, "js"],
			[`<pre class="lang-typescript">${written}</pre>`, "ts"],
			[`<div class="highlight highlight-source-shell"><pre>${code}</pre></div>`, "bash"],
		] as const) {
			assert.deepStrictEqual(pasted(html), [`code(${language}) ${code}`])
		}
		assert.deepStrictEqual(pasted(`<pre>${code}</pre><p>End</p>`), [
			`code ${code}`,
			"paragraph End",
		])
	})

	it("takes lines from a code editor as code, and a word from one as words", () => {
		const box = (inner: string) =>
			`<meta charset="utf-8"><div style="font-family: Menlo, Monaco, monospace; white-space: pre;">${inner}</div>`
		assert.deepStrictEqual(
			pasted(
				box(
					"<div><span>function go() {</span></div><div><span>  return 1</span></div><br><div><span>}</span></div>",
				),
			),
			["code function go() {\n  return 1\n\n}"],
		)
		assert.deepStrictEqual(pasted(box("<div><span>go</span></div>")), ["paragraph go"])
	})

	it("keeps the link around a whole card", () => {
		const blocks = fromHtml(
			parsed('<a href="https://example.com/a"><div>Title</div><p>Words</p></a><p>After</p>'),
		)
		assert.deepStrictEqual(
			blocks.map((block) => block.content.map((inline) => [inline.text, inline.href])),
			[
				[["Title", "https://example.com/a"]],
				[["Words", "https://example.com/a"]],
				[["After", undefined]],
			],
		)
	})
})
