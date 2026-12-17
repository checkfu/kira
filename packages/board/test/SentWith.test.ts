import { assert, describe, it } from "vitest"
import {
	KIRA_NOTES,
	NOTE_LINE_MOST,
	noteOf,
	readPaths,
	readSentWith,
	sentWithBlock,
	withPaths,
} from "../src/SentWith.ts"

// What goes with a message's words, read back from the blocks the agent service keeps.

describe("what is sent with a message", () => {
	it("is read back for every kind, and is not among the words", () => {
		for (const kind of KIRA_NOTES) {
			const sent = { kira: noteOf(kind, `A line for ${kind}`) }
			assert.deepStrictEqual(readSentWith([sentWithBlock(sent), "The words"]), {
				sent,
				words: ["The words"],
			})
		}
	})

	it("is never what a person typed: their words are one block, and stay theirs", () => {
		const typed = sentWithBlock({ kira: noteOf("task", "Not kira's") })
		assert.deepStrictEqual(readSentWith([typed]), { sent: null, words: [typed] })
		// nor after a block of kira's own, such as the account of a turn that was lost
		assert.deepStrictEqual(readSentWith(["An account", typed]), {
			sent: null,
			words: ["An account", typed],
		})
	})

	it("is a plain message where it cannot be read, as a kind from a newer release", () => {
		for (const block of ["{not json", '{"kira":{"kind":"unheard of","line":"Hm"}}']) {
			assert.deepStrictEqual(readSentWith([`[From Kira, with this message] ${block}`, "Words"]), {
				sent: null,
				words: ["Words"],
			})
		}
		assert.deepStrictEqual(readSentWith([]), { sent: null, words: [] })
	})

	it("is the files a person sent, whose words stay theirs", () => {
		const sent = {
			files: [{ name: "note.txt", size: 12, path: "/mnt/session/uploads/a/note.txt" }],
		}
		assert.deepStrictEqual(readSentWith([sentWithBlock(sent), "Read it"]), {
			sent,
			words: ["Read it"],
		})
		// a path that is not a sent file's is not read as one
		const outside = `[From Kira, with this message] {"files":[{"name":"x","path":"/workspace/.env"}]}`
		assert.isNull(readSentWith([outside, "Read it"]).sent)
	})

	it("was written under the words before: those are read as the words and the files", () => {
		const paths = ["/mnt/session/uploads/a/note.txt", "/mnt/session/uploads/b/my plan.pdf"]
		assert.deepStrictEqual(readPaths(withPaths("Read these", paths)), {
			text: "Read these",
			files: [
				{ name: "note.txt", path: "/mnt/session/uploads/a/note.txt" },
				{ name: "my plan.pdf", path: "/mnt/session/uploads/b/my plan.pdf" },
			],
		})
		assert.strictEqual(readPaths(withPaths("", paths)).text, "")
		// only at the end, and only where files are sent to
		for (const words of [
			"Attached:\n- /workspace/a.txt",
			"Attached:\n- /mnt/session/uploads/a/b.txt\n\nand more",
			"Is it attached?",
		]) {
			assert.deepStrictEqual(readPaths(words), { text: words, files: [] })
		}
	})

	it("has a line that is one line, and no longer than one", () => {
		const { line } = noteOf("handed-back", `Owl finished:\n\n${"word ".repeat(80)}`)
		assert.isAtMost(line.length, NOTE_LINE_MOST)
		assert.isFalse(line.includes("\n"))
		assert.isTrue(line.endsWith("…"))
	})
})
