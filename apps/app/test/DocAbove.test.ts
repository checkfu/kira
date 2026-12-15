import { assert, describe, it } from "vitest"
import { docsAbove } from "../src/doc/Above.ts"

describe("the docs a doc sits inside", () => {
	const docs = [
		{ id: "top", title: "Handbook", icon: "📚", home: null },
		{ id: "mid", title: "", icon: null, home: "doc:top" },
		{ id: "leaf", title: "Leave", icon: null, home: "doc:mid" },
		{ id: "on", title: "Notes", icon: null, home: "issue:i1" },
		{ id: "lost", title: "Lost", icon: null, home: "doc:archived" },
	]

	it("are named the top first, an untitled one as Untitled", () => {
		assert.deepStrictEqual(docsAbove(docs, "leaf"), [
			{ id: "top", title: "Handbook", icon: "📚" },
			{ id: "mid", title: "Untitled", icon: null },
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
			{ id: "a", title: "A", icon: null, home: "doc:b" },
			{ id: "b", title: "B", icon: null, home: "doc:a" },
		]
		assert.deepStrictEqual(docsAbove(looped, "a"), [{ id: "b", title: "B", icon: null }])
	})
})
