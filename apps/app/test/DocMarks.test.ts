import { assert, describe, it } from "vitest"
import type { Block, Inline, Mark } from "../src/ui/uicontext/components/Blocks.ts"
import {
	fromMarkdown,
	insertAt,
	normalize,
	setLink,
	toggleMark,
	toMarkdown,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Range } from "../src/ui/uicontext/components/domain/TextRange.ts"

// SEEN on live: on one line of a doc, three words marked one after another (the first bold, the
// second italic, the third a link) came back after a reload as literal asterisks and brackets,
// the link dead. A doc's text is kept as Markdown: these hold that every line of marked words is
// written so that reading it gives back the same words with the same marks.

const HREF = "https://example.com"

/** The kinds of run a line holds, each as the editor's model says it. */
const KINDS: ReadonlyArray<readonly [string, (text: string) => Inline]> = [
	["plain", (text) => ({ text })],
	["bold", (text) => ({ text, marks: ["bold"] })],
	["italic", (text) => ({ text, marks: ["italic"] })],
	["bold italic", (text) => ({ text, marks: ["bold", "italic"] })],
	["strike", (text) => ({ text, marks: ["strike"] })],
	["code", (text) => ({ text, marks: ["code"] })],
	["link", (text) => ({ text, href: HREF })],
	["bold link", (text) => ({ text, marks: ["bold"], href: HREF })],
]

const WORDS = ["one", "two", "three"]

const line = (content: ReadonlyArray<Inline>): Block => ({ id: "a", type: "paragraph", content })

/** A line written as a doc keeps it, then read back as a reload reads it. */
const reloaded = (content: ReadonlyArray<Inline>): ReadonlyArray<Inline> =>
	fromMarkdown(toMarkdown([line(content)]), () => "a")[0]?.content ?? []

/** Every line of `size` runs, one kind each, with nothing or a plain space between them. */
const lines = (
	size: number,
): ReadonlyArray<{ readonly name: string; readonly content: ReadonlyArray<Inline> }> => {
	if (size === 0) {
		return [{ name: "", content: [] }]
	}
	return lines(size - 1).flatMap((before) =>
		KINDS.flatMap(([kind, make]) =>
			(size === 1 ? [""] : ["", " "]).map((gap) => ({
				name: `${before.name}${gap === "" ? "" : " + space"}${size === 1 ? "" : " + "}${kind}`,
				content: [
					...before.content,
					...(gap === "" ? [] : [{ text: gap }]),
					make(WORDS[size - 1]!),
				],
			})),
		),
	)
}

const UNWRITABLE = "bold italic + bold + bold italic"

const range = (from: number, to: number): Range => ({
	anchor: { block: "a", offset: from },
	focus: { block: "a", offset: to },
})

const kept = (content: ReadonlyArray<Inline>) =>
	normalize(content).map((inline) => ({
		text: inline.text,
		marks: [...(inline.marks ?? [])].toSorted(),
		href: inline.href,
	}))

describe("marked words on one line, written and read back", () => {
	it("every pairing of plain, bold, italic, both, strike, code and link, with or without a space, comes back the same", () => {
		for (const { name, content } of lines(2)) {
			assert.deepStrictEqual(
				kept(reloaded(content)),
				kept(content),
				`${name}: ${toMarkdown([line(content)])}`,
			)
		}
	})

	it("every run of three such words comes back the same, but one Markdown can't write", () => {
		for (const { name, content } of lines(3)) {
			if (name === UNWRITABLE) {
				// all three bold, the outer two italic, nothing between: italic stops and starts again
				// inside one word under the bold around it, and no Markdown says that. The line is
				// written without the italic, never as literal delimiters.
				assert.deepStrictEqual(
					kept(reloaded(content)),
					kept([{ text: "onetwothree", marks: ["bold"] }]),
				)
				continue
			}
			assert.deepStrictEqual(
				kept(reloaded(content)),
				kept(content),
				`${name}: ${toMarkdown([line(content)])}`,
			)
		}
	})

	it("a space marked along with a word comes back as the word marked, the space plain", () => {
		// a double-click on Windows takes the space after the word with it, and Markdown has no
		// way to write a mark that starts or ends on a space
		const cases: ReadonlyArray<readonly [ReadonlyArray<Inline>, ReadonlyArray<Inline>]> = [
			[
				[
					{ text: "one ", marks: ["bold"] },
					{ text: "two ", marks: ["italic"] },
					{ text: "three", href: HREF },
				],
				[
					{ text: "one", marks: ["bold"] },
					{ text: " " },
					{ text: "two", marks: ["italic"] },
					{ text: " " },
					{ text: "three", href: HREF },
				],
			],
			[
				[
					{ text: "one" },
					{ text: " two", marks: ["bold"] },
					{ text: " three ", marks: ["italic"] },
					{ text: "four" },
				],
				[
					{ text: "one " },
					{ text: "two", marks: ["bold"] },
					{ text: " " },
					{ text: "three", marks: ["italic"] },
					{ text: " four" },
				],
			],
			[
				[
					{ text: "one", marks: ["bold"] },
					{ text: " ", marks: ["bold", "italic"] },
					{ text: "two", marks: ["italic"] },
				],
				[{ text: "one", marks: ["bold"] }, { text: " " }, { text: "two", marks: ["italic"] }],
			],
		]
		for (const [content, back] of cases) {
			assert.deepStrictEqual(kept(reloaded(content)), kept(back), toMarkdown([line(content)]))
		}
	})

	it("is written the same again once read back: a second save changes nothing", () => {
		for (const { content } of lines(2)) {
			const written = toMarkdown([line(content)])
			assert.strictEqual(toMarkdown(fromMarkdown(written, () => "a")), written)
		}
	})
})

/** The line the tester marked: three words, 28 characters. */
const TYPED: ReadonlyArray<Block> = [line([{ text: "boldword italicword linkword" }])]

/** One edit a person makes on the line: a mark toggled or a link set on a range, or a word typed with a mark on. */
type Edit = readonly [name: string, edit: (blocks: ReadonlyArray<Block>) => ReadonlyArray<Block>]

/** Bold and italic toggled (on, or off where all of it has it) and a link set, on every range between these places. */
const editsAt = (places: ReadonlyArray<number>, link: boolean): ReadonlyArray<Edit> => [
	...places.flatMap((from) =>
		places
			.filter((to) => to > from)
			.flatMap((to): ReadonlyArray<Edit> => [
				[`bold ${from}-${to}`, (blocks) => toggleMark(blocks, range(from, to), "bold")],
				[`italic ${from}-${to}`, (blocks) => toggleMark(blocks, range(from, to), "italic")],
				...(link
					? [
							[
								`link ${from}-${to}`,
								(blocks: ReadonlyArray<Block>) => setLink(blocks, range(from, to), HREF),
							] as const,
						]
					: []),
			]),
	),
	// Cmd+B or Cmd+I with nothing selected, then a word typed: it carries the mark
	...places.flatMap((at) =>
		(["bold", "italic"] as const).map((mark): Edit => [
			`typed ${mark} at ${at}`,
			(blocks) => [
				{
					...blocks[0]!,
					content: insertAt(blocks[0]!.content, at, [{ text: "new", marks: [mark] }]),
				},
			],
		]),
	),
]

/** Each character of a line with its marks and link; a space's marks aside, which Markdown can't keep. */
const characters = (content: ReadonlyArray<Inline>) =>
	content.flatMap((inline) =>
		Array.from(inline.text).map((char) => ({
			char,
			marks: /\s/u.test(char) ? [] : [...(inline.marks ?? [])].toSorted(),
			href: inline.href,
		})),
	)

/** A line's characters as one string, to compare thousands of lines quickly. */
const said = (content: ReadonlyArray<Inline>) =>
	characters(content)
		.map((c) => `${c.char}${c.marks.join("+")}${c.href ?? ""}`)
		.join("|")

describe("marks toggled on and off where words meet, as a person does", () => {
	// SEEN: a lone italic word survives a reload; marks touching or overlapping at the edges of
	// words, toggled on and off there, came back with their closing delimiters in the wrong place

	it("two edits on word edges and spaces, of every kind and order, come back exactly", () => {
		const edits = editsAt([0, 8, 9, 19, 20, 28], true)
		const wrong = edits.flatMap(([first, one]) =>
			edits.flatMap(([second, two]) => {
				const content = two(one(TYPED))[0]!.content
				return said(reloaded(content)) === said(content)
					? []
					: [`${first}, ${second}: ${toMarkdown([line(content)])}`]
			}),
		)
		assert.deepStrictEqual(wrong, [])
	})

	it("bold, then italic, then a link, each on any word-edge range, come back exactly", () => {
		const at = [0, 8, 9, 19, 20, 28]
		const named = (kind: string) => editsAt(at, true).filter(([name]) => name.startsWith(kind))
		const wrong = named("bold").flatMap(([b, one]) =>
			named("italic").flatMap(([i, two]) =>
				named("link").flatMap(([l, three]) => {
					const content = three(two(one(TYPED)))[0]!.content
					return said(reloaded(content)) === said(content)
						? []
						: [`${b}, ${i}, ${l}: ${toMarkdown([line(content)])}`]
				}),
			),
		)
		assert.deepStrictEqual(wrong, [])
	})

	it("inside words too, the text and links come back, no mark is added, and a save reads back as saved", () => {
		// marks that cross inside a word (bold ending in one, italic going on) can have no Markdown;
		// such a line is saved without the mark it can't say, not as literal delimiters
		const edits = editsAt([0, 7, 8, 9, 10, 19, 20, 21, 28], false)
		const wrong = edits.flatMap(([first, one]) =>
			edits.flatMap(([second, two]) => {
				const content = two(one(TYPED))[0]!.content
				const written = toMarkdown([line(content)])
				const back = characters(reloaded(content))
				const was = characters(content)
				const same =
					back.length === was.length &&
					back.every(
						(c, i) =>
							c.char === was[i]!.char &&
							c.href === was[i]!.href &&
							c.marks.every((mark) => was[i]!.marks.includes(mark)),
					) &&
					toMarkdown(fromMarkdown(written, () => "a")) === written
				return same ? [] : [`${first}, ${second}: ${written}`]
			}),
		)
		assert.deepStrictEqual(wrong, [])
	})
})

describe("three words marked as a person marks them: Cmd+B, Cmd+I, Cmd+K", () => {
	const typed = [line([{ text: "boldword italicword linkword" }])]
	/** Bold on the first word, italic on the second, a link on the third: each selection as given. */
	const marked = (first: Range, second: Range, third: Range) => {
		const bold = toggleMark(typed, first, "bold")
		const italic = toggleMark(bold, second, "italic")
		return setLink(italic, third, HREF)
	}
	const three: ReadonlyArray<Inline> = [
		{ text: "boldword", marks: ["bold"] },
		{ text: " " },
		{ text: "italicword", marks: ["italic"] },
		{ text: " " },
		{ text: "linkword", href: HREF },
	]

	it("holds exactly those three marks on those words, before and after a reload", () => {
		const blocks = marked(range(0, 8), range(9, 19), range(20, 28))
		assert.deepStrictEqual(kept(blocks[0]!.content), kept(three))
		assert.deepStrictEqual(kept(reloaded(blocks[0]!.content)), kept(three))
		assert.strictEqual(toMarkdown(blocks), `**boldword** _italicword_ [linkword](${HREF})`)
	})

	it("keeps them through a reload when each selection took the space after its word", () => {
		const blocks = marked(range(0, 9), range(9, 20), range(20, 28))
		assert.deepStrictEqual(kept(reloaded(blocks[0]!.content)), kept(three))
	})

	it("keeps them through a reload when each selection took the space before its word", () => {
		// a link's text may begin with a space; a mark's may not, so the space before the italic word goes plain
		const blocks = marked(range(0, 8), range(8, 19), range(19, 28))
		assert.deepStrictEqual(
			kept(reloaded(blocks[0]!.content)),
			kept([
				{ text: "boldword", marks: ["bold"] },
				{ text: " " },
				{ text: "italicword", marks: ["italic"] },
				{ text: " linkword", href: HREF },
			]),
		)
	})
})

describe("a line saved wrong before this fix", () => {
	const SAVED = "boldword* *italicword [linkword**](https://example.com)"

	it("keeps its link live and its words, and is not made worse by a save", () => {
		// The text holds no opening `**` for the first word and no closing `*` for the second: those
		// marks are not in it to read back. What it does say is a link, and that must work.
		const content = fromMarkdown(SAVED, () => "a")[0]?.content ?? []
		assert.deepStrictEqual(
			kept(content),
			kept([{ text: "boldword* *italicword " }, { text: "linkword**", href: HREF }]),
		)
		const again = toMarkdown(fromMarkdown(SAVED, () => "a"))
		assert.deepStrictEqual(kept(fromMarkdown(again, () => "a")[0]?.content ?? []), kept(content))
		assert.strictEqual(toMarkdown(fromMarkdown(again, () => "a")), again)
	})

	it("an emphasis never reaches into a link's text", () => {
		const content = fromMarkdown(`*one [two*](${HREF})`, () => "a")[0]?.content ?? []
		assert.deepStrictEqual(kept(content), kept([{ text: "*one " }, { text: "two*", href: HREF }]))
	})
})

/** A line of Markdown as a reload reads it. */
const read = (source: string) => kept(fromMarkdown(source, () => "a")[0]?.content ?? [])
const marks = (...m: ReadonlyArray<Mark>) => m

describe("Markdown written by hand or by a bot", () => {
	it("reads the usual ways of marking words", () => {
		assert.deepStrictEqual(
			read("**a** *b* __c__ _d_ ~~e~~ `f`"),
			kept([
				{ text: "a", marks: marks("bold") },
				{ text: " " },
				{ text: "b", marks: marks("italic") },
				{ text: " " },
				{ text: "c", marks: marks("bold") },
				{ text: " " },
				{ text: "d", marks: marks("italic") },
				{ text: " " },
				{ text: "e", marks: marks("strike") },
				{ text: " " },
				{ text: "f", marks: marks("code") },
			]),
		)
		assert.deepStrictEqual(
			read("***both***"),
			kept([{ text: "both", marks: marks("bold", "italic") }]),
		)
		assert.deepStrictEqual(
			read("**bold _both_**"),
			kept([
				{ text: "bold ", marks: marks("bold") },
				{ text: "both", marks: marks("bold", "italic") },
			]),
		)
	})

	it("leaves an underscore inside a word, and a lone star, as text", () => {
		assert.deepStrictEqual(read("snake_case_name"), kept([{ text: "snake_case_name" }]))
		assert.deepStrictEqual(read("2 * 3 * 4"), kept([{ text: "2 * 3 * 4" }]))
		assert.deepStrictEqual(read("** not bold **"), kept([{ text: "** not bold **" }]))
	})
})
