import { assert, describe, it } from "vitest"
import { docsAbove } from "../src/doc/Above.ts"

describe("the docs a doc sits inside", () => {
	const docs = [
		{ id: "top", title: "Handbook", home: null },
		{ id: "mid", title: "", home: "doc:top" },
		{ id: "leaf", title: "Leave", home: "doc:mid" },
		{ id: "on", title: "Notes", home: "issue:i1" },
		{ id: "lost", title: "Lost", home: "doc:archived" },
	]

	it("are named the top first, an untitled one as Untitled", () => {
		assert.deepStrictEqual(docsAbove(docs, "leaf"), [
			{ id: "top", title: "Handbook" },
			{ id: "mid", title: "Untitled" },
		])
	})

	it("are none for a doc at the top, on an issue, or under one the list doesn't hold", () => {
		assert.deepStrictEqual(docsAbove(docs, "top"), [])
		assert.deepStrictEqual(docsAbove(docs, "on"), [])
		assert.deepStrictEqual(docsAbove(docs, "lost"), [])
		assert.deepStrictEqual(docsAbove(docs, "unknown"), [])
	})

	it("end where a loop would begin", () => {
		const looped = [
			{ id: "a", title: "A", home: "doc:b" },
			{ id: "b", title: "B", home: "doc:a" },
		]
		assert.deepStrictEqual(docsAbove(looped, "a"), [{ id: "b", title: "B" }])
	})
})
