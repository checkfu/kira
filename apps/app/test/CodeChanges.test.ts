import type { CodeChange, CodeEvent } from "@kira/board/CodeFeed"
import { assert, describe, it } from "vitest"
import { CHANGED_FILES_MOST, changesOf, UNPLACED } from "../src/CodeChanges.ts"

// What a session's agent did to its files, folded from its feed.

let seq = 0
const call = (change: CodeChange, id = `e${(seq += 1)}`): CodeEvent => ({
	seq,
	id,
	type: "agent.tool_use",
	at: "",
	text: change.path,
	tool: change.whole ? "write" : "edit",
	toolId: null,
	kind: "write",
	isError: false,
	tokens: 0,
	change,
})
const result = (of: string, isError: boolean): CodeEvent => ({
	seq: (seq += 1),
	id: `r${seq}`,
	type: "agent.tool_result",
	at: "",
	text: "",
	tool: null,
	toolId: of,
	kind: null,
	isError,
	tokens: 0,
})
const write = (path: string, text: string, id?: string) =>
	call({ path, edits: [{ before: "", after: text }], whole: true, cut: false }, id)
const edit = (path: string, before: string, after: string, id?: string) =>
	call({ path, edits: [{ before, after }], whole: false, cut: false }, id)

describe("a session's changes", () => {
	it("applies an edit to a file's written text where it is found once, and shows one that is not on its own", () => {
		const { files, more } = changesOf([
			write("a.ts", "one\ntwo\nthree\n"),
			edit("a.ts", "two", "TWO"),
			// not there: never placed by guess
			edit("a.ts", "four", "FOUR"),
			// there twice: no one place to put it
			write("b.ts", "x\nx\n"),
			edit("b.ts", "x", "y"),
		])
		assert.isFalse(more)
		assert.deepStrictEqual(files[0], {
			path: "a.ts",
			before: `\n${UNPLACED}\nfour`,
			after: `one\nTWO\nthree\n\n${UNPLACED}\nFOUR`,
		})
		assert.deepStrictEqual(files[1], {
			path: "b.ts",
			before: `\n${UNPLACED}\nx`,
			after: `x\nx\n\n${UNPLACED}\ny`,
		})
	})

	it("shows edits to a file it never saw whole as their own changes, and leaves out a call that failed", () => {
		const { files } = changesOf([
			edit("c.ts", "a", "b"),
			edit("c.ts", "c", "d", "bad"),
			result("bad", true),
			edit("c.ts", "e", "f"),
		])
		assert.deepStrictEqual(files, [
			{ path: "c.ts", before: `a\n${UNPLACED}\ne`, after: `b\n${UNPLACED}\nf` },
		])
	})

	it("folds at most so many files, and says there were more", () => {
		const events = Array.from({ length: CHANGED_FILES_MOST + 1 }, (_, n) => write(`f${n}.ts`, "x"))
		const { files, more } = changesOf(events)
		assert.strictEqual(files.length, CHANGED_FILES_MOST)
		assert.isTrue(more)
	})
})
