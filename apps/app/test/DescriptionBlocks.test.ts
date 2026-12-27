import { assert, describe, it } from "vitest"
import {
	descriptionBlocks,
	descriptionChange,
	pictureMarkdown,
	storedFileOf,
	withPictures,
} from "../src/DescriptionBlocks.ts"

const A = `file_${"a".repeat(32)}`
const B = `file_${"b".repeat(32)}`

describe("a description's pictures", () => {
	it("draws a picture only when it is one of this issue's stored files", () => {
		const text = `Before\n\n![shot](/api/files/${A})\n\n![other](/api/files/${B})\n\n![web](https://example.com/x.png)`
		const blocks = descriptionBlocks(text, new Set([A]))
		assert.deepStrictEqual(
			blocks.map((block) => block.type),
			["paragraph", "image", "paragraph", "image"],
		)
		assert.strictEqual(blocks[1]?.image?.src, `/api/files/${A}`)
		// another record's file is a link with its words
		assert.deepStrictEqual(blocks[2]?.content, [{ text: "other", href: `/api/files/${B}` }])
		assert.isUndefined(blocks[2]?.image)
		// another site's stays a picture, which the page shows on a press
		assert.strictEqual(blocks[3]?.image?.src, "https://example.com/x.png")
	})

	it("draws no picture from a path of ours that isn't a file's", () => {
		for (const src of [
			"/api/logo/private-words.elsewhere.example",
			"/api/files/../logo/a.example",
		]) {
			const [block] = descriptionBlocks(`![shot](${src})`, new Set([A]))
			assert.isUndefined(block?.image, src)
		}
	})

	it("takes only the board's own file addresses as stored files", () => {
		assert.strictEqual(storedFileOf(`/api/files/${A}`), A)
		for (const src of [
			`https://example.com/api/files/${A}`,
			`//example.com/api/files/${A}`,
			`/api/files/${A}/../x`,
			`/api/files/${A}?x=1`,
			"/api/files/file_short",
			"/api/files/attachment_short",
			`/api/files/attachment_01${"a".repeat(24)}?x=1`,
			`data:image/png;base64,AAAA`,
		]) {
			assert.isUndefined(storedFileOf(src), src)
		}
	})

	it("writes a picture's markdown so that it reads back as that picture", () => {
		const text = pictureMarkdown({ id: A, name: "Screen [1].png" })
		assert.strictEqual(text, `![Screen 1.png](/api/files/${A})`)
		const [block] = descriptionBlocks(text, new Set([A]))
		assert.strictEqual(block?.type, "image")
		assert.strictEqual(block?.image?.src, `/api/files/${A}`)
	})
})

describe("writing a description", () => {
	// what people and bots have written: none of these reads back the same through the editor
	const KEPT = "Uses project_cards and 2 * 3 <500>\n- one\n- two\nhttps://example.com/a_b_c"

	it("writes nothing when the field is entered and left with no typing", () => {
		assert.isUndefined(descriptionChange(KEPT, undefined))
		// typed and put back: still nothing
		assert.isUndefined(descriptionChange(KEPT, KEPT))
	})

	it("writes exactly the typed text", () => {
		const typed = `${KEPT}\n\n*one* more_word  `
		assert.strictEqual(descriptionChange(KEPT, typed), typed)
		assert.strictEqual(descriptionChange(KEPT, ""), "")
	})

	it("puts a picture in at the caret, on a line of its own, changing nothing else", () => {
		const picture = pictureMarkdown({ id: A, name: "shot.png" })
		assert.deepStrictEqual(withPictures("", 0, [picture]), {
			text: picture + "\n",
			caret: picture.length + 1,
		})
		const middle = withPictures("one two", 3, [picture])
		assert.strictEqual(middle.text, `one\n\n${picture}\n\n two`)
		assert.strictEqual(middle.text.slice(middle.caret), " two")
		assert.strictEqual(withPictures("one\n", 4, [picture]).text, `one\n${picture}\n`)
		assert.strictEqual(withPictures(KEPT, 999, [picture]).text, `${KEPT}\n\n${picture}\n`)
		assert.deepStrictEqual(withPictures(KEPT, 3, []), { text: KEPT, caret: 3 })
	})
})
