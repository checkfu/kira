import { assert, describe, it } from "vitest"
import { bundled, insideOf } from "../src/DocDownload.ts"

const DOCS = [
	{ id: "top", title: "Plan", home: null },
	{ id: "a", title: "Part A", home: "doc:top" },
	{ id: "other", title: "Other", home: null },
	{ id: "b", title: "Part B", home: "doc:top" },
	{ id: "a1", title: "Detail", home: "doc:a" },
	{ id: "onIssue", title: "Notes", home: "issue:top" },
]

describe("downloading a doc with the docs inside it", () => {
	it("lists the docs inside, each before its own, with its depth", () => {
		assert.deepStrictEqual(insideOf(DOCS, "top"), [
			{ id: "a", title: "Part A", depth: 1 },
			{ id: "a1", title: "Detail", depth: 2 },
			{ id: "b", title: "Part B", depth: 1 },
		])
		assert.deepStrictEqual(insideOf(DOCS, "other"), [])
	})

	it("writes one file: the text, then each doc under its title", () => {
		assert.strictEqual(bundled("Hello.\n", []), "Hello.\n")
		assert.strictEqual(
			bundled("Hello.", [
				{ title: "Part A", depth: 1, text: "First.\n" },
				{ title: "Detail", depth: 2, text: "" },
			]),
			"Hello.\n\n---\n\n# Part A\n\nFirst.\n\n---\n\n## Detail\n",
		)
	})
})
