import { assert, describe, it } from "vitest"
import {
	fromHtml,
	fromMarkdown,
	fromText,
	indentOf,
	pasteAfter,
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

/** The blocks, a line each, once it is sure that saving and reading them again changes none. */
const kept = (blocks: ReadonlyArray<Block>) => {
	const lines = blocks.map(line)
	assert.deepStrictEqual(fromMarkdown(toMarkdown(blocks)).map(line), lines, "read again")
	return lines
}
const pasted = (html: string) => kept(fromHtml(parsed(html)))
const typed = (text: string) => kept(fromText(text))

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

describe("a paste of plain text", () => {
	it("begins a paragraph after a blank line, and leaves no empty ones", () => {
		assert.deepStrictEqual(typed("Dear all,\n\nFirst line\nsecond line\r\n\r\n\r\nBye\n"), [
			"paragraph Dear all,",
			"paragraph First line\nsecond line",
			"paragraph Bye",
		])
	})

	it("takes lines with no blank one between them as a line each", () => {
		assert.deepStrictEqual(typed("Milk\nEggs\nBread"), [
			"paragraph Milk",
			"paragraph Eggs",
			"paragraph Bread",
		])
	})

	it("leaves signs that only look like Markdown as they are", () => {
		for (const text of [
			"2 * 3 * 4 is 24",
			"set snake_case_name and other_name",
			"a | b",
			String.raw`C:\temp and 5 > 3`,
			"#channel and #12",
			"-- \nBen",
		]) {
			assert.strictEqual(
				fromText(text)
					.map((block) => plainText(block.content))
					.join("\n"),
				text.replace(" \n", "\n"),
			)
			typed(text)
		}
	})
})

describe("a paste of Markdown", () => {
	it("is read as Markdown whatever its first sign is", () => {
		assert.deepStrictEqual(typed("| A | B |\n| --- | --- |\n| 1 | 2 |"), ["table "])
		assert.deepStrictEqual(typed("One\n\n---\n\n#### Deep"), [
			"paragraph One",
			"divider ",
			"heading3 Deep",
		])
		assert.deepStrictEqual(typed("Run `go test` *now*, ~~later~~"), [
			"paragraph Run go test now, later",
		])
	})

	it("nests a list one step at a time, however far each step is set in", () => {
		for (const step of ["  ", "    ", "\t"]) {
			assert.deepStrictEqual(typed(`- One\n${step}- Two\n${step}${step}- Three\n- Four`), [
				"bulleted One",
				"bulleted 1 Two",
				"bulleted 2 Three",
				"bulleted Four",
			])
		}
		assert.deepStrictEqual(typed("1. One\n   - Two"), ["numbered One", "bulleted 1 Two"])
	})

	it("joins a list item's words broken over lines, and leaves code as it is", () => {
		assert.deepStrictEqual(
			typed("- A long item\n  that goes on\n- Next\n\n```\n- a\n    - b\n  c\n```"),
			["bulleted A long item that goes on", "bulleted Next", "code - a\n    - b\n  c"],
		)
	})

	it("keeps a line break asked for in an item, and a picture under one", () => {
		// two spaces at the end of a line, or a doc's own sign for it
		for (const end of ["  ", "\\"]) {
			assert.deepStrictEqual(typed(`- One${end}\n  two\n- Three`), [
				"bulleted One\ntwo",
				"bulleted Three",
			])
		}
		assert.deepStrictEqual(
			fromText("- One\n  ![Plan](https://example.com/a.png)").map((block) => block.type),
			["bulleted", "image"],
		)
	})

	it("reads a doc's own text back as it was, notes and all", () => {
		const own = "Plain words <!-- block: color=red -->\n\nMore words\n"
		assert.deepStrictEqual(
			fromText(own).map(({ id: _, ...block }) => block),
			fromMarkdown(own).map(({ id: _, ...block }) => block),
		)
	})
})

describe("a paste while whole blocks are chosen", () => {
	let made = 0
	const makeId = () => `new${++made}`
	const at = (id: string, text: string, more: Partial<Block> = {}): Block => ({
		id,
		type: "bulleted",
		content: [{ text }],
		...more,
	})
	const doc = [at("a", "One"), at("b", "Under one", { indent: 1 }), at("c", "Two")]

	it("goes under the last one and all it holds, with ids of its own", () => {
		const { blocks, ids } = pasteAfter(doc, ["a"], [at("a", "One", { color: "red" })], makeId)
		assert.deepStrictEqual(blocks.map(line), [
			"bulleted One",
			"bulleted 1 Under one",
			"bulleted One",
			"bulleted Two",
		])
		assert.strictEqual(blocks[2]?.color, "red")
		assert.deepStrictEqual(ids, [blocks[2]!.id])
		assert.strictEqual(new Set(blocks.map((block) => block.id)).size, 4)
	})

	it("sits as deep as the block it goes under, its own nesting kept, and in the same column", () => {
		const side = [at("a", "One"), at("b", "Beside", { indent: 1, column: 1 })]
		const what = [at("x", "Deep", { indent: 3 }), at("y", "Deeper", { indent: 4 })]
		const { blocks } = pasteAfter(side, ["b"], what, makeId)
		assert.deepStrictEqual(blocks.slice(2).map(line), ["bulleted 1 Deep", "bulleted 2 Deeper"])
		assert.deepStrictEqual(
			blocks.slice(2).map((block) => block.column),
			[1, 1],
		)
	})

	it("changes nothing when the chosen ones are gone", () => {
		assert.deepStrictEqual(pasteAfter(doc, ["gone"], [at("x", "X")], makeId), {
			blocks: doc,
			ids: [],
		})
	})
})
