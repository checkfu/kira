import { assert, describe, it } from "vitest"
import { markdownDoc } from "../src/DocImport.ts"
import { fromMarkdown } from "../src/ui/uicontext/components/Blocks.ts"

// A markdown file becomes a doc: its first heading is the title, the file's name stands in without one.

describe("a markdown file as a doc", () => {
	it("takes the first heading as the title and leaves it out of the text", () => {
		assert.deepStrictEqual(
			markdownDoc("plan.md", "# Launch plan\n\nFirst words.\n\n## Later\n\nMore.\n"),
			{
				title: "Launch plan",
				text: "First words.\n\n## Later\n\nMore.\n",
			},
		)
	})

	it("takes the file's name, without its extension, when the text opens with anything else", () => {
		assert.deepStrictEqual(markdownDoc("Weekly notes.md", "Just words.\n\n# A heading below\n"), {
			title: "Weekly notes",
			text: "Just words.\n\n# A heading below\n",
		})
		assert.strictEqual(markdownDoc("notes.markdown", "").title, "notes")
		assert.strictEqual(markdownDoc("README", "x").title, "README")
	})

	it("reads past a blank line or two, and line endings of any kind, before the heading", () => {
		assert.deepStrictEqual(markdownDoc("a.md", "\r\n\r\n# Title here\r\nBody line\r\n"), {
			title: "Title here",
			text: "Body line\n",
		})
	})

	it("keeps a heading's own marks out of the title, and a title within the limit", () => {
		for (const [heading, title] of [
			["Learning C#", "Learning C#"],
			["F#  ", "F#"],
			["Learning C# ###", "Learning C#"],
			["Spaced ###", "Spaced"],
		] as const) {
			assert.deepStrictEqual(markdownDoc("a.md", "# " + heading + "\n\nBody"), {
				title,
				text: "Body",
			})
		}
		assert.strictEqual(markdownDoc("a.md", "#   Spaced  title  #\n").title, "Spaced title")
		assert.strictEqual(markdownDoc("a.md", `# ${"x".repeat(400)}\n`).title.length, 256)
	})

	it("is not fooled by a second-level heading or a heading in a code block first", () => {
		assert.strictEqual(markdownDoc("a.md", "## Not the title\n").title, "a")
		assert.strictEqual(markdownDoc("a.md", "```\n# comment\n```\n").title, "a")
	})

	it("gives a name that is only an extension, or nothing, a title all the same", () => {
		assert.strictEqual(markdownDoc(".md", "").title, "Untitled")
		assert.strictEqual(markdownDoc("", "").title, "Untitled")
	})

	// SEEN 2026-12-19 (KIR-1354): front matter was drawn as a paragraph between two rules and the file's
	// name was the title; a picture beside the file became the words "!pic"
	it("takes front matter off, its title naming the doc, and keeps a picture it can't show as one to choose", () => {
		const file = [
			"---",
			'title: "Front matter title"',
			"tags: [a, b]",
			"---",
			"",
			"First words.",
			"",
			"![pic](./images/pic.png)",
			"",
		].join("\n")
		const doc = markdownDoc("notes.md", file)
		assert.deepStrictEqual(doc, {
			title: "Front matter title",
			text: "First words.\n\n![pic](./images/pic.png)\n",
		})
		const blocks = fromMarkdown(doc.text, () => "b")
		assert.deepStrictEqual(
			blocks.map((block) => [
				block.type,
				block.image?.src,
				block.content.map((run) => run.text).join(""),
			]),
			[
				["paragraph", undefined, "First words."],
				["image", "./images/pic.png", "pic"],
			],
		)
		// a rule that opens the text, with words under it, is the doc's
		assert.strictEqual(
			markdownDoc("a.md", "---\nJust a rule above words.\n---\n").text,
			"---\nJust a rule above words.\n---\n",
		)
	})
})
