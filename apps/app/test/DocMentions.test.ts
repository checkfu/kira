import { assert, describe, it } from "vitest"
import { asEdited } from "../src/doc/Items.ts"
import {
	issueTitlesByKey,
	namedMentions,
	readMentions,
	withKeys,
	withoutKeys,
	writtenMentions,
} from "../src/doc/Mentions.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// A doc keeps a mention as the member's email; the editor holds it as one mention, drawn by name.

const PEOPLE = [
	{ email: "ada@example.com", name: "Ada" },
	{ email: "ben@example.com", name: "Ben Ruiz" },
]
const read = (text: string) => readMentions(fromMarkdown(text))

describe("a person named in a doc's text", () => {
	it("is one mention in the editor, and the address again in the text", () => {
		const text = "Ask @ada@example.com, then @Ben@Example.com.\n"
		const blocks = read(text)
		assert.deepStrictEqual(
			blocks[0]?.content.map((inline) => [inline.text, inline.mention?.id ?? null]),
			[
				["Ask ", null],
				["ada@example.com", "ada@example.com"],
				[", then ", null],
				["ben@example.com", "ben@example.com"],
				[".", null],
			],
		)
		assert.strictEqual(
			toMarkdown(writtenMentions(blocks)),
			"Ask @ada@example.com, then @ben@example.com.",
		)
	})

	it("is drawn by the name the person has now; a stranger's address stays as written", () => {
		const blocks = namedMentions(read("@ada@example.com and @zed@example.com\n"), PEOPLE)
		assert.deepStrictEqual(
			blocks[0]?.content
				.filter((inline) => inline.mention !== undefined)
				.map((inline) => inline.text),
			["Ada", "zed@example.com"],
		)
		// drawn by name or not, the text kept is the same
		assert.strictEqual(toMarkdown(writtenMentions(blocks)), "@ada@example.com and @zed@example.com")
	})

	it("leaves code, links and plain addresses alone, and reading is no edit", () => {
		const text = [
			"Mail ada@example.com or see [@ada@example.com](https://example.com).",
			"`@ada@example.com`",
			"```\n@ada@example.com\n```",
		].join("\n\n")
		const blocks = read(text)
		assert.isFalse(
			blocks.some((block) => block.content.some((inline) => inline.mention !== undefined)),
		)
		for (const each of ["Ask @ada@example.com.", "- item for @ben@example.com", text]) {
			assert.strictEqual(asEdited(asEdited(each)), asEdited(each), each)
		}
		assert.strictEqual(asEdited("Ask @ada@example.com."), "Ask @ada@example.com.")
	})
})

describe("another doc named in a doc's text", () => {
	const ID = `doc_${"a".repeat(32)}`
	const said = `See [@Launch plan](/doc/${ID}) first.`

	it("is kept as a link to it, read back as that doc, and written back the same", () => {
		const blocks = readMentions(fromMarkdown(said))
		const named = blocks[0]?.content.find((inline) => inline.mention !== undefined)
		assert.deepStrictEqual(named?.mention, {
			kind: "page",
			id: ID,
			label: "Launch plan",
			href: `/doc/${ID}`,
		})
		assert.strictEqual(toMarkdown(writtenMentions(blocks)).trim(), said)
	})

	it("is drawn with the title the doc has now, and written with it", () => {
		const renamed = namedMentions(readMentions(fromMarkdown(said)), [], new Map([[ID, "Plan B"]]))
		assert.strictEqual(
			renamed[0]?.content.map((inline) => inline.text).join(""),
			"See Plan B first.",
		)
		assert.strictEqual(
			toMarkdown(writtenMentions(renamed)).trim(),
			`See [@Plan B](/doc/${ID}) first.`,
		)
	})

	it("is drawn with the icon the doc has now, which is never in the text", () => {
		const drawnWith = (blocks: Parameters<typeof namedMentions>[0], icons: Map<string, string>) =>
			namedMentions(blocks, [], new Map([[ID, "Plan B"]]), new Map(), icons)
		const iconOf = (blocks: ReturnType<typeof drawnWith>) =>
			blocks[0]?.content.find((inline) => inline.mention !== undefined)?.mention?.icon
		const drawn = drawnWith(readMentions(fromMarkdown(said)), new Map([[ID, "🚀"]]))
		assert.strictEqual(iconOf(drawn), "🚀")
		assert.notInclude(toMarkdown(writtenMentions(drawn)), "🚀")
		// taken off since: not drawn from the block the editor handed back with it
		assert.isUndefined(iconOf(drawnWith(drawn, new Map())))
	})

	it("alone on its line stays a name in the text, not a card", () => {
		const alone = readMentions(fromMarkdown(`[@Launch plan](/doc/${ID})`))
		assert.strictEqual(alone[0]?.content[0]?.mention?.kind, "page")
		assert.strictEqual(alone[0]?.content[0]?.href, undefined)
		// a plain link to a doc, with no @, is left as a link: a line of one is the doc's card
		const card = readMentions(fromMarkdown(`[Launch plan](/doc/${ID})`))
		assert.strictEqual(card[0]?.content[0]?.mention, undefined)
	})
})

describe("a project named in a doc's text", () => {
	const said = "Part of [@Launch](/project/p1) now."

	it("is kept as a link to it, read back as that project, and drawn by the name it has now", () => {
		const blocks = readMentions(fromMarkdown(said))
		const named = blocks[0]?.content.find((inline) => inline.mention !== undefined)
		assert.deepStrictEqual(named?.mention, {
			kind: "project",
			id: "p1",
			label: "Launch",
			href: "/project/p1",
		})
		assert.strictEqual(toMarkdown(writtenMentions(blocks)).trim(), said)
		const renamed = namedMentions(
			blocks,
			[],
			new Map(),
			new Map(),
			new Map(),
			new Map([["p1", "Liftoff"]]),
		)
		assert.strictEqual(
			toMarkdown(writtenMentions(renamed)).trim(),
			"Part of [@Liftoff](/project/p1) now.",
		)
	})
})

describe("an issue named in a doc's text", () => {
	const ISSUES = new Map([["KIR-2", "Crash on export"]])

	it("is kept as a link by its key, read back as that issue, and written back the same", () => {
		const text = "Blocked by [KIR-2](/issue/KIR-2) for now."
		const blocks = read(text)
		assert.deepStrictEqual(
			blocks[0]?.content.map((inline) => [inline.text, inline.mention?.kind ?? null]),
			[
				["Blocked by ", null],
				["KIR-2", "issue"],
				[" for now.", null],
			],
		)
		assert.strictEqual(toMarkdown(writtenMentions(blocks)), text)
		assert.strictEqual(asEdited(asEdited(text)), asEdited(text))
	})

	// SEEN (KIR-1380): a key written before the prefix was renamed was drawn with no title
	it("written with a prefix the workspace had before, is drawn with its title too", () => {
		const titles = issueTitlesByKey([{ number: 2, title: "Crash on export" }], ["KRA", "KIR"])
		const blocks = namedMentions(read("See [KIR-2](/issue/KIR-2).\n"), [], new Map(), titles)
		assert.strictEqual(blocks[0]?.content[1]?.text, "KIR-2 Crash on export")
		assert.strictEqual(titles.get("KRA-2"), "Crash on export")
	})

	it("is drawn as its key and the title it has now, and written as its key", () => {
		const blocks = namedMentions(read("See [KIR-2](/issue/KIR-2).\n"), [], new Map(), ISSUES)
		assert.strictEqual(blocks[0]?.content[1]?.text, "KIR-2 Crash on export")
		assert.strictEqual(toMarkdown(writtenMentions(blocks)), "See [KIR-2](/issue/KIR-2).")
	})

	it("alone on its line stays the link its card is drawn from; other links stay links", () => {
		const alone = read("[KIR-2](/issue/KIR-2)")
		assert.strictEqual(alone[0]?.content[0]?.mention, undefined)
		assert.strictEqual(alone[0]?.content[0]?.href, "/issue/KIR-2")
		const others = read(
			"See [the bug](/issue/KIR-2) and [KIR-3](https://elsewhere.example/issue/KIR-3).",
		)
		assert.isFalse(others[0]?.content.some((inline) => inline.mention !== undefined))
	})
})

describe("a date named in a doc's text", () => {
	const said =
		"Due [@Dec 16](/date/2026-12-16), then [@Dec 17, 3:00 PM](/date/2026-12-17T23:00:00.000Z).\n"

	it("is kept as a link to its day or instant, read back as a date, and written back the same", () => {
		const blocks = readMentions(fromMarkdown(said))
		const dates = blocks[0]?.content.flatMap((inline) =>
			inline.mention === undefined ? [] : [inline.mention],
		)
		// no address of its own: a chip drawn as a date, not a link to a page that is not there
		assert.deepStrictEqual(dates, [
			{ kind: "date", id: "2026-12-16", label: "Dec 16" },
			{ kind: "date", id: "2026-12-17T23:00:00.000Z", label: "Dec 17, 3:00 PM" },
		])
		assert.strictEqual(toMarkdown(writtenMentions(blocks)).trim(), said.trim())
	})

	it("is written as that link when the editor makes it, and drawn by the words it was made with", () => {
		const made: Block = {
			id: "b1",
			type: "paragraph",
			content: [
				{ text: "Due " },
				{ text: "Dec 16", mention: { kind: "date", id: "2026-12-16", label: "Dec 16" } },
			],
		}
		assert.strictEqual(
			toMarkdown(writtenMentions([made])).trim(),
			"Due [@Dec 16](/date/2026-12-16)",
		)
		assert.deepStrictEqual(namedMentions([made], []), [made])
	})

	it("leaves a link that only looks like one, and code, as it was", () => {
		for (const text of [
			"[@Soon](/date/soon)",
			"[Dec 16](/date/2026-12-16)",
			"[@Dec 16](https://elsewhere.example/date/2026-12-16)",
			"`[@Dec 16](/date/2026-12-16)`",
		]) {
			const blocks = read(text)
			assert.isFalse(
				blocks[0]?.content.some((inline) => inline.mention !== undefined),
				text,
			)
		}
	})
})

// KIR-1053: a key typed bare in words links to its issue, as chat links one, and stays as typed
describe("an issue's key written bare in a doc's words", () => {
	it("is drawn as a link to the issue; another prefix, a longer word, code and a key alone stay", () => {
		const blocks = withKeys(
			read("See KIR-12 and KIR-3, not ABC-1 or XKIR-4 or KIR-5x.\n\n`KIR-6`\n\nKIR-7\n"),
			"KIR",
		)
		assert.deepStrictEqual(
			blocks[0]?.content.map((inline) => [inline.text, inline.href ?? null]),
			[
				["See ", null],
				["KIR-12", "/issue/KIR-12"],
				[" and ", null],
				["KIR-3", "/issue/KIR-3"],
				[", not ABC-1 or XKIR-4 or KIR-5x.", null],
			],
		)
		assert.isUndefined(blocks[1]?.content[0]?.href)
		// a line that is a key alone is left as typed: a link alone would be drawn as a card
		assert.isUndefined(blocks[2]?.content[0]?.href)
	})

	it("is bare again in a line nobody edited, and a link in a line that was edited", () => {
		const kept = read("See KIR-12 here.\n\nAnd KIR-3 there.\n")
		const drawn = withKeys(kept, "KIR")
		const [first, second] = drawn
		assert.isDefined(first)
		assert.isDefined(second)
		const edited = [first, { ...second, content: [...second.content, { text: " Done." }] }]
		const back = withoutKeys(edited, kept, "KIR")
		assert.strictEqual(
			toMarkdown(writtenMentions(back)),
			"See KIR-12 here.\n\nAnd [KIR-3](/issue/KIR-3) there. Done.",
		)
	})
})
