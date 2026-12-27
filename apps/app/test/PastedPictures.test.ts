import { assert, describe, it } from "vitest"
import { descriptionBlocks, pictureMarkdown } from "../src/DescriptionBlocks.ts"
import {
	notSent,
	stillUploading,
	uploaded,
	uploadingLine,
	withoutUploading,
	uploadsAtRest,
	withUploading,
} from "../src/PastedPictures.ts"

const FILE = { id: `file_${"a".repeat(32)}`, name: "shot.png" }

describe("a picture pasted into a description", () => {
	it("uses dollar signs in a file name literally on success and failure", () => {
		const name = "Budget $& $$ $' $`.png"
		const text = `Before\n\n${uploadingLine("r", 0, name)}\n\nAfter`
		const sent = uploaded(text, "r", 0, { ...FILE, name })
		assert.isFalse(stillUploading(sent))
		assert.strictEqual(sent, `Before\n\n![${name}](/api/files/${FILE.id})\n\nAfter`)
		const failed = notSent(text, "r", 0, name)
		assert.isFalse(stillUploading(failed))
		assert.strictEqual(failed, `Before\n\nCouldn't send ${name}.\n\nAfter`)
	})

	it("is named at the caret at once as a line that says it is uploading", () => {
		const text = "Before\n\nAfter"
		const caret = "Before".length
		const next = withUploading(text, caret, "req-1", [{ index: 0, name: "shot.png" }])
		assert.strictEqual(
			next.text,
			`Before\n\n${uploadingLine("req-1", 0, "shot.png")}\n\nAfter`.replace("\n\n\n\n", "\n\n"),
		)
		assert.isTrue(stillUploading(next.text))
		assert.include(next.text, "Uploading shot.png…")
	})

	it("becomes the picture where its line stood once it is stored, the others left on their way", () => {
		const two = withUploading("", 0, "r", [
			{ index: 0, name: "one.png" },
			{ index: 1, name: "two.png" },
		]).text
		const first = uploaded(two, "r", 0, FILE)
		assert.include(first, pictureMarkdown(FILE))
		assert.isTrue(stillUploading(first))
		const both = uploaded(first, "r", 1, { id: `file_${"b".repeat(32)}`, name: "two.png" })
		assert.isFalse(stillUploading(both))
	})

	it("goes, with its blank lines, when it is not stored", () => {
		const line = uploadingLine("r", 0, "shot.png")
		assert.strictEqual(uploaded(`Before\n\n${line}\n\nAfter`, "r", 0, null), "Before\n\nAfter")
		assert.strictEqual(uploaded(`${line}\n\nAfter`, "r", 0, null), "After")
		assert.strictEqual(
			withoutUploading(`${line}\n\n${uploadingLine("r", 1, "b.png")}\n\nWords`, "r"),
			"Words",
		)
		// another paste's lines are left alone
		assert.strictEqual(
			withoutUploading(`${uploadingLine("other", 0, "c.png")}\n\nWords`, "r"),
			`${uploadingLine("other", 0, "c.png")}\n\nWords`,
		)
	})

	it("says a name safely inside the line's marks", () => {
		assert.strictEqual(uploadingLine("r", 0, "a](b).png"), "![Uploading ab.png…](uploading:r.0)")
	})

	it("says a picture still on its way as unsent once nothing sends it", () => {
		const line = uploadingLine("paste1", 0, "shot.png")
		const other = uploadingLine("paste2", 3, "two.png")
		assert.strictEqual(
			uploadsAtRest(`Before\n\n${line}\n\n${other}`),
			"Before\n\nCouldn't send shot.png.\n\nCouldn't send two.png.",
		)
		assert.strictEqual(uploadsAtRest("![shot.png](/file/x)"), "![shot.png](/file/x)")
	})

	it.each(["", "Before", "Before\nAfter", "Before\n\nAfter"])(
		"keeps the image visible when typing after a paste in %j",
		(text) => {
			const next = withUploading(text, Math.min(6, text.length), "r", [
				{ index: 0, name: FILE.name },
			])
			const written = next.text.slice(0, next.caret) + "Review" + next.text.slice(next.caret)
			const blocks = descriptionBlocks(uploaded(written, "r", 0, FILE), new Set([FILE.id]))
			assert.deepStrictEqual(
				blocks.filter((block) => block.type === "image").map((block) => block.image?.src),
				[`/api/files/${FILE.id}`],
			)
			assert.deepStrictEqual(
				blocks
					.filter((block) => block.type === "paragraph")
					.flatMap((block) =>
						block.content
							.map((part) => part.text)
							.join("")
							.split("\n"),
					),
				[
					...(text === "" ? [] : ["Before"]),
					"Review",
					...(text.includes("After") ? ["After"] : []),
				],
			)
		},
	)

	it("removes the typing line when a batch at the end fails", () => {
		const text = withUploading("Before", 6, "r", [
			{ index: 0, name: "one.png" },
			{ index: 1, name: "two.png" },
		]).text
		assert.strictEqual(withoutUploading(text, "r"), "Before")
	})
})
