import { assert, describe, it } from "vitest"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { Block as BlockSchema } from "../src/ui/uicontext/components/Blocks.ts"
import { Schema } from "effect"
import {
	formatsOf,
	putOnClipboard,
	takeToClipboard,
} from "../src/ui/uicontext/components/BlocksClipboard.ts"
import type { CopyEventLike, CopyHost } from "../src/ui/uicontext/components/BlocksClipboard.ts"

// SEEN: Cmd+X on chosen blocks put only plain markdown on the clipboard and deleted them even when
// the write failed: pasted in another doc they lost their colours, columns and toggles, and with no
// clipboard at all they were gone. They are put on as a copy of words does (plain, html and the
// editor's own blocks), and are deleted only when that took.

const part: ReadonlyArray<Block> = [
	{ id: "a", type: "paragraph", content: [{ text: "First" }] },
	{ id: "b", type: "heading2", content: [{ text: "Second", marks: ["bold"] }] },
]
const decodeBlocks = Schema.decodeUnknownSync(Schema.Array(BlockSchema))
const MIME = "application/x-editor-blocks+json"

/** A document that takes a copy as a browser does: `execCommand` fires "copy" for a listener to fill. */
const documentThat = (works: boolean) => {
	const set = new Map<string, string>()
	let listener: ((event: CopyEventLike) => void) | null = null
	let prevented = false
	const host: CopyHost = {
		addEventListener: (_type, to) => {
			listener = to
		},
		removeEventListener: () => {
			listener = null
		},
		execCommand: () => {
			listener?.({
				clipboardData: { setData: (type, value) => void set.set(type, value) },
				preventDefault: () => {
					prevented = true
				},
			})
			return works
		},
	}
	return { host, set, prevented: () => prevented, listening: () => listener !== null }
}

describe("chosen blocks put on the clipboard", () => {
	it("go on as plain words, html and the editor's own blocks", () => {
		const doc = documentThat(true)
		assert.isTrue(putOnClipboard(doc.host, formatsOf(part), MIME))
		assert.deepStrictEqual([...doc.set.keys()].sort(), ["text/html", "text/plain", MIME].sort())
		assert.isTrue(doc.prevented())
		// the blocks come back as they were, marks and all
		assert.deepStrictEqual(decodeBlocks(JSON.parse(doc.set.get(MIME) ?? "[]")), part)
		assert.include(doc.set.get("text/plain") ?? "", "Second")
		assert.include(doc.set.get("text/html") ?? "", "Second")
		assert.isFalse(doc.listening())
	})

	it("say they did not go on when the browser refused the copy", () => {
		assert.isFalse(putOnClipboard(documentThat(false).host, formatsOf(part), MIME))
	})

	it("say so too when there is no way to ask for a copy", () => {
		const host: CopyHost = {
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
		}
		assert.isFalse(putOnClipboard(host, formatsOf(part), MIME))
	})
})

describe("chosen blocks taken to the clipboard", () => {
	it("are taken by the copy command, with no need of the clipboard's own writer", async () => {
		const wrote: Array<string> = []
		const took = await takeToClipboard(
			documentThat(true).host,
			{ writeText: (text) => Promise.resolve(void wrote.push(text)) },
			formatsOf(part),
			MIME,
		)
		assert.isTrue(took)
		assert.deepStrictEqual(wrote, [])
	})

	it("are written as plain words when the copy command is refused and the clipboard takes them", async () => {
		const wrote: Array<string> = []
		const took = await takeToClipboard(
			documentThat(false).host,
			{ writeText: (text) => Promise.resolve(void wrote.push(text)) },
			formatsOf(part),
			MIME,
		)
		assert.isTrue(took)
		assert.strictEqual(wrote.length, 1)
	})

	it("are not taken when the copy command is refused and the clipboard refuses them too", async () => {
		const took = await takeToClipboard(
			documentThat(false).host,
			{ writeText: () => Promise.reject(new Error("denied")) },
			formatsOf(part),
			MIME,
		)
		assert.isFalse(took)
	})

	it("are not taken when there is no clipboard to write to", async () => {
		assert.isFalse(
			await takeToClipboard(documentThat(false).host, undefined, formatsOf(part), MIME),
		)
	})
})
