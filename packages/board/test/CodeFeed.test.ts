import { assert, describe, it } from "vitest"
import {
	CHANGE_TEXT_MOST,
	CHANGED_PATHS_MOST,
	CHANGED_PATHS_TEXT_MOST,
	changedFiles,
} from "../src/CodeFeed.ts"
import type { CodeEvent } from "../src/CodeFeed.ts"

// The files a session's agent changed, as the door says them: paths an agent
// wrote, kept within bounds.

let seq = 0
const edit = (path: string): CodeEvent => ({
	seq: (seq += 1),
	id: `e${seq}`,
	type: "agent.tool_use",
	at: "",
	text: path,
	tool: "edit",
	toolId: null,
	kind: "write",
	isError: false,
	tokens: 0,
	change: { path, edits: [{ before: "a", after: "b" }], whole: false, cut: false },
})

describe("the files a session changed", () => {
	it("cuts a long path as any feed text is cut", () => {
		const { files, more } = changedFiles([edit("x".repeat(CHANGE_TEXT_MOST + 50))])
		assert.strictEqual(files[0]?.path.length, CHANGE_TEXT_MOST)
		assert.isFalse(more)
	})

	it("keeps all its paths within a total, and says when it left some out", () => {
		// each at the most a path may be: ten fill the total, and two are left out
		const { files, more } = changedFiles(
			Array.from({ length: 12 }, (_, index) => edit(`${index}`.padEnd(CHANGE_TEXT_MOST, "x"))),
		)
		assert.strictEqual(files.length, CHANGED_PATHS_TEXT_MOST / CHANGE_TEXT_MOST)
		assert.isTrue(more)
		assert.isAtMost(
			files.reduce((sum, file) => sum + file.path.length, 0),
			CHANGED_PATHS_TEXT_MOST,
		)
	})

	it("names at most so many files, and still counts more edits to those it names", () => {
		const events = Array.from({ length: CHANGED_PATHS_MOST + 5 }, (_, index) => edit(`f${index}`))
		const { files, more } = changedFiles([...events, edit("f0")])
		assert.strictEqual(files.length, CHANGED_PATHS_MOST)
		assert.strictEqual(files[0]?.edits, 2)
		assert.isTrue(more)
	})
})
