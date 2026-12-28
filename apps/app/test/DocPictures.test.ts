import { assert, describe, it } from "vitest"
import { markdownDoc } from "../src/DocImport.ts"
import { fileSrc, withLinks, withoutLinks, withoutUploads } from "../src/doc/Pictures.ts"
import { fromMarkdown, storedImage, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// A doc draws the pictures that are its own stored files, and another site's on a press. Another
// record's is a link, and reading it that way never rewrites the text.

const MINE = `file_${"a".repeat(32)}`
const OTHER = `file_${"b".repeat(32)}`
const TEXT = `Before\n\n![shot](${fileSrc(MINE)})\n\n![theirs](${fileSrc(OTHER)})\n\n![web](https://example.com/x.png)\n`

describe("pictures in a doc", () => {
	it("draws an MCP attachment only when it belongs to this doc", () => {
		const mine = `attachment_01${"a".repeat(24)}`
		const other = `attachment_01${"b".repeat(24)}`
		const blocks = fromMarkdown(`![mine](${fileSrc(mine)})\n\n![other](${fileSrc(other)})`)
		const drawn = withLinks(blocks, new Set([mine]))

		assert.strictEqual(drawn[0]?.type, "image")
		assert.strictEqual(drawn[0]?.image?.src, fileSrc(mine))
		assert.strictEqual(drawn[1]?.type, "paragraph")
		assert.deepStrictEqual(drawn[1]?.content, [{ text: "other", href: fileSrc(other) }])
	})

	it("renders a picture with a nested label and keeps adjacent links separate", () => {
		const markdown = `![New [draft]](${fileSrc(MINE)})`
		const blocks = withLinks(fromMarkdown(markdown), new Set([MINE]))
		assert.strictEqual(blocks[0]?.type, "image")
		assert.strictEqual(blocks[0]?.image?.src, fileSrc(MINE))
		assert.deepStrictEqual(blocks[0]?.content, [{ text: "New [draft]" }])
		assert.strictEqual(fromMarkdown(toMarkdown(blocks))[0]?.type, "image")
		assert.strictEqual(fromMarkdown(markdown + " [other](other)")[0]?.type, "paragraph")
	})

	it("reopens an imported picture with brackets in its caption", () => {
		const markdown = String.raw`![\[Draft\] \_before\_.png](${fileSrc(MINE)})`
		const doc = markdownDoc("notes.md", `# Plan\n\n${markdown}\n`)
		const pictures = withLinks(fromMarkdown(doc.text), new Set([MINE]))
		const [picture] = pictures
		assert.strictEqual(picture?.type, "image")
		assert.strictEqual(picture?.image?.src, fileSrc(MINE))
		assert.deepStrictEqual(picture?.content, [{ text: "[Draft] _before_.png" }])
		assert.strictEqual(toMarkdown(pictures).trim(), markdown)
	})

	it("draws its own stored picture and a web one, and a link for another record's", () => {
		const blocks = fromMarkdown(TEXT)
		const drawn = withLinks(blocks, new Set([MINE]))
		assert.deepStrictEqual(
			drawn.map((block) => block.type),
			["paragraph", "image", "paragraph", "image"],
		)
		assert.deepStrictEqual(drawn[2]?.content, [{ text: "theirs", href: fileSrc(OTHER) }])
		assert.strictEqual(drawn[3]?.image?.src, "https://example.com/x.png")
		// what the editor hands back unchanged is the text as it was: nothing rewritten
		assert.strictEqual(toMarkdown(withoutLinks(drawn, blocks)), toMarkdown(blocks))
	})

	it("a link the reader retyped is theirs: it is no longer the picture", () => {
		const blocks = fromMarkdown(TEXT)
		const drawn = withLinks(blocks, new Set([MINE]))
		const typed = drawn.map((block, at): Block =>
			at === 2 ? { ...block, content: [{ text: "see theirs" }] } : block,
		)
		const kept = withoutLinks(typed, blocks)
		assert.deepStrictEqual(
			kept.map((block) => block.type),
			["paragraph", "image", "paragraph", "image"],
		)
		assert.deepStrictEqual(kept[2]?.content, [{ text: "see theirs" }])
	})

	it("a picture on its way up is drawn from the browser, and is not in what a save sends", () => {
		const up: Block = {
			id: "p",
			type: "image",
			content: [],
			image: { src: "blob:local", uploading: true },
		}
		const blocks = [...fromMarkdown("Before\n"), up]
		assert.strictEqual(withLinks(blocks, new Set()).at(-1), up)
		assert.deepStrictEqual(
			withoutUploads(blocks).map((block) => block.type),
			["paragraph"],
		)
		// stored, it names the file and is text like any other
		const stored = storedImage(blocks, "p", fileSrc(MINE))
		assert.deepStrictEqual(withoutUploads(stored).at(-1)?.image, { src: fileSrc(MINE) })
		assert.strictEqual(withLinks(stored, new Set([MINE])).at(-1)?.type, "image")
	})
})
