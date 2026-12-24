import { ADDRESS, bareAddress } from "@kira/board/LinkAddress"
import { Schema } from "effect"
import { readTsv } from "./Tsv.ts"
import { BlockButton } from "./domain/BlockButton.ts"
import { OptionTone } from "./domain/OptionTone.ts"
import { formatBytes } from "./domain/Upload.ts"
import type { Point, Range } from "./domain/TextRange.ts"

// The block model behind Editor: a page is a flat list of blocks, each with an id, a type, inline
// content and an indent (nesting is the indent, as in an outline). Everything here is plain data and
// pure functions, so the editor's Mount, its component, the app, a server and an agent all edit a
// document the same way. Positions are `{ block, offset }`, where offset counts characters in the
// block's text and a mention counts as one.
//
// Markdown goes both ways (`toMarkdown`, `fromMarkdown`), and pasted HTML is read element by element
// into blocks (`fromHtml`): an allow-list of tags and marks, never markup passed through.

export const BlockType = /* @__PURE__ */ Schema.Literals([
	"paragraph",
	"heading1",
	"heading2",
	"heading3",
	"bulleted",
	"numbered",
	"todo",
	"toggle",
	"quote",
	"callout",
	"code",
	"divider",
	/** a picture, with its caption as the block's text */
	"image",
	/** an object the app links in: a page, file, issue or view; shown as a card */
	"embed",
	/** a view of a collection of records, which the app draws (`embed` names the collection) */
	"database",
	/** a table of contents: the document's headings, each a link to it (`headingsOf`) */
	"toc",
	/** a button: its text is the label; pressing it runs `button`'s steps */
	"button",
	/** a table: rows and columns of text (`table`), the first row a header when it says so */
	"table",
])
export type BlockType = typeof BlockType.Type

export const Mark = /* @__PURE__ */ Schema.Literals([
	"bold",
	"italic",
	"underline",
	"strike",
	"code",
])
export type Mark = typeof Mark.Type

/** A person, page, issue, agent or date named inline. */
export const MentionRef = /* @__PURE__ */ Schema.Struct({
	kind: Schema.String,
	id: Schema.String,
	label: Schema.String,
	href: Schema.optional(Schema.String),
	/** a page's icon (an emoji), shown before its title */
	icon: Schema.optional(Schema.String),
})
export type MentionRef = typeof MentionRef.Type

/** A run of text with the same marks, or one mention (its `text` is the label, for reading). */
export const Inline = /* @__PURE__ */ Schema.Struct({
	text: Schema.String,
	marks: Schema.optional(Schema.Array(Mark)),
	href: Schema.optional(Schema.String),
	mention: Schema.optional(MentionRef),
	/** the text's color */
	color: Schema.optional(OptionTone),
	/** a color behind the text, as a highlighter's */
	highlight: Schema.optional(OptionTone),
})
export type Inline = typeof Inline.Type

/** The two ways text takes a color: its own, or behind it. */
export type TextColor = "color" | "highlight"

/**
 * How an embed shows in the page: a file played (video, audio) or read (a PDF) in place, a web page
 * shown in a sandboxed frame (`frame`, an `https://` address: a video host, a design file, a map), or an
 * equation typeset from the TeX in `detail` (`math`).
 */
export const EmbedMedia = /* @__PURE__ */ Schema.Literals([
	"video",
	"audio",
	"pdf",
	"frame",
	"math",
])
export type EmbedMedia = typeof EmbedMedia.Type

export const Embed = /* @__PURE__ */ Schema.Struct({
	kind: Schema.String,
	id: Schema.String,
	title: Schema.String,
	detail: Schema.optional(Schema.String),
	href: Schema.optional(Schema.String),
	/** the file at `href` plays or opens in the page, above its card; without it, only the card shows. `math` shows `detail` as an equation and no card. */
	media: Schema.optional(EmbedMedia),
	/** where `media` loads from, when that is not `href`: an address that shows the file, where `href` downloads it */
	src: Schema.optional(Schema.String),
	/** a file the app is still storing: `href` is a local preview until `storedFile` gives its address */
	uploading: Schema.optional(Schema.Boolean),
	/** another page of the app, shown as a line of the text in place of a card: a page's outline and its name */
	line: Schema.optional(Schema.Boolean),
	/** what the card offers to do, as small buttons under it: a press comes in as `RequestedEmbedAction` */
	actions: Schema.optional(
		Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
	),
})
export type Embed = typeof Embed.Type

/** An image block's picture. */
export const BlockImage = /* @__PURE__ */ Schema.Struct({
	/** the picture's address; while it uploads, a local preview */
	src: Schema.String,
	/** what the picture shows, for people who can't see it */
	alt: Schema.optional(Schema.String),
	/** the picture's natural size, so the page keeps its place while it loads */
	width: Schema.optional(Schema.Finite),
	height: Schema.optional(Schema.Finite),
	/** the app is still storing it: shown dimmed, with "Uploading…" */
	uploading: Schema.optional(Schema.Boolean),
})
export type BlockImage = typeof BlockImage.Type

/** A table block's cells, row by row; every row has as many cells as the first. */
export const BlockTable = /* @__PURE__ */ Schema.Struct({
	rows: Schema.Array(Schema.Array(Schema.Array(Inline))),
	/** the first row names the columns */
	header: Schema.optional(Schema.Boolean),
})
export type BlockTable = typeof BlockTable.Type

export const Block = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	type: BlockType,
	content: Schema.Array(Inline),
	/** nesting depth: a list item under the one before it, or a toggle's children */
	indent: Schema.optional(Schema.Finite),
	/** to-do */
	checked: Schema.optional(Schema.Boolean),
	/** numbered: the number a list counts from, where it isn't 1 ("3. Deploy") */
	start: Schema.optional(Schema.Int),
	/** toggle, or a heading that folds: its children are hidden */
	collapsed: Schema.optional(Schema.Boolean),
	/** heading: it folds the blocks nested under it, as a toggle does */
	toggle: Schema.optional(Schema.Boolean),
	/** code */
	language: Schema.optional(Schema.String),
	/** embed; a database block's collection */
	embed: Schema.optional(Embed),
	/** image; without one, the block offers to add a picture */
	image: Schema.optional(BlockImage),
	/** a color the person gave the block: its text, or a callout's background */
	color: Schema.optional(OptionTone),
	/**
	 * side by side: the column (from 0) the block sits in. A run of blocks with a column, in order of
	 * their columns, is laid out as columns (`columnRuns`); the next block without one goes below.
	 */
	column: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
	/**
	 * the synced block it belongs to: a run of blocks with the same id is one synced block, alike on
	 * every page that holds it (`syncedRuns`, `withSynced`). A line down its side marks it.
	 */
	synced: Schema.optional(Schema.String),
	/** a button block's steps */
	button: Schema.optional(BlockButton),
	/** a table block's cells */
	table: Schema.optional(BlockTable),
	/** what its note in Markdown says that this editor doesn't know: written back as it was read */
	note: Schema.optional(Schema.String),
})
export type Block = typeof Block.Type

/** The colors a block can take: the choice palette records use. */
export const BlockColor = OptionTone
export type BlockColor = OptionTone

export { Point, Range } from "./domain/TextRange.ts"

/** The result of an edit: the new blocks and where the caret goes. */
export interface Edit {
	readonly blocks: ReadonlyArray<Block>
	readonly caret: Point
}

export type MakeId = () => string

/** A Schema type with its fields writable, for building one field at a time. */
export type Draft<T> = { -readonly [K in keyof T]: T[K] }

/** A run of text; marks and a link only when it has them. */
export const run = (text: string, marks: ReadonlyArray<Mark> = [], href?: string): Inline => {
	const inline: Draft<Inline> = { text }
	if (marks.length > 0) {
		inline.marks = marks
	}
	if (href !== undefined) {
		inline.href = href
	}
	return inline
}

/** A mention, with a link only when it has one. */
export const mentionRef = (
	kind: string,
	id: string,
	label: string,
	href?: string | null,
	icon?: string | null,
): MentionRef => {
	const ref: Draft<MentionRef> = { kind, id, label }
	if (href !== undefined && href !== null) {
		ref.href = href
	}
	if (icon !== undefined && icon !== null && icon !== "") {
		ref.icon = icon
	}
	return ref
}

export interface BlockExtra {
	readonly indent?: number | undefined
	readonly checked?: boolean | undefined
	readonly collapsed?: boolean | undefined
	readonly toggle?: boolean | undefined
	readonly language?: string | undefined
	readonly embed?: Embed | undefined
	readonly image?: BlockImage | undefined
	readonly color?: BlockColor | undefined
	readonly column?: number | undefined
}

/** A block, with the optional fields only when they mean something. */
export const makeBlock = (
	id: string,
	type: BlockType,
	content: ReadonlyArray<Inline>,
	extra: BlockExtra = {},
): Block => {
	const block: Draft<Block> = { id, type, content }
	if (extra.indent !== undefined && extra.indent > 0) {
		block.indent = extra.indent
	}
	if (extra.checked !== undefined) {
		block.checked = extra.checked
	}
	if (extra.collapsed !== undefined) {
		block.collapsed = extra.collapsed
	}
	if (extra.toggle === true) {
		block.toggle = true
	}
	if (extra.language !== undefined) {
		block.language = extra.language
	}
	if (extra.embed !== undefined) {
		block.embed = extra.embed
	}
	if (extra.image !== undefined) {
		block.image = extra.image
	}
	if (extra.color !== undefined) {
		block.color = extra.color
	}
	if (extra.column !== undefined) {
		block.column = extra.column
	}
	return block
}

/** `block`, in the same column as `from` (when `from` is in one). */
export const inColumnOf = (from: Block | undefined, block: Block): Block =>
	from?.column === undefined ? block : { ...block, column: from.column }

let counter = 0
// a phone's JavaScript engine may have no crypto
const platformCrypto = () =>
	(globalThis as { readonly crypto?: { readonly randomUUID?: () => string } }).crypto
/** A fresh block id. Random, so two people's new blocks never collide. */
export const newBlockId: MakeId = () => {
	counter += 1
	const crypto = platformCrypto()
	const random =
		crypto?.randomUUID === undefined
			? Math.random().toString(36).slice(2, 10)
			: crypto.randomUUID().slice(0, 8)
	return `b${Date.now().toString(36)}${counter.toString(36)}${random}`
}

export const MAX_INDENT = 6

// ---------------------------------------------------------------------------
// Inline content
// ---------------------------------------------------------------------------

export const inlineLength = (inline: Inline) =>
	inline.mention === undefined ? inline.text.length : 1
export const contentLength = (content: ReadonlyArray<Inline>) =>
	content.reduce((total, inline) => total + inlineLength(inline), 0)

/** The element id of the block `id` on its page: what a link to the block ends in, after `#`. */
export const blockElementId = (id: string) => `block-${id}`

/** The block's text; a mention reads as its label. */
export const plainText = (content: ReadonlyArray<Inline>) =>
	content.map((inline) => inline.text).join("")

/** Stands for a mention in offset text: one character, as the caret counts it. */
export const MENTION_CHAR = "\uFFFC"

/** The text as offsets see it: a mention is one placeholder character. */
export const offsetText = (content: ReadonlyArray<Inline>) =>
	content.map((inline) => (inline.mention === undefined ? inline.text : MENTION_CHAR)).join("")

const sameMarks = (a: Inline, b: Inline) => {
	const am = [...(a.marks ?? [])].sort().join()
	const bm = [...(b.marks ?? [])].sort().join()
	return am === bm && a.href === b.href && a.color === b.color && a.highlight === b.highlight
}

const tidy = (inline: Inline): Inline => {
	const marks = inline.marks === undefined ? [] : [...new Set(inline.marks)].sort()
	const out: Draft<Inline> = { ...run(inline.text, marks, inline.href) }
	if (inline.mention !== undefined) {
		out.mention = inline.mention
	}
	if (inline.color !== undefined) {
		out.color = inline.color
	}
	if (inline.highlight !== undefined) {
		out.highlight = inline.highlight
	}
	return out
}

/** Drops empty runs and joins neighbours with the same marks. */
export const normalize = (content: ReadonlyArray<Inline>): ReadonlyArray<Inline> => {
	const out: Array<Inline> = []
	for (const raw of content) {
		const inline = tidy(raw)
		if (inline.mention === undefined && inline.text === "") {
			continue
		}
		const last = out.at(-1)
		if (
			last !== undefined &&
			last.mention === undefined &&
			inline.mention === undefined &&
			sameMarks(last, inline)
		) {
			out[out.length - 1] = { ...last, text: last.text + inline.text }
		} else {
			out.push(inline)
		}
	}
	return out
}

/** The content between two offsets. */
export const slice = (
	content: ReadonlyArray<Inline>,
	from: number,
	to = Number.POSITIVE_INFINITY,
) => {
	const out: Array<Inline> = []
	let at = 0
	for (const inline of content) {
		const length = inlineLength(inline)
		const start = Math.max(from, at)
		const end = Math.min(to, at + length)
		if (end > start) {
			out.push(
				inline.mention === undefined
					? { ...inline, text: inline.text.slice(start - at, end - at) }
					: inline,
			)
		}
		at += length
	}
	return normalize(out)
}

/** Inserts inline content at an offset. */
export const insertAt = (
	content: ReadonlyArray<Inline>,
	offset: number,
	inserted: ReadonlyArray<Inline>,
) => normalize([...slice(content, 0, offset), ...inserted, ...slice(content, offset)])

/** The marks of the character before an offset (what typing there continues). */
export const marksAt = (content: ReadonlyArray<Inline>, offset: number): ReadonlyArray<Mark> => {
	const before = slice(content, Math.max(0, offset - 1), offset)[0]
	return before === undefined || before.mention !== undefined ? [] : (before.marks ?? [])
}

const mapRange = (
	content: ReadonlyArray<Inline>,
	from: number,
	to: number,
	f: (inline: Inline) => Inline,
): ReadonlyArray<Inline> =>
	normalize([
		...slice(content, 0, from),
		...slice(content, from, to).map((i) => (i.mention ? i : f(i))),
		...slice(content, to),
	])

const hasMark = (inline: Inline, mark: Mark) => (inline.marks ?? []).includes(mark)

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

/** A mention of someone: a person or an agent, drawn as a chip; anything else is a link. */
export const isPerson = (mention: MentionRef) =>
	mention.kind === "person" || mention.kind === "agent" || mention.kind === "user"

export const isTextBlock = (block: Block) =>
	block.type !== "divider" &&
	block.type !== "embed" &&
	block.type !== "database" &&
	block.type !== "toc" &&
	block.type !== "button" &&
	block.type !== "table"
/**
 * The card just before `id` in its column (a database, an embed, a table of contents, a button):
 * Backspace at the start of a line chooses it rather than taking it away at once. Undefined for
 * anything else, a divider included.
 */
export const cardBefore = (blocks: ReadonlyArray<Block>, id: string): Block | undefined => {
	const index = indexOf(blocks, id)
	const block = blocks[index]
	const previous = blocks[index - 1]
	return block !== undefined &&
		previous !== undefined &&
		previous.column === block.column &&
		!isTextBlock(previous) &&
		previous.type !== "divider"
		? previous
		: undefined
}
/** A heading as a table of contents lists it: 1 for the biggest. */
export interface Heading {
	readonly id: string
	readonly level: 1 | 2 | 3
	readonly text: string
}

/** The document's headings in order, leaving out empty ones: what a `toc` block lists. */
export const headingsOf = (blocks: ReadonlyArray<Block>): ReadonlyArray<Heading> =>
	blocks.flatMap((block) => {
		const level =
			block.type === "heading1"
				? 1
				: block.type === "heading2"
					? 2
					: block.type === "heading3"
						? 3
						: undefined
		const text = level === undefined ? "" : plainText(block.content).trim()
		return level === undefined || text === "" ? [] : [{ id: block.id, level, text }]
	})

export const isListLike = (type: BlockType) =>
	type === "bulleted" || type === "numbered" || type === "todo" || type === "toggle"
export const indentOf = (block: Block) => block.indent ?? 0

/** The indent of the block at `index`, or 0 past the ends. */
const indentAt = (blocks: ReadonlyArray<Block>, index: number) => {
	const block = blocks[index]
	return block === undefined ? 0 : indentOf(block)
}

export const isHeadingType = (type: BlockType) =>
	type === "heading1" || type === "heading2" || type === "heading3"

/** Whether the block opens and closes on the blocks nested under it: a toggle, or a heading that folds. */
export const folds = (block: Block) =>
	block.type === "toggle" || (block.toggle === true && isHeadingType(block.type))

export const paragraph = (id: string, text = ""): Block => ({
	id,
	type: "paragraph",
	content: text === "" ? [] : [{ text }],
})

/** An empty document still has one line to type on. */
export const ensureLine = (
	blocks: ReadonlyArray<Block>,
	makeId: MakeId = newBlockId,
): ReadonlyArray<Block> => (blocks.length === 0 ? [paragraph(makeId())] : blocks)

/**
 * A line to write on after everything: the last block when it is already an empty top-level line,
 * otherwise a new one after it (a page that ends in code, a table or a list item).
 */
export const lineAtEnd = (blocks: ReadonlyArray<Block>, makeId: MakeId = newBlockId): Edit => {
	const last = blocks.at(-1)
	if (
		last !== undefined &&
		last.type === "paragraph" &&
		(last.indent ?? 0) === 0 &&
		last.column === undefined &&
		contentLength(last.content) === 0
	) {
		return { blocks, caret: { block: last.id, offset: 0 } }
	}
	const line = paragraph(makeId())
	return { blocks: [...blocks, line], caret: { block: line.id, offset: 0 } }
}

const indexOf = (blocks: ReadonlyArray<Block>, id: string) => blocks.findIndex((b) => b.id === id)

const replaceAt = (
	blocks: ReadonlyArray<Block>,
	index: number,
	count: number,
	...items: ReadonlyArray<Block>
) => [...blocks.slice(0, index), ...items, ...blocks.slice(index + count)]

const withContent = (block: Block, content: ReadonlyArray<Inline>): Block => ({
	...block,
	content: normalize(content),
})

/** The two ends of a range in document order. */
export const ordered = (
	blocks: ReadonlyArray<Block>,
	range: Range,
): { readonly from: Point; readonly to: Point } => {
	const a = indexOf(blocks, range.anchor.block)
	const f = indexOf(blocks, range.focus.block)
	const anchorFirst = a < f || (a === f && range.anchor.offset <= range.focus.offset)
	return anchorFirst
		? { from: range.anchor, to: range.focus }
		: { from: range.focus, to: range.anchor }
}

export const isCollapsed = (range: Range) =>
	range.anchor.block === range.focus.block && range.anchor.offset === range.focus.offset

export const textIn = (blocks: ReadonlyArray<Block>, range: Range) => {
	const { from, to } = ordered(blocks, range)
	const start = indexOf(blocks, from.block)
	const end = indexOf(blocks, to.block)
	if (start < 0 || end < 0) {
		return ""
	}
	return blocks
		.slice(start, end + 1)
		.flatMap((block) => {
			if (!isTextBlock(block)) {
				return []
			}
			const a = block.id === from.block ? from.offset : 0
			const b = block.id === to.block ? to.offset : Number.POSITIVE_INFINITY
			return [plainText(slice(block.content, a, b))]
		})
		.join("\n")
}

/**
 * A range that ends at the very start of a later block, ended in the words before it: a triple-click
 * picks a line so in every browser, and the line after is no part of it. Any other range as it is.
 */
export const endingInWords = (blocks: ReadonlyArray<Block>, range: Range): Range => {
	const { from, to } = ordered(blocks, range)
	if (to.offset !== 0 || from.block === to.block) {
		return range
	}
	const start = indexOf(blocks, from.block)
	const end = blocks.slice(start, indexOf(blocks, to.block)).findLast((block) => isTextBlock(block))
	if (start < 0 || end === undefined) {
		return range
	}
	const last = { block: end.id, offset: contentLength(end.content) }
	return range.focus === to
		? { anchor: range.anchor, focus: last }
		: { anchor: last, focus: range.focus }
}

/** Where a range starts and ends, less a block of words it only reaches the start of. */
const reached = (blocks: ReadonlyArray<Block>, range: Range) => {
	const last = blocks[indexOf(blocks, ordered(blocks, range).to.block)]
	const whole = last === undefined || !isTextBlock(last) || contentLength(last.content) === 0
	return ordered(blocks, whole ? range : endingInWords(blocks, range))
}

/** The blocks a range touches, cut to the range (for copying, or for an AI to rewrite). */
export const blocksIn = (blocks: ReadonlyArray<Block>, range: Range): ReadonlyArray<Block> => {
	const { from, to } = reached(blocks, range)
	const start = indexOf(blocks, from.block)
	const end = indexOf(blocks, to.block)
	if (start < 0 || end < 0) {
		return []
	}
	return blocks.slice(start, end + 1).map((block) => {
		if (!isTextBlock(block)) {
			return block
		}
		const a = block.id === from.block ? from.offset : 0
		const b = block.id === to.block ? to.offset : Number.POSITIVE_INFINITY
		return withContent(block, slice(block.content, a, b))
	})
}

/** Deletes what a range covers; the first block keeps its type and takes the rest of the last. */
export const deleteRange = (blocks: ReadonlyArray<Block>, range: Range): Edit => {
	const { from, to } = ordered(blocks, range)
	const start = indexOf(blocks, from.block)
	const end = indexOf(blocks, to.block)
	if (start < 0 || end < 0) {
		return { blocks, caret: from }
	}
	const first = blocks[start]
	const last = blocks[end]
	if (first === undefined || last === undefined) {
		return { blocks, caret: from }
	}
	if (start === end) {
		if (!isTextBlock(first)) {
			return { blocks, caret: from }
		}
		return {
			blocks: replaceAt(
				blocks,
				start,
				1,
				withContent(first, [
					...slice(first.content, 0, from.offset),
					...slice(first.content, to.offset),
				]),
			),
			caret: from,
		}
	}
	const head = isTextBlock(first) ? slice(first.content, 0, from.offset) : []
	const tail = isTextBlock(last) ? slice(last.content, to.offset) : []
	if (!isTextBlock(first)) {
		// a selection that starts on a divider or card takes it with it
		const keep = isTextBlock(last) ? withContent(last, tail) : paragraph(last.id)
		return {
			blocks: replaceAt(blocks, start, end - start + 1, keep),
			caret: { block: keep.id, offset: 0 },
		}
	}
	return {
		blocks: replaceAt(blocks, start, end - start + 1, withContent(first, [...head, ...tail])),
		caret: from,
	}
}

/** Types text at a point, or over a selection. New text takes the marks given (default: none). */
export const insertText = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	text: string,
	marks: ReadonlyArray<Mark> = [],
): Edit => {
	const cleared = isCollapsed(range)
		? { blocks, caret: ordered(blocks, range).from }
		: deleteRange(blocks, range)
	const index = indexOf(cleared.blocks, cleared.caret.block)
	const block = cleared.blocks[index]
	if (block === undefined || !isTextBlock(block)) {
		return cleared
	}
	const inserted: Inline = marks.length > 0 ? { text, marks } : { text }
	return {
		blocks: replaceAt(
			cleared.blocks,
			index,
			1,
			withContent(block, insertAt(block.content, cleared.caret.offset, [inserted])),
		),
		caret: { block: block.id, offset: cleared.caret.offset + text.length },
	}
}

/**
 * Turns "@Label" back into the mention it names, after Markdown flattened it to text: a run that
 * reads "@Label", or a link "[@Label](href)" to a ref's page. Code stays as typed.
 */
export const linkMentions = (
	content: ReadonlyArray<Inline>,
	refs: ReadonlyArray<MentionRef>,
): ReadonlyArray<Inline> => {
	if (refs.length === 0) {
		return content
	}
	const byLength = [...refs].sort((a, b) => b.label.length - a.label.length)
	const escaped = byLength.map((r) => r.label.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`))
	const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])@(${escaped.join("|")})(?![\\p{L}\\p{N}_])`, "gu")
	return content.flatMap((inline): ReadonlyArray<Inline> => {
		if (inline.mention !== undefined || inline.marks?.includes("code") === true) {
			return [inline]
		}
		if (inline.href !== undefined) {
			const ref = refs.find((r) => r.href === inline.href && inline.text === `@${r.label}`)
			return ref === undefined ? [inline] : [{ text: ref.label, mention: ref }]
		}
		const out: Array<Inline> = []
		let from = 0
		for (const match of inline.text.matchAll(pattern)) {
			const ref = byLength.find((r) => r.label === match[1])
			if (ref === undefined) {
				continue
			}
			if (match.index > from) {
				out.push({ ...inline, text: inline.text.slice(from, match.index) })
			}
			out.push({ text: ref.label, mention: ref })
			from = match.index + match[0].length
		}
		if (from === 0) {
			return [inline]
		}
		if (from < inline.text.length) {
			out.push({ ...inline, text: inline.text.slice(from) })
		}
		return out
	})
}

/** Inserts one mention, replacing a range (the `@query` that found it). */
export const insertMention = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	mention: MentionRef,
): Edit => {
	const cleared = deleteRange(blocks, range)
	const index = indexOf(cleared.blocks, cleared.caret.block)
	const block = cleared.blocks[index]
	if (block === undefined || !isTextBlock(block)) {
		return cleared
	}
	// a space after it, unless one is there already: the caret goes past either
	const spaced = /^\s/u.test(offsetText(block.content).slice(cleared.caret.offset))
	const content = insertAt(
		block.content,
		cleared.caret.offset,
		spaced ? [{ text: mention.label, mention }] : [{ text: mention.label, mention }, { text: " " }],
	)
	return {
		blocks: replaceAt(cleared.blocks, index, 1, withContent(block, content)),
		caret: { block: block.id, offset: cleared.caret.offset + 2 },
	}
}

/** The caret sits just past the space that follows a mention: a space typed there would be a second one. */
export const afterMentionSpace = (blocks: ReadonlyArray<Block>, caret: Point) => {
	const block = blocks.find((b) => b.id === caret.block)
	return (
		block !== undefined &&
		caret.offset >= 2 &&
		offsetText(block.content).slice(caret.offset - 2, caret.offset) === `${MENTION_CHAR} `
	)
}

const continued = (type: BlockType): BlockType =>
	type === "bulleted" || type === "numbered" || type === "todo" || type === "toggle"
		? type
		: "paragraph"

/**
 * Enter. Splits the block at the caret; lists continue, headings end. An empty list item
 * steps out (outdents, then becomes text). In code, Enter is a new line, and
 * Enter after two empty lines at the end leaves the code. In a callout or a quote it is a new line
 * too, and Enter on an empty last line leaves it.
 */
export const pressEnter = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	makeId: MakeId = newBlockId,
): Edit => {
	const cleared = isCollapsed(range)
		? { blocks, caret: ordered(blocks, range).from }
		: deleteRange(blocks, range)
	const index = indexOf(cleared.blocks, cleared.caret.block)
	const block = cleared.blocks[index]
	if (block === undefined) {
		return cleared
	}
	if (!isTextBlock(block)) {
		const next = inColumnOf(block, paragraph(makeId()))
		return {
			blocks: replaceAt(cleared.blocks, index + 1, 0, next),
			caret: { block: next.id, offset: 0 },
		}
	}
	if (block.type === "code") {
		// Enter in a code block that has nothing in it yet (just made from a fence) adds no blank first line
		if (isCollapsed(range) && contentLength(block.content) === 0) {
			return { blocks: cleared.blocks, caret: cleared.caret }
		}
		// two empty lines at the end, then Enter: out of the code, onto a new line of text
		const text = offsetText(block.content)
		if (isCollapsed(range) && cleared.caret.offset === text.length && text.endsWith("\n\n")) {
			const next = inColumnOf(block, paragraph(makeId()))
			const trimmed = withContent(block, slice(block.content, 0, text.length - 2))
			return {
				blocks: replaceAt(cleared.blocks, index, 1, trimmed, {
					...next,
					...(block.indent === undefined ? {} : { indent: block.indent }),
				}),
				caret: { block: next.id, offset: 0 },
			}
		}
		return insertText(cleared.blocks, { anchor: cleared.caret, focus: cleared.caret }, "\n")
	}
	const offset = cleared.caret.offset
	const length = contentLength(block.content)
	if (block.type === "image") {
		// Enter in a caption starts a line of text below the picture, with what followed the caret
		const next = makeBlock(makeId(), "paragraph", slice(block.content, offset), {
			indent: block.indent,
			column: block.column,
		})
		return {
			blocks: replaceAt(
				cleared.blocks,
				index,
				1,
				withContent(block, slice(block.content, 0, offset)),
				next,
			),
			caret: { block: next.id, offset: 0 },
		}
	}
	if (length === 0 && block.type !== "paragraph") {
		const stepped: Block =
			indentOf(block) > 0 && isListLike(block.type)
				? { ...block, indent: indentOf(block) - 1 }
				: makeBlock(block.id, "paragraph", [], { indent: block.indent, column: block.column })
		return {
			blocks: replaceAt(cleared.blocks, index, 1, stepped),
			caret: { block: block.id, offset: 0 },
		}
	}
	if (length === 0 && indentOf(block) > 0 && isCollapsed(range)) {
		// an empty line inside a toggle or under a list item steps out a level, as an empty list item does
		return {
			blocks: replaceAt(cleared.blocks, index, 1, { ...block, indent: indentOf(block) - 1 }),
			caret: { block: block.id, offset: 0 },
		}
	}
	if (block.type === "callout" || block.type === "quote") {
		// Enter writes a new line in the callout or quote; from an empty last line it leaves
		const text = offsetText(block.content)
		if (isCollapsed(range) && offset === length && text.endsWith("\n")) {
			const next = inColumnOf(block, paragraph(makeId()))
			return {
				blocks: replaceAt(
					cleared.blocks,
					index,
					1,
					withContent(block, slice(block.content, 0, length - 1)),
					{
						...next,
						...(block.indent === undefined ? {} : { indent: block.indent }),
					},
				),
				caret: { block: next.id, offset: 0 },
			}
		}
		return insertText(cleared.blocks, { anchor: cleared.caret, focus: cleared.caret }, "\n")
	}
	const type = continued(block.type)
	const fresh = (content: ReadonlyArray<Inline>): Block =>
		makeBlock(makeId(), type, content, {
			indent: block.indent,
			checked: type === "todo" ? false : undefined,
			column: block.column,
		})
	if (offset === 0 && length > 0) {
		// at the start: a new empty line above, the caret stays with the text
		const above: Block = { ...fresh([]), type: isListLike(block.type) ? block.type : "paragraph" }
		return {
			blocks: replaceAt(cleared.blocks, index, 0, above),
			caret: { block: block.id, offset: 0 },
		}
	}
	// a toggle's first child goes inside it when it's open
	const child = folds(block) && block.collapsed !== true && offset === length
	const next = child
		? inColumnOf(block, {
				id: makeId(),
				type: "paragraph" as const,
				content: [],
				indent: indentOf(block) + 1,
			})
		: fresh(slice(block.content, offset))
	return {
		blocks: replaceAt(
			cleared.blocks,
			index,
			1,
			withContent(block, slice(block.content, 0, offset)),
			next,
		),
		caret: { block: next.id, offset: 0 },
	}
}

/**
 * Backspace at the start of a block: a styled block becomes text, a nested one steps out, and text
 * joins the line above. A divider or card above is removed.
 */
export const backspaceAtStart = (blocks: ReadonlyArray<Block>, id: string): Edit => {
	const index = indexOf(blocks, id)
	const block = blocks[index]
	if (block === undefined) {
		return { blocks, caret: { block: id, offset: 0 } }
	}
	const at = { block: id, offset: 0 }
	if (!isTextBlock(block)) {
		const previous = blocks[index - 1]
		const rest = replaceAt(blocks, index, 1)
		if (previous === undefined) {
			const blocks = ensureLine(rest)
			return { blocks, caret: { block: blocks[0]?.id ?? id, offset: 0 } }
		}
		return {
			blocks: rest,
			caret: {
				block: previous.id,
				offset: isTextBlock(previous) ? contentLength(previous.content) : 0,
			},
		}
	}
	if (block.type === "image") {
		// an empty caption: Backspace takes the picture away, leaving an empty line; a caption with
		// text stays as it is
		if (contentLength(block.content) > 0) {
			return { blocks, caret: at }
		}
		return {
			blocks: replaceAt(
				blocks,
				index,
				1,
				makeBlock(block.id, "paragraph", [], { indent: block.indent, column: block.column }),
			),
			caret: at,
		}
	}
	if (block.type !== "paragraph") {
		const { checked: _c, collapsed: _t, toggle: _f, language: _l, ...rest } = block
		return { blocks: replaceAt(blocks, index, 1, { ...rest, type: "paragraph" }), caret: at }
	}
	if (indentOf(block) > 0) {
		return {
			blocks: replaceAt(blocks, index, 1, { ...block, indent: indentOf(block) - 1 }),
			caret: at,
		}
	}
	const previous = blocks[index - 1]
	if (previous === undefined) {
		return { blocks, caret: at }
	}
	if (previous.column !== block.column) {
		// the start of a column: nothing joins across. An empty line goes when its column keeps another
		const next = blocks[index + 1]
		if (contentLength(block.content) > 0 || next === undefined || next.column !== block.column) {
			return { blocks, caret: at }
		}
		return { blocks: replaceAt(blocks, index, 1), caret: { block: next.id, offset: 0 } }
	}
	if (!isTextBlock(previous)) {
		return { blocks: replaceAt(blocks, index - 1, 1), caret: at }
	}
	// text doesn't join a picture's caption: an empty line goes away, and the caret moves to the caption
	if (previous.type === "image") {
		const end = { block: previous.id, offset: contentLength(previous.content) }
		return contentLength(block.content) === 0
			? { blocks: replaceAt(blocks, index, 1), caret: end }
			: { blocks, caret: end }
	}
	const offset = contentLength(previous.content)
	return {
		blocks: replaceAt(
			blocks,
			index - 1,
			2,
			withContent(previous, [...previous.content, ...block.content]),
		),
		caret: { block: previous.id, offset },
	}
}

/** Delete at the end of a block: the next line joins this one. A divider or card below is removed. */
export const deleteAtEnd = (blocks: ReadonlyArray<Block>, id: string): Edit => {
	const index = indexOf(blocks, id)
	const block = blocks[index]
	const next = blocks[index + 1]
	if (block === undefined || next === undefined || !isTextBlock(block)) {
		return {
			blocks,
			caret: { block: id, offset: block === undefined ? 0 : contentLength(block.content) },
		}
	}
	const offset = contentLength(block.content)
	// the end of a column: nothing joins across
	if (next.column !== block.column) {
		return { blocks, caret: { block: id, offset } }
	}
	if (!isTextBlock(next)) {
		return { blocks: replaceAt(blocks, index + 1, 1), caret: { block: id, offset } }
	}
	// a caption doesn't join the line above, and a line doesn't join a caption
	if (next.type === "image" || block.type === "image") {
		return { blocks, caret: { block: id, offset } }
	}
	return {
		blocks: replaceAt(blocks, index, 2, withContent(block, [...block.content, ...next.content])),
		caret: { block: id, offset },
	}
}

/** Tab and Shift+Tab: nests the blocks under the one above (one level deeper at most) or steps out. */
export const indentBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	delta: 1 | -1,
) => {
	const chosen = new Set(ids)
	let previousIndent = -1
	return blocks.map((block): Block => {
		if (!chosen.has(block.id)) {
			previousIndent = indentOf(block)
			return block
		}
		const wanted = indentOf(block) + delta
		const indent = Math.max(0, Math.min(wanted, previousIndent + 1, MAX_INDENT))
		previousIndent = indent
		if (indent === indentOf(block)) {
			return block
		}
		const { indent: _, ...rest } = block
		return indent === 0 ? rest : { ...block, indent }
	})
}

/** The ids of the blocks a range touches. */
export const idsIn = (blocks: ReadonlyArray<Block>, range: Range) => {
	const { from, to } = reached(blocks, range)
	const start = indexOf(blocks, from.block)
	const end = indexOf(blocks, to.block)
	return start < 0 || end < 0 ? [] : blocks.slice(start, end + 1).map((b) => b.id)
}

/** Turns a block into another type, keeping its text. */
// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** In Markdown, the first cell of a header row that has no words yet; see where a table is written. */
const EMPTY_HEAD = "<!---->"

/** An empty table, `rows` by `columns`, with a header row. */
export const emptyTable = (rows = 3, columns = 3): BlockTable => ({
	rows: Array.from({ length: rows }, () => Array.from({ length: columns }, () => [])),
	header: true,
})

/** The table's cells, every row as wide as the widest. */
export const tableRows = (block: Block): ReadonlyArray<ReadonlyArray<ReadonlyArray<Inline>>> => {
	const rows = block.table?.rows ?? []
	const width = Math.max(1, ...rows.map((r) => r.length))
	return (rows.length === 0 ? [[]] : rows).map((r) =>
		r.length === width ? r : [...r, ...Array.from({ length: width - r.length }, () => [])],
	)
}

const withTable = (
	blocks: ReadonlyArray<Block>,
	id: string,
	change: (table: BlockTable) => BlockTable,
) => {
	const index = indexOf(blocks, id)
	const block = blocks[index]
	if (block === undefined || block.type !== "table") {
		return blocks
	}
	const table = { ...block.table, rows: tableRows(block) }
	return replaceAt(blocks, index, 1, { ...block, table: change(table) })
}

/** Writes one cell of table `id`. */
export const setCell = (
	blocks: ReadonlyArray<Block>,
	id: string,
	row: number,
	column: number,
	content: ReadonlyArray<Inline>,
) =>
	withTable(blocks, id, (table) =>
		row >= table.rows.length || column >= (table.rows[0]?.length ?? 0)
			? table
			: {
					...table,
					rows: table.rows.map((r, i) =>
						i === row ? r.map((c, j) => (j === column ? content : c)) : r,
					),
				},
	)

/** Adds an empty row to table `id` at `at` (at the end without one). */
export const addTableRow = (blocks: ReadonlyArray<Block>, id: string, at?: number) =>
	withTable(blocks, id, (table) => {
		const index = at ?? table.rows.length
		const empty = Array.from(
			{ length: table.rows[0]?.length ?? 1 },
			(): ReadonlyArray<Inline> => [],
		)
		return { ...table, rows: [...table.rows.slice(0, index), empty, ...table.rows.slice(index)] }
	})

/** Adds an empty column to table `id` at `at` (at the end without one). */
export const addTableColumn = (blocks: ReadonlyArray<Block>, id: string, at?: number) =>
	withTable(blocks, id, (table) => ({
		...table,
		rows: table.rows.map((r) => {
			const index = at ?? r.length
			return [...r.slice(0, index), [], ...r.slice(index)]
		}),
	}))

/**
 * Text rows written into table `id` from cell `row`, `column` on, as a spreadsheet pastes: the
 * table grows rows and columns to hold them. Empty strings clear their cells.
 */
export const pasteCells = (
	blocks: ReadonlyArray<Block>,
	id: string,
	row: number,
	column: number,
	cells: ReadonlyArray<ReadonlyArray<string>>,
) =>
	withTable(blocks, id, (table) => {
		const width = Math.max(
			table.rows[0]?.length ?? 1,
			column + Math.max(0, ...cells.map((r) => r.length)),
		)
		const height = Math.max(table.rows.length, row + cells.length)
		const rows = Array.from({ length: height }, (_, i) =>
			Array.from({ length: width }, (_, j): ReadonlyArray<Inline> => {
				const text = cells[i - row]?.[j - column]
				return text === undefined ? (table.rows[i]?.[j] ?? []) : text === "" ? [] : [{ text }]
			}),
		)
		return { ...table, rows }
	})

/** Takes row `row` out of table `id`; its last row stays. */
export const removeTableRow = (blocks: ReadonlyArray<Block>, id: string, row: number) =>
	withTable(blocks, id, (table) =>
		table.rows.length <= 1 ? table : { ...table, rows: table.rows.filter((_, i) => i !== row) },
	)

/** Takes column `column` out of table `id`; its last column stays. */
export const removeTableColumn = (blocks: ReadonlyArray<Block>, id: string, column: number) =>
	withTable(blocks, id, (table) =>
		(table.rows[0]?.length ?? 0) <= 1
			? table
			: { ...table, rows: table.rows.map((r) => r.filter((_, j) => j !== column)) },
	)

/** Whether table `id`'s first row names its columns. */
export const setTableHeader = (blocks: ReadonlyArray<Block>, id: string, header: boolean) =>
	withTable(blocks, id, ({ header: _, ...table }) => (header ? { ...table, header } : table))

export const setType = (
	blocks: ReadonlyArray<Block>,
	id: string,
	type: BlockType,
	extra: Partial<Pick<Block, "language" | "checked" | "embed" | "toggle">> = {},
): ReadonlyArray<Block> => {
	const index = indexOf(blocks, id)
	const block = blocks[index]
	if (block === undefined) {
		return blocks
	}
	const next = retyped(block, type, extra)
	return next === block ? blocks : letGo(blocks, replaceAt(blocks, index, 1, next))
}

/**
 * A page after some of its blocks turned into other kinds, one for one: what was nested under a
 * block that can't hold blocks now (a heading, code) steps out from under it, a level for each.
 */
const letGo = (before: ReadonlyArray<Block>, after: ReadonlyArray<Block>): ReadonlyArray<Block> => {
	// where the blocks under each one that let go end
	let ends: ReadonlyArray<number> = []
	return after.map((b, i) => {
		ends = ends.filter((end) => i < end)
		const own = ends.length === 0 ? b : setIndent(b, indentOf(b) - ends.length)
		const was = before[i] ?? b
		if (was !== b && holdsChildren(was) && !holdsChildren(b)) {
			ends = [...ends, subtreeEnd(before, i)]
		}
		return own
	})
}

/**
 * One block as `type`, or the block itself where it can't turn into that or is that already. What
 * the new kind can say too is kept: a tick, a language, whether it is closed. So is what its note
 * says that this editor doesn't know.
 */
const retyped = (
	block: Block,
	type: BlockType,
	extra: Partial<Pick<Block, "language" | "checked" | "embed" | "toggle">> = {},
): Block => {
	// a picture stays a picture and a button a button: turning either into text would lose it
	if (
		block.type === "image" ||
		type === "image" ||
		block.type === "button" ||
		type === "button" ||
		block.type === "table" ||
		type === "table"
	) {
		return block
	}
	const content =
		type === "divider" || type === "embed" || type === "database" || type === "toc"
			? []
			: type === "code"
				? [{ text: plainText(block.content) }]
				: block.content
	// a heading that folds still folds as another size; `extra.toggle` says so outright
	const foldsAfter =
		isHeadingType(type) && (extra.toggle ?? (block.toggle === true && isHeadingType(block.type)))
	if (
		type === block.type &&
		foldsAfter === (block.toggle === true) &&
		extra.checked === undefined &&
		extra.language === undefined &&
		extra.embed === undefined
	) {
		return block
	}
	return {
		...makeBlock(block.id, type, content, {
			indent: block.indent,
			checked: type === "todo" ? (extra.checked ?? block.checked ?? false) : undefined,
			toggle: foldsAfter,
			collapsed:
				(foldsAfter || type === "toggle") && folds(block) && block.collapsed === true
					? true
					: undefined,
			language: type === "code" ? (extra.language ?? block.language) : undefined,
			embed: type === "embed" || type === "database" ? extra.embed : undefined,
			color: block.color,
			column: block.column,
		}),
		...(block.note === undefined ? {} : { note: block.note }),
		...(block.synced === undefined ? {} : { synced: block.synced }),
	}
}

/**
 * A picture's address the editor will show: web addresses, the app's own paths, local previews
 * (`blob:`) and inline images. Nothing that runs.
 */
export const imageSrc = (src: string): string | undefined => {
	const trimmed = src.trim()
	if (/^(?:https?:\/\/|\/(?!\/)|blob:)/iu.test(trimmed)) {
		return trimmed
	}
	if (/^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)[;,]/iu.test(trimmed)) {
		return trimmed
	}
	return undefined
}

/**
 * A media file's address the page will play or show: web addresses, the app's own paths and local
 * previews (`blob:`). Nothing that runs.
 */
export const mediaSrc = (src: string): string | undefined => {
	const trimmed = src.trim()
	return /^(?:https?:\/\/|\/(?!\/)|blob:)/iu.test(trimmed) ? trimmed : undefined
}

/**
 * A web page's address the page may show in a frame: `https://` only (the frame is sandboxed too, so
 * what loads can't reach the page around it).
 */
export const frameSrc = (src: string): string | undefined => {
	const trimmed = src.trim()
	if (!/^https:\/\/[^\s/?#]+/iu.test(trimmed)) {
		return undefined
	}
	try {
		return new URL(trimmed).protocol === "https:" ? trimmed : undefined
	} catch {
		return undefined
	}
}

/** The app stored image block `id`'s picture at `src`: it replaces the preview, and "Uploading…" comes off. */
export const storedImage = (
	blocks: ReadonlyArray<Block>,
	id: string,
	src: string,
): ReadonlyArray<Block> =>
	blocks.map((b) => {
		if (b.id !== id || b.image === undefined) {
			return b
		}
		const { uploading: _, ...image } = b.image
		return { ...b, image: { ...image, src } }
	})

/**
 * A file the person added, as an embed's card while it uploads: its name, its size, and the local
 * preview it can be read from. A PDF opens in the page once stored.
 */
export const fileEmbed = (
	file: { readonly name: string; readonly size: number; readonly type: string },
	preview: string,
	locale?: string,
): Embed => ({
	kind: "file",
	id: preview,
	title: file.name,
	detail: formatBytes(file.size, locale),
	href: preview,
	uploading: true,
})

/** The app stored file block `id` at `href`: the card links there, and a PDF opens in the page. */
export const storedFile = (
	blocks: ReadonlyArray<Block>,
	id: string,
	href: string,
	type: string,
): ReadonlyArray<Block> =>
	blocks.map((b) => {
		if (b.id !== id || b.embed === undefined) {
			return b
		}
		const { uploading: _, ...embed } = b.embed
		return {
			...b,
			embed: { ...embed, href, ...(type === "application/pdf" ? { media: "pdf" as const } : {}) },
		}
	})

/** A file block the app is still storing. */
export const uploadingFile = (block: Block): boolean =>
	block.type === "embed" && block.embed?.kind === "file" && block.embed.uploading === true

/** A picture's block, at an empty line or after `at`; the caret goes to its caption. */
export const insertImage = (
	blocks: ReadonlyArray<Block>,
	at: string,
	image: BlockImage | undefined,
	makeId: MakeId = newBlockId,
): Edit => {
	const index = indexOf(blocks, at)
	const block = blocks[index]
	const picture = makeBlock(makeId(), "image", [], {
		image,
		indent: block?.indent,
		column: block?.column,
	})
	if (block === undefined) {
		return { blocks: [...blocks, picture], caret: { block: picture.id, offset: 0 } }
	}
	const empty = isTextBlock(block) && block.type !== "image" && contentLength(block.content) === 0
	return {
		blocks: [...blocks.slice(0, empty ? index : index + 1), picture, ...blocks.slice(index + 1)],
		caret: { block: picture.id, offset: 0 },
	}
}

/** A line to write on right after `at`: the empty line already there, or a new one beside it. */
export const lineAfter = (
	blocks: ReadonlyArray<Block>,
	at: string,
	makeId: MakeId = newBlockId,
): Edit => {
	const index = indexOf(blocks, at)
	const block = blocks[index]
	if (block === undefined) {
		return lineAtEnd(blocks, makeId)
	}
	const next = blocks[index + 1]
	if (
		next !== undefined &&
		next.type === "paragraph" &&
		next.column === block.column &&
		contentLength(next.content) === 0
	) {
		return { blocks, caret: { block: next.id, offset: 0 } }
	}
	const line: Block = {
		...inColumnOf(block, paragraph(makeId())),
		...(block.indent === undefined ? {} : { indent: block.indent }),
	}
	return { blocks: replaceAt(blocks, index + 1, 0, line), caret: { block: line.id, offset: 0 } }
}

/** Changes one block's fields: checked, collapsed, language, color; `undefined` takes a field off. */
export const updateBlock = (
	blocks: ReadonlyArray<Block>,
	id: string,
	change: BlockChange,
): ReadonlyArray<Block> => blocks.map((b) => (b.id === id ? changed(b, change) : b))

const CHANGE_KEYS = ["checked", "collapsed", "toggle", "language", "color"] as const
type BlockChange = {
	readonly [K in (typeof CHANGE_KEYS)[number]]?: Block[K] | undefined
}

/** A block with `change` written over it; an undefined value takes the field away. */
const changed = (block: Block, change: BlockChange): Block => {
	const next: Draft<Block> = { ...block }
	for (const key of CHANGE_KEYS) {
		if (!(key in change)) {
			continue
		}
		if (change[key] === undefined) {
			delete next[key]
		} else {
			Object.assign(next, { [key]: change[key] })
		}
	}
	return next
}

/** Whether every character in a range has a mark (so the toolbar shows it pressed). */
export const rangeHasMark = (blocks: ReadonlyArray<Block>, range: Range, mark: Mark) => {
	const parts = blocksIn(blocks, range).filter(isTextBlock)
	const runs = parts.flatMap((b) => b.content.filter((i) => i.mention === undefined))
	return runs.length > 0 && runs.every((i) => hasMark(i, mark))
}

/** The link on a range, when all of it has the same one. */
export const rangeHref = (blocks: ReadonlyArray<Block>, range: Range) => {
	const runs = blocksIn(blocks, range).flatMap((b) => b.content)
	const first = runs[0]?.href
	return first !== undefined && runs.every((i) => i.href === first) ? first : undefined
}

/**
 * The link the caret is in, and the whole run of text it covers: what the link card edits or
 * removes when nothing is selected. A caret at either edge of a link counts as in it.
 */
export const linkAt = (
	blocks: ReadonlyArray<Block>,
	point: Point,
): { readonly href: string; readonly range: Range } | undefined => {
	const block = blocks.find((b) => b.id === point.block)
	if (block === undefined || !isTextBlock(block)) {
		return undefined
	}
	const spans: Array<{ href: string; from: number; to: number }> = []
	let at = 0
	for (const inline of block.content) {
		const length = inlineLength(inline)
		const last = spans.at(-1)
		if (inline.href !== undefined) {
			if (last !== undefined && last.href === inline.href && last.to === at) {
				last.to = at + length
			} else {
				spans.push({ href: inline.href, from: at, to: at + length })
			}
		}
		at += length
	}
	const span = spans.find((s) => point.offset >= s.from && point.offset <= s.to)
	if (span === undefined) {
		return undefined
	}
	return {
		href: span.href,
		range: {
			anchor: { block: block.id, offset: span.from },
			focus: { block: block.id, offset: span.to },
		},
	}
}

/** The web page a line of text is a link to and nothing else, when the page may show it in a frame. */
export const pageOnLine = (block: Block | undefined): string | undefined => {
	const href = block?.type === "paragraph" ? block.content[0]?.href : undefined
	return href !== undefined &&
		block?.content.every((inline) => inline.href === href && inline.mention === undefined) === true
		? frameSrc(href)
		: undefined
}

const formatRange = (blocks: ReadonlyArray<Block>, range: Range, f: (inline: Inline) => Inline) => {
	const { from, to } = ordered(blocks, range)
	const ids = new Set(idsIn(blocks, range))
	return blocks.map((block) => {
		if (!ids.has(block.id) || !isTextBlock(block)) {
			return block
		}
		const a = block.id === from.block ? from.offset : 0
		const b = block.id === to.block ? to.offset : contentLength(block.content)
		return withContent(block, mapRange(block.content, a, b, f))
	})
}

/** Bold, italic and the rest: on for all of the range, or off when it's all on already. */
export const toggleMark = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	mark: Mark,
): ReadonlyArray<Block> => {
	if (isCollapsed(range)) {
		return blocks
	}
	const on = !rangeHasMark(blocks, range, mark)
	return formatRange(blocks, range, (inline) => ({
		...inline,
		marks: on ? [...(inline.marks ?? []), mark] : (inline.marks ?? []).filter((m) => m !== mark),
	}))
}

/** The color all of a range's text has, of one kind; undefined when it has none or several. */
export const rangeColor = (blocks: ReadonlyArray<Block>, range: Range, kind: TextColor) => {
	const { from, to } = ordered(blocks, range)
	const start = indexOf(blocks, from.block)
	const end = indexOf(blocks, to.block)
	const runs = (start < 0 || end < 0 ? [] : blocks.slice(start, end + 1)).flatMap((block) =>
		isTextBlock(block)
			? slice(
					block.content,
					block.id === from.block ? from.offset : 0,
					block.id === to.block ? to.offset : Number.POSITIVE_INFINITY,
				)
			: [],
	)
	const first = runs[0]?.[kind]
	return first !== undefined && runs.every((i) => i[kind] === first) ? first : undefined
}

/** Colors a range's text, or behind it; `undefined` takes that color off. */
export const colorText = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	kind: TextColor,
	tone: BlockColor | undefined,
): ReadonlyArray<Block> =>
	isCollapsed(range)
		? blocks
		: formatRange(blocks, range, (inline) => {
				const { [kind]: _, ...rest } = inline
				return tone === undefined ? rest : { ...rest, [kind]: tone }
			})

/** An equation inside a line of text: a mention of kind `math` whose label is the LaTeX. */
export const MATH_KIND = "math"
export const mathMention = (source: string, id: string): MentionRef => ({
	kind: MATH_KIND,
	id,
	label: source,
})
export const isMath = (mention: MentionRef | undefined) => mention?.kind === MATH_KIND

/** Turns the selected text of one block into an inline equation (its text is the LaTeX). */
export const toInlineMath = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	id: string,
): Edit | null => {
	if (isCollapsed(range)) {
		return null
	}
	const { from, to } = ordered(blocks, range)
	if (from.block !== to.block) {
		return null
	}
	const index = indexOf(blocks, from.block)
	const block = blocks[index]
	if (block === undefined || block.type === "code" || !isTextBlock(block)) {
		return null
	}
	const source = offsetText(block.content).slice(from.offset, to.offset)
	if (source.trim() === "" || source.includes(MENTION_CHAR)) {
		return null
	}
	const content = [
		...slice(block.content, 0, from.offset),
		{ text: source.trim(), mention: mathMention(source.trim(), id) },
		...slice(block.content, to.offset),
	]
	return {
		blocks: replaceAt(blocks, index, 1, withContent(block, content)),
		caret: { block: block.id, offset: from.offset + 1 },
	}
}

/** Only web and mail links, and links within the app. */
export const safeHref = (href: string): string | undefined => {
	const trimmed = href.trim()
	if (trimmed === "") {
		return undefined
	}
	if (/^(?:https?:|mailto:|\/|#)/iu.test(trimmed)) {
		return trimmed
	}
	if (/^[a-z][a-z0-9+.-]*:/iu.test(trimmed)) {
		return undefined
	}
	return /^[^\s/]+\.[^\s/]+/u.test(trimmed) ? `https://${trimmed}` : undefined
}

/** Links a range, or unlinks it with `undefined`. */
export const setLink = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	href: string | undefined,
): ReadonlyArray<Block> => {
	const safe = href === undefined ? undefined : safeHref(href)
	return formatRange(blocks, range, (inline) => {
		const { href: _, ...rest } = inline
		return safe === undefined ? rest : { ...rest, href: safe }
	})
}

/**
 * Replaces a range with blocks (pasted, or an AI's rewrite). Inline when one text block replaces
 * part of a line; otherwise the line splits around them.
 */
export const replaceRange = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	replacement: ReadonlyArray<Block>,
	makeId: MakeId = newBlockId,
): Edit => {
	const edit = placeReplacement(blocks, range, replacement, makeId)
	// ending on a table, a divider or a card, the caret goes on below it: to the text line that
	// follows in its column, or a new one
	const index = indexOf(edit.blocks, edit.caret.block)
	const last = edit.blocks[index]
	if (last === undefined || isTextBlock(last) || replacement.length === 0) {
		return edit
	}
	const next = edit.blocks[index + 1]
	return next !== undefined &&
		next.column === last.column &&
		isTextBlock(next) &&
		next.type !== "code"
		? { blocks: edit.blocks, caret: { block: next.id, offset: 0 } }
		: lineAfter(edit.blocks, last.id, makeId)
}

const placeReplacement = (
	blocks: ReadonlyArray<Block>,
	range: Range,
	replacement: ReadonlyArray<Block>,
	makeId: MakeId,
): Edit => {
	const cleared = deleteRange(blocks, range)
	const index = indexOf(cleared.blocks, cleared.caret.block)
	const block = cleared.blocks[index]
	if (block === undefined || replacement.length === 0) {
		return cleared
	}
	const offset = cleared.caret.offset
	const [first, ...rest] = replacement
	if (!isTextBlock(block)) {
		const fresh = replacement.map((b) => ({ ...b, id: makeId() }))
		const freshLast = fresh.at(-1)
		if (freshLast === undefined) {
			return cleared
		}
		return {
			blocks: replaceAt(cleared.blocks, index + 1, 0, ...fresh),
			caret: {
				block: freshLast.id,
				offset: isTextBlock(freshLast) ? contentLength(freshLast.content) : 0,
			},
		}
	}
	const head = slice(block.content, 0, offset)
	const tail = slice(block.content, offset)
	if (rest.length === 0 && first !== undefined && isTextBlock(first)) {
		const content = [...head, ...first.content, ...tail]
		// pasting a heading or list item on an empty line takes its type
		const typed =
			contentLength(head) === 0 && contentLength(tail) === 0 && block.type === "paragraph"
		const next = typed
			? { ...first, id: block.id, content: normalize(content) }
			: withContent(block, content)
		return {
			blocks: replaceAt(cleared.blocks, index, 1, next),
			caret: { block: block.id, offset: offset + contentLength(first.content) },
		}
	}
	const fresh = replacement.map((b) => ({ ...b, id: makeId() }))
	const freshFirst = fresh[0]
	const freshLast = fresh.at(-1)
	if (freshFirst === undefined || freshLast === undefined) {
		return cleared
	}
	// on an empty line (a heading left after deleting everything, say) the pasted blocks keep their
	// own types; the first takes the line's id
	if (contentLength(head) === 0 && contentLength(tail) === 0) {
		const placed = [{ ...freshFirst, id: block.id }, ...fresh.slice(1)]
		const last = placed.at(-1) ?? freshLast
		return {
			blocks: replaceAt(cleared.blocks, index, 1, ...placed),
			caret: { block: last.id, offset: isTextBlock(last) ? contentLength(last.content) : 0 },
		}
	}
	// pasted at the start of a line with text, the blocks go above it whole: the line keeps its type and text
	if (contentLength(head) === 0 && isCollapsed(range)) {
		const last = freshLast
		return {
			blocks: replaceAt(cleared.blocks, index, 0, ...fresh),
			caret: { block: last.id, offset: isTextBlock(last) ? contentLength(last.content) : 0 },
		}
	}
	// as every editor does: pasted paragraphs join the line at the caret, the first one to the text
	// before it and the last one to the text after it; other blocks stand on their own
	const joinsHead = freshFirst.type === "paragraph" && isTextBlock(freshFirst)
	const joinsTail = fresh.length > 1 && freshLast.type === "paragraph" && isTextBlock(freshLast)
	const middle = fresh.slice(joinsHead ? 1 : 0, joinsTail ? -1 : undefined)
	const headContent = joinsHead ? [...head, ...freshFirst.content] : head
	// the caret's line stays before the paste only when something is on it; an empty head isn't kept
	// as a stray empty line
	const keepsLead = joinsHead || contentLength(head) > 0
	const lead = keepsLead ? [withContent(block, headContent)] : []
	// without a lead, the line's tail keeps its id, so whatever points at the line still does
	const tailId = keepsLead ? makeId() : block.id
	const tailBlock: Block | undefined = joinsTail
		? { ...block, id: tailId, content: normalize([...freshLast.content, ...tail]) }
		: contentLength(tail) > 0
			? { ...block, id: tailId, content: tail }
			: undefined
	const out = [...lead, ...middle, ...(tailBlock === undefined ? [] : [tailBlock])]
	const middleLast = middle.at(-1)
	const caret: Point =
		joinsTail && tailBlock !== undefined
			? { block: tailBlock.id, offset: contentLength(freshLast.content) }
			: middleLast !== undefined
				? {
						block: middleLast.id,
						offset: isTextBlock(middleLast) ? contentLength(middleLast.content) : 0,
					}
				: { block: block.id, offset: contentLength(headContent) }
	return { blocks: replaceAt(cleared.blocks, index, 1, ...out), caret }
}

/** Number of each numbered item, counting runs at the same depth. */
export const numbering = (blocks: ReadonlyArray<Block>): ReadonlyMap<string, number> => {
	const out = new Map<string, number>()
	const counts: Array<number> = []
	for (const block of blocks) {
		const depth = indentOf(block)
		counts.length = depth + 1
		if (block.type === "numbered") {
			// a run begins at its first item's own number
			const run = counts[depth] ?? 0
			counts[depth] = run === 0 && block.start !== undefined ? block.start : run + 1
			out.set(block.id, counts[depth])
		} else {
			counts[depth] = 0
		}
	}
	return out
}

/** The blocks inside a collapsed toggle. */
export const hiddenBlocks = (blocks: ReadonlyArray<Block>): ReadonlySet<string> => {
	const out = new Set<string>()
	let hideDeeperThan: number | null = null
	for (const block of blocks) {
		const depth = indentOf(block)
		if (hideDeeperThan !== null && depth > hideDeeperThan) {
			out.add(block.id)
			continue
		}
		hideDeeperThan = folds(block) && block.collapsed === true ? depth : null
	}
	return out
}

// ---------------------------------------------------------------------------
// Markdown shortcuts, as you type
// ---------------------------------------------------------------------------

/** Each prefix, the blocks it makes in order of choice (the first the editor allows), and what it sets. */
const prefixes: ReadonlyArray<readonly [string, ReadonlyArray<BlockType>, Partial<Block>?]> = [
	["#", ["heading1"]],
	["##", ["heading2"]],
	["###", ["heading3"]],
	["-", ["bulleted"]],
	["*", ["bulleted"]],
	["+", ["bulleted"]],
	["1.", ["numbered"]],
	["1)", ["numbered"]],
	["[]", ["todo"], { checked: false }],
	["[ ]", ["todo"], { checked: false }],
	["[x]", ["todo"], { checked: true }],
	// `>` folds (a toggle), or quotes where there are no toggles, as markdown reads it; `"` quotes
	[">", ["toggle", "quote"]],
	["|>", ["toggle"]],
	['"', ["quote"]],
	["!", ["callout"]],
]

/**
 * After a space is typed: a Markdown prefix at the start of a paragraph turns it into that block
 * (`# `, `- `, `1. `, `[] `, `> `, `" `). After a third backtick or dash on an empty line: a code block or a
 * divider. Returns null when the text isn't a shortcut.
 */
export const blockShortcut = (
	blocks: ReadonlyArray<Block>,
	caret: Point,
	makeId: MakeId = newBlockId,
	/** the blocks the editor may hold (a doc kept as markdown holds fewer); a shortcut to another stays text */
	allowed?: ReadonlySet<BlockType>,
): Edit | null => {
	const may = (type: BlockType) => allowed === undefined || allowed.has(type)
	const index = indexOf(blocks, caret.block)
	const block = blocks[index]
	if (block === undefined || block.type === "code" || !isTextBlock(block)) {
		return null
	}
	const text = offsetText(block.content)
	const before = text.slice(0, caret.offset)
	if (before === "```" || before === "---") {
		// on a line of text, or at the start of a list item (an empty bullet becomes the code or the rule)
		if (block.type !== "paragraph" && !isListLike(block.type)) {
			return null
		}
		if (!may(before === "```" ? "code" : "divider")) {
			return null
		}
		const rest = slice(block.content, caret.offset)
		if (before === "```") {
			const code = makeBlock(block.id, "code", rest, { indent: block.indent, column: block.column })
			return { blocks: replaceAt(blocks, index, 1, code), caret: { block: block.id, offset: 0 } }
		}
		const next: Block = inColumnOf(block, { ...paragraph(makeId()), content: rest })
		return {
			blocks: replaceAt(
				blocks,
				index,
				1,
				inColumnOf(block, { id: block.id, type: "divider", content: [] }),
				next,
			),
			caret: { block: next.id, offset: 0 },
		}
	}
	if (!before.endsWith(" ")) {
		return null
	}
	const marker = before.slice(0, -1)
	const match = prefixes.find(([p]) => p === marker)
	const type = match?.[1].find(may)
	if (match === undefined || type === undefined) {
		return null
	}
	const extra = match[2]
	// only text turns into a block; a list item can become a different list or a heading
	if (block.type !== "paragraph" && !(isListLike(block.type) && type !== block.type)) {
		return null
	}
	const { checked: _c, collapsed: _t, toggle: _f, ...rest } = block
	const next: Block = { ...rest, ...extra, type, content: slice(block.content, caret.offset) }
	return { blocks: replaceAt(blocks, index, 1, next), caret: { block: block.id, offset: 0 } }
}

/**
 * Whether the caret is on the empty line a typed rule opened under it. `---` is a rule at its third
 * dash, so the Enter that ends the line in Markdown finds the caret already there, with nothing to do.
 */
export const opensRule = (blocks: ReadonlyArray<Block>, range: Range): boolean => {
	const index = indexOf(blocks, range.focus.block)
	const block = blocks[index]
	return (
		isCollapsed(range) &&
		block?.type === "paragraph" &&
		contentLength(block.content) === 0 &&
		blocks[index - 1]?.type === "divider"
	)
}

const inlineMarkers: ReadonlyArray<readonly [string, Mark]> = [
	["`", "code"],
	["**", "bold"],
	["__", "bold"],
	["~~", "strike"],
	["*", "italic"],
	["_", "italic"],
]

/**
 * After a closing `*`, `_`, `` ` `` or `~` is typed: `**bold**`, `*italic*`, `` `code` ``, `~~strike~~`
 * become marked text, without the markers. Only within plain text (not across a mention).
 */
export const inlineShortcut = (
	blocks: ReadonlyArray<Block>,
	caret: Point,
	makeId: MakeId = newBlockId,
): Edit | null => {
	const index = indexOf(blocks, caret.block)
	const block = blocks[index]
	if (block === undefined || block.type === "code" || !isTextBlock(block)) {
		return null
	}
	const before = offsetText(block.content).slice(0, caret.offset)
	// `[words](address)` becomes the words, linked, once its bracket closes: only an address a page may
	// follow, and not `![…](…)`, which is a picture
	const link = before.endsWith(")") ? TYPED_LINK.exec(before) : null
	if (link !== null) {
		const [whole, words = "", address = ""] = link
		const open = before.length - whole.length
		const href = safeHref(address)
		if (href !== undefined && before[open - 1] !== "!" && !words.includes(MENTION_CHAR)) {
			const linked = slice(block.content, open + 1, open + 1 + words.length).map((inline) => ({
				...inline,
				href,
			}))
			const content = [
				...slice(block.content, 0, open),
				...linked,
				...slice(block.content, caret.offset),
			]
			return {
				blocks: replaceAt(blocks, index, 1, withContent(block, content)),
				caret: { block: block.id, offset: open + words.length },
			}
		}
	}
	// an address typed and followed by a space becomes a link, as a pasted one is
	const lastWord = before.endsWith(" ") ? wordBefore(before) : ""
	if (WEB_ADDRESS.test(lastWord)) {
		const address = bareAddress(lastWord)
		const href = safeHref(webAddress(address))
		const open = before.length - 1 - lastWord.length
		const words = slice(block.content, open, open + address.length)
		if (
			href !== undefined &&
			address.length > 4 &&
			words.every((inline) => inline.href === undefined && inline.mention === undefined)
		) {
			const content = [
				...slice(block.content, 0, open),
				...words.map((inline) => ({ ...inline, href })),
				...slice(block.content, open + address.length),
			]
			return {
				blocks: replaceAt(blocks, index, 1, withContent(block, content)),
				caret,
			}
		}
	}
	// `$x^2$` becomes an equation in the line; a price like "$5-$6" has no letters or LaTeX in it and stays
	if (before.endsWith("$") && before.length > 2) {
		const close = before.length - 1
		const open = before.lastIndexOf("$", close - 1)
		const inner = open < 0 ? "" : before.slice(open + 1, close)
		if (
			open >= 0 &&
			before[open - 1] !== "$" &&
			inner !== "" &&
			!inner.includes(MENTION_CHAR) &&
			!/^\s|\s$/u.test(inner) &&
			/[A-Za-z\\^_{}]/u.test(inner)
		) {
			const content = [
				...slice(block.content, 0, open),
				{ text: inner, mention: mathMention(inner, makeId()) },
				...slice(block.content, caret.offset),
			]
			return {
				blocks: replaceAt(blocks, index, 1, withContent(block, content)),
				caret: { block: block.id, offset: open + 1 },
			}
		}
	}
	for (const [marker, mark] of inlineMarkers) {
		if (!before.endsWith(marker)) {
			continue
		}
		const close = before.length - marker.length
		const single = marker.length === 1 && marker !== "`"
		// the second half of a double marker isn't a single one
		if (single && before[close - 1] === marker) {
			continue
		}
		const open = before.lastIndexOf(marker, close - 1)
		if (open < 0 || open + marker.length > close) {
			continue
		}
		const inner = before.slice(open + marker.length, close)
		if (inner === "" || inner.includes(MENTION_CHAR) || inner.includes(marker)) {
			continue
		}
		if (marker !== "`" && (/^\s/u.test(inner) || /\s$/u.test(inner))) {
			continue
		}
		if (single && before[open - 1] === marker) {
			continue
		}
		// snake_case stays as typed
		if (marker === "_" && /\w/u.test(before[open - 1] ?? "")) {
			continue
		}
		const marked = slice(block.content, open + marker.length, close).map((i) => ({
			...i,
			marks: [...(i.marks ?? []), mark],
		}))
		const content = [
			...slice(block.content, 0, open),
			...marked,
			...slice(block.content, caret.offset),
		]
		return {
			blocks: replaceAt(blocks, index, 1, withContent(block, content)),
			caret: { block: block.id, offset: close - marker.length },
		}
	}
	return null
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

const escapeMarkdown = (text: string) => text.replaceAll(/([\\`*_[\]~<>#|])/gu, String.raw`\$1`)

/**
 * A line's words as Markdown, where their start would read as another block's sign: `- `, `+ `,
 * `1. ` or a rule of dashes typed as words (a shortcut undone, a list kept in one paragraph with
 * Shift+Enter). The signs `escapeMarkdown` knows are escaped already. `after` is that the first
 * line follows a sign of its block's own (a list item's), where none reads as another.
 */
const asWords = (written: string, after: boolean) =>
	written
		.split("\\\n")
		.map((line, at) =>
			after && at === 0
				? line
				: line
						.replace(/^(\s*)([-+](?=\s|$)|-{3,}\s*$)/u, String.raw`$1\$2`)
						.replace(/^(\s*\d+)([.)])(?=\s|$)/u, String.raw`$1\$2`),
		)
		.join("\\\n")

/**
 * A block's words without the spaces and line breaks after the last one: Markdown has no way to say
 * them, and a line break with no words after it would read back as a backslash.
 */
const withoutTail = (content: ReadonlyArray<Inline>): ReadonlyArray<Inline> => {
	const last = content.at(-1)
	if (last === undefined || last.mention !== undefined) {
		return content
	}
	// the spaces at the end of code are part of it
	const text =
		last.marks?.includes("code") === true
			? last.text.replace(/\s*\n\s*$/u, "")
			: last.text.trimEnd()
	return text === ""
		? withoutTail(content.slice(0, -1))
		: text === last.text
			? content
			: [...content.slice(0, -1), { ...last, text }]
}

const codeFence = (text: string, minimum: number) =>
	"`".repeat(
		(text.match(/`+/gu) ?? []).reduce((length, run) => Math.max(length, run.length + 1), minimum),
	)

const inlineCode = (text: string) => {
	const fence = codeFence(text, 1)
	const padded =
		text.startsWith("`") ||
		text.endsWith("`") ||
		(text.startsWith(" ") && text.endsWith(" ") && /[^ ]/u.test(text))
	return padded ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`
}

/** The marks written as delimiters around their words, in the order they are tried. */
const EMPHASIS: ReadonlyArray<Mark> = ["strike", "bold", "italic"]

const isBlank = (char: string | undefined) => char === undefined || /\s/u.test(char)
const isPunctuation = (char: string | undefined) => char !== undefined && /[\p{P}\p{S}]/u.test(char)

/** A piece of a line as Markdown writes it: its own text, and the marks written around it. */
interface Piece {
	readonly body: string
	readonly blank: boolean
	marks: ReadonlyArray<Mark>
}

const emphasisOf = (inline: Inline) =>
	EMPHASIS.filter((mark) => (inline.marks ?? []).includes(mark))

/** A run's text cut into its spaces at either end and the words between, each with the run's marks. */
const textPieces = (
	text: string,
	marks: ReadonlyArray<Mark>,
	write: (text: string) => string,
): ReadonlyArray<Piece> => {
	const [, lead = "", words = "", trail = ""] = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text) ?? []
	return [lead, words, trail].flatMap((part) =>
		part === "" ? [] : [{ body: write(part), blank: part !== words, marks }],
	)
}

/** A step of writing pieces: a mark opens or closes, or a piece's text is written. */
type Step =
	| { readonly _tag: "Open"; readonly mark: Mark; readonly from: number }
	| { readonly _tag: "Close"; readonly mark: Mark; readonly from: number; readonly to: number }
	| { readonly _tag: "Piece"; readonly at: number }

/**
 * How marks that cross are split. `Reopen`: a mark that ends while one opened after it is still
 * open closes that one, which opens again after it. `Reach`: the marks open are always ordered by
 * how far they reach, so a mark that reaches further than those open closes them and they open
 * again inside it. Each can write what the other can't (a crossing inside a word).
 */
type Crossing = "Reopen" | "Reach"

/**
 * The steps that write pieces with their marks, nested: a mark opens where its stretch of pieces
 * starts and closes where it ends, longest first, so that no two neighbours share a delimiter.
 */
const nested = (pieces: ReadonlyArray<Piece>, crossing: Crossing): ReadonlyArray<Step> => {
	const reach = (at: number, mark: Mark) => {
		let end = at
		while (end + 1 < pieces.length && pieces[end + 1]?.marks.includes(mark) === true) {
			end += 1
		}
		return end
	}
	const steps: Array<Step> = []
	const open: Array<{ readonly mark: Mark; readonly from: number }> = []
	const close = (to: number) => {
		const o = open.pop()
		if (o !== undefined) {
			steps.push({ _tag: "Close", mark: o.mark, from: o.from, to })
		}
	}
	pieces.forEach((piece, at) => {
		const byReach = piece.marks.toSorted((a, b) => reach(at, b) - reach(at, a))
		// the marks open that this piece keeps: those before the first it doesn't
		const ends =
			crossing === "Reopen"
				? open.findIndex((o) => !piece.marks.includes(o.mark))
				: open.findIndex((o, k) => o.mark !== byReach[k])
		const kept = ends < 0 ? open.length : ends
		while (open.length > kept) {
			close(at - 1)
		}
		for (const mark of byReach.filter((m) => !open.some((o) => o.mark === m))) {
			open.push({ mark, from: at })
			steps.push({ _tag: "Open", mark, from: at })
		}
		steps.push({ _tag: "Piece", at })
	})
	while (open.length > 0) {
		close(pieces.length - 1)
	}
	return steps
}

/**
 * Writes pieces with their marks. A mark never starts or ends on a space (Markdown can't say
 * that): each span as written gives the spaces at its ends up, until none starts or ends on one.
 */
const writeEmphasis = (given: ReadonlyArray<Piece>, crossing: Crossing): string => {
	const pieces = given.map((piece) => ({ ...piece }))
	const drop = (at: number, mark: Mark) => {
		const piece = pieces[at]
		if (piece !== undefined) {
			piece.marks = piece.marks.filter((m) => m !== mark)
		}
	}
	let steps = nested(pieces, crossing)
	for (;;) {
		const edges = steps.flatMap((step) =>
			step._tag !== "Close"
				? []
				: [step.from, step.to].flatMap((at) =>
						pieces[at]?.blank === true ? [{ at, mark: step.mark }] : [],
					),
		)
		if (edges.length === 0) {
			break
		}
		for (const { at, mark } of edges) {
			drop(at, mark)
		}
		steps = nested(pieces, crossing)
	}
	// Italic is `_` unless that would not read back: `_` can't open or close against a letter, and
	// a delimiter run opens or closes by the characters either side of it (`word**_both_**` is
	// not marked at all; `word***both***` is). Which one is known once the line is written.
	type Delimiter = { readonly mark: Mark; use: string }
	type Token = string | { readonly delimiter: Delimiter; readonly opens: boolean }
	const tokens: Array<Token> = []
	const open: Array<Delimiter> = []
	for (const step of steps) {
		if (step._tag === "Piece") {
			tokens.push(pieces[step.at]?.body ?? "")
		} else if (step._tag === "Open") {
			const delimiter = {
				mark: step.mark,
				use: step.mark === "bold" ? "**" : step.mark === "strike" ? "~~" : "_",
			}
			open.push(delimiter)
			tokens.push({ delimiter, opens: true })
		} else {
			const delimiter = open.pop()
			if (delimiter !== undefined) {
				tokens.push({ delimiter, opens: false })
			}
		}
	}
	const textOf = (token: Token) => (typeof token === "string" ? token : token.delimiter.use)
	/** Whether each run of delimiters beside the one at `at` reads as the opener or closer it is there to be. */
	const reads = (at: number) => {
		let from = at
		while (typeof tokens[from - 1] === "object") {
			from -= 1
		}
		let to = at
		while (typeof tokens[to + 1] === "object") {
			to += 1
		}
		const before = tokens[from - 1]
		const after = tokens[to + 1]
		const group = tokens
			.slice(from, to + 1)
			.flatMap((token) => (typeof token === "string" ? [] : [token]))
		let i = 0
		for (let first = group[i]; first !== undefined; first = group[i]) {
			const char = first.delimiter.use.charAt(0)
			let j = i
			while (j + 1 < group.length && group[j + 1]?.delimiter.use.charAt(0) === char) {
				j += 1
			}
			const run = delimiters(
				char,
				group.slice(i, j + 1).reduce((length, token) => length + token.delimiter.use.length, 0),
				i === 0 ? (before === undefined ? undefined : textOf(before).at(-1)) : char,
				j === group.length - 1
					? after === undefined
						? undefined
						: textOf(after)[0]
					: group[j + 1]?.delimiter.use.charAt(0),
			)
			const part = group.slice(i, j + 1)
			if (run._tag !== "Delimiters") {
				return false
			}
			if (part.some((token) => token.opens) && !run.canOpen) {
				return false
			}
			if (part.some((token) => !token.opens) && !run.canClose) {
				return false
			}
			i = j + 1
		}
		return true
	}
	tokens.forEach((token, at) => {
		if (typeof token === "string" || !token.opens || token.delimiter.mark !== "italic") {
			return
		}
		const closing = tokens.findIndex(
			(other) => typeof other === "object" && other.delimiter === token.delimiter && !other.opens,
		)
		if (!reads(at) || !reads(closing)) {
			token.delimiter.use = "*"
		}
	})
	return tokens.map(textOf).join("")
}

const markedChars = (content: ReadonlyArray<Inline>) =>
	content.flatMap((inline) =>
		Array.from(inline.text).map(
			(char) =>
				`${char}${/\s/u.test(char) ? "" : [...(inline.marks ?? [])].toSorted().join()}|${inline.href ?? ""}`,
		),
	)

/** Whether Markdown reads back as the pieces it was written from, but for marks on spaces at their ends. */
const readsAs = (written: string, pieces: ReadonlyArray<Piece>) => {
	const wanted = pieces.flatMap((piece) => parseInline(piece.body, piece.marks))
	return markedChars(parseInline(written)).join("\n") === markedChars(wanted).join("\n")
}

// Underline and the two colors have no delimiters in Markdown. Where they are kept they are written
// as the HTML a Markdown text may hold: `<u>`, and `<span>` and `<mark>` with the color's name.
const isColor = Schema.is(OptionTone)
const TAG = /^<(u|span|mark)(?: data-color="([a-z]+)")?>/u

/** Where the tag opened before `from` closes: past escapes and code, in which the same letters are text. */
const closingAt = (source: string, from: number, close: string): number => {
	let i = from
	while (i < source.length) {
		if (source.startsWith(close, i)) {
			return i
		}
		if (source[i] === "`") {
			const ticks = /^`+/u.exec(source.slice(i))?.[0] ?? "`"
			const end = Array.from(source.slice(i + ticks.length).matchAll(/`+/gu)).find(
				(run) => run[0].length === ticks.length,
			)
			i += ticks.length + (end === undefined ? 0 : end.index + ticks.length)
		} else {
			i += source[i] === "\\" ? 2 : 1
		}
	}
	return -1
}

/** What a tag at the start of `source` says of the runs inside it, and how much of `source` it takes. */
const readTag = (
	source: string,
): { readonly content: ReadonlyArray<Inline>; readonly length: number } | null => {
	const [opening, name, tone] = TAG.exec(source) ?? []
	if (opening === undefined || name === undefined || (name === "u") !== (tone === undefined)) {
		return null
	}
	const close = `</${name}>`
	const end = closingAt(source, opening.length, close)
	if (end < 0) {
		return null
	}
	const inside = parseInline(source.slice(opening.length, end))
	const content = inside.map((inline): Inline =>
		name === "u"
			? { ...inline, marks: [...(inline.marks ?? []), "underline"] }
			: !isColor(tone)
				? inline
				: name === "span"
					? { ...inline, color: tone }
					: { ...inline, highlight: tone },
	)
	return { content, length: end + close.length }
}

/** A line's runs as Markdown with nothing left out: each stretch alike in underline and colors, in its tags. */
const taggedMarkdown = (line: ReadonlyArray<Inline>): string => {
	const tagsOf = (inline: Inline) => [
		...((inline.marks ?? []).includes("underline") ? [["<u>", "</u>"] as const] : []),
		...(inline.color === undefined
			? []
			: [[`<span data-color="${inline.color}">`, "</span>"] as const]),
		...(inline.highlight === undefined
			? []
			: [[`<mark data-color="${inline.highlight}">`, "</mark>"] as const]),
	]
	const stretches: Array<{
		readonly tags: ReturnType<typeof tagsOf>
		readonly runs: Array<Inline>
	}> = []
	for (const inline of line) {
		const tags = tagsOf(inline)
		const last = stretches.at(-1)
		if (last !== undefined && last.tags.join() === tags.join()) {
			last.runs.push(inline)
		} else {
			stretches.push({ tags, runs: [inline] })
		}
	}
	return stretches
		.map(({ tags, runs }) =>
			tags.reduceRight((inside, [open, close]) => `${open}${inside}${close}`, inlineMarkdown(runs)),
		)
		.join("")
}

/**
 * A cell's Markdown with every pipe in it escaped. Words already write theirs (`\|`), but a code span
 * holds its characters as they are, and a bare pipe there would end the cell: the table split in two
 * columns where the writer had one. A table reader takes `\|` back to `|` inside code as well.
 */
const inCell = (markdown: string): string =>
	markdown.replaceAll(/(\\*)\|/gu, (all, slashes: string) =>
		slashes.length % 2 === 1 ? all : `${slashes}\\|`,
	)

/** A line's runs as Markdown: one writer for every mark, so that what it writes reads back the same. */
const inlineMarkdown = (line: ReadonlyArray<Inline>): string => {
	// what Markdown can't say (a color, underline) is left out first, so runs it can't tell apart
	// are one: two code spans side by side would read back as one with backticks in it
	const content = normalize(
		line.map(({ color: _color, highlight: _highlight, ...inline }) => ({
			...inline,
			marks: (inline.marks ?? []).filter((mark) => mark !== "underline"),
		})),
	)
	const pieces: Array<Piece> = []
	let i = 0
	for (let inline = content[i]; inline !== undefined; inline = content[i]) {
		if (inline.mention !== undefined) {
			const label = `@${escapeMarkdown(inline.mention.label)}`
			pieces.push({
				body: inline.mention.href === undefined ? label : `[${label}](${inline.mention.href})`,
				blank: false,
				marks: [],
			})
			i += 1
			continue
		}
		if (inline.href !== undefined) {
			// the runs of one link go inside its brackets, marks and all: a mark written around
			// the brackets could not open after a word (`word**[` is not bold in Markdown)
			let end = i
			while (
				end + 1 < content.length &&
				content[end + 1]?.mention === undefined &&
				content[end + 1]?.href === inline.href
			) {
				end += 1
			}
			const inside = content.slice(i, end + 1).map(({ href: _, ...run }) => run)
			pieces.push({ body: `[${inlineMarkdown(inside)}](${inline.href})`, blank: false, marks: [] })
			i = end + 1
			continue
		}
		const marks = emphasisOf(inline)
		if ((inline.marks ?? []).includes("code")) {
			// code in a line can't hold a line break: each of its lines is code of its own
			inline.text.split("\n").forEach((line, at) => {
				if (at > 0) {
					pieces.push({ body: "\\\n", blank: true, marks })
				}
				if (line !== "") {
					pieces.push({ body: inlineCode(line), blank: false, marks })
				}
			})
		} else {
			pieces.push(
				...textPieces(inline.text, marks, (text) => escapeMarkdown(text).replaceAll("\n", "\\\n")),
			)
		}
		i += 1
	}
	return writeMarked(pieces)
}

/**
 * The first way of writing the pieces that reads back as them: crossing marks split one way, then
 * the other. Marks that cross inside words can have no Markdown at all; then the line is written
 * without italic, then without strike too, so that what is saved always reads back as saved: a
 * mark lost, never a line turned into literal delimiters.
 */
const writeMarked = (pieces: ReadonlyArray<Piece>): string => {
	const written = writeEmphasis(pieces, "Reopen")
	if (!pieces.some((piece) => piece.marks.length > 0) || readsAs(written, pieces)) {
		return written
	}
	const reach = writeEmphasis(pieces, "Reach")
	if (readsAs(reach, pieces)) {
		return reach
	}
	const lose = (["italic", "strike", "bold"] as const).find((mark) =>
		pieces.some((piece) => piece.marks.includes(mark)),
	)
	return writeMarked(
		pieces.map((piece) => ({ ...piece, marks: piece.marks.filter((mark) => mark !== lose) })),
	)
}

// What a block is that Markdown has no way to say (that it folds, how deep it sits, its column, its
// color) is written after its words as a comment, `<!-- block: toggle column=1 -->`, which a Markdown
// reader shows as nothing. Words never read as one: a `<` typed in them is written escaped.
const NOTE = /[ \t]*(?<!\\)<!-- block: ([^<>|\n]+) -->/u
const NOTE_IN_TABLE = new RegExp(`^\\|${NOTE.source}`, "u")
const NOTE_AT_END = new RegExp(`${NOTE.source}\\s*$`, "u")

const noteOf = (block: Block): string => {
	const says = [
		...(block.type === "toggle" || block.toggle === true ? ["toggle"] : []),
		// a list item's depth, and a picture's, are the spaces before it
		...(indentOf(block) === 0 || isListLike(block.type) || block.type === "image"
			? []
			: [`indent=${indentOf(block)}`]),
		...(block.column === undefined ? [] : [`column=${block.column}`]),
		...(block.color === undefined ? [] : [`color=${block.color}`]),
		...(block.note === undefined ? [] : [block.note]),
	]
	return says.length === 0 ? "" : `<!-- block: ${says.join(" ")} -->`
}

/** A block's Markdown with its note: after its words, in a table's first cell, or on the line that opens code. */
const withNote = (written: string, block: Block): string => {
	const note = noteOf(block)
	if (note === "") {
		return written
	}
	if (block.type === "table") {
		return written.replace("|", () => `| ${note}`)
	}
	if (block.type === "code") {
		return written.replace("\n", () => ` ${note}\n`)
	}
	return written.trim() === "" ? note : `${written} ${note}`
}

/**
 * What a note says, as the fields of the block it is on. A word that says nothing here (from a newer
 * editor, or one that can't be so of this block) is kept in `note`, so a save writes it back.
 */
const notedFields = (note: string | undefined, mayFold: boolean): Partial<Block> => {
	const fields: Draft<Partial<Block>> = {}
	const unknown: Array<string> = []
	for (const word of (note ?? "").split(" ")) {
		const [name, value = ""] = word.split("=")
		const count = /^\d{1,2}$/u.test(value) ? Number(value) : undefined
		if (word === "toggle" && mayFold) {
			fields.toggle = true
		} else if (name === "indent" && count !== undefined && count > 0) {
			fields.indent = Math.min(MAX_INDENT, count)
		} else if (name === "column" && count !== undefined) {
			fields.column = count
		} else if (name === "color" && isColor(value)) {
			fields.color = value
		} else if (word !== "") {
			unknown.push(word)
		}
	}
	if (unknown.length > 0) {
		fields.note = unknown.join(" ")
	}
	return fields
}

/** A block as read, with what its note says of it. A bullet that folds is a toggle; only a heading folds otherwise. */
const noted = (block: Block, note: string | undefined): Block => {
	const { toggle, ...fields } = notedFields(
		note,
		block.type === "bulleted" || isHeadingType(block.type),
	)
	const read: Block = { ...block, ...fields }
	if (toggle !== true) {
		return read
	}
	return block.type === "bulleted" ? { ...read, type: "toggle" } : { ...read, toggle: true }
}

/**
 * The document as Markdown (with task lists, strikethrough, and alerts for callouts). `lossless` is
 * for text that is read back as blocks: each block says what Markdown can't, in a note after it.
 * Left out, that is dropped: text for people and other apps. Which blocks are folded is never said:
 * it is how a reader has the page open, not what the page says.
 */
export const toMarkdown = (
	blocks: ReadonlyArray<Block>,
	options: { readonly lossless?: boolean } = {},
): string => {
	const numbers = numbering(blocks)
	const inlineText = options.lossless === true ? taggedMarkdown : inlineMarkdown
	const lines: Array<string> = []
	let previous: Block | undefined
	// how wide the marker is of the latest list item at each level: an item nests by their sum
	const markers: Array<number> = []
	for (const each of blocks) {
		// a view drawn from a code block is copied as that code
		const block = each.type === "database" && each.language !== undefined ? asWritten(each) : each
		const pad = "  ".repeat(indentOf(block))
		const marker =
			block.type === "numbered"
				? `${numbers.get(block.id) ?? 1}. `.length
				: block.type === "bulleted" || block.type === "toggle" || block.type === "todo"
					? 2
					: undefined
		const level = indentOf(block)
		if (marker === undefined) {
			markers.length = 0
		} else {
			markers.length = Math.min(markers.length, level)
			while (markers.length < level) {
				markers.push(2)
			}
		}
		const listPad = " ".repeat(markers.reduce((sum, width) => sum + width, 0))
		if (marker !== undefined) {
			markers.push(marker)
		}
		const text = asWords(inlineText(withoutTail(block.content)), block.type !== "paragraph")
		const tight = previous !== undefined && isListLike(previous.type) && isListLike(block.type)
		if (previous !== undefined) {
			lines.push(tight ? "\n" : "\n\n")
		}
		switch (block.type) {
			case "heading1":
				lines.push(`# ${text}`)
				break
			case "heading2":
				lines.push(`## ${text}`)
				break
			case "heading3":
				lines.push(`### ${text}`)
				break
			case "bulleted":
			case "toggle":
				lines.push(`${listPad}- ${text}`)
				break
			case "numbered":
				lines.push(`${listPad}${numbers.get(block.id) ?? 1}. ${text}`)
				break
			case "todo":
				lines.push(`${listPad}- [${block.checked === true ? "x" : " "}] ${text}`)
				break
			case "quote":
				lines.push(`> ${text.replaceAll("\\\n", "\n> ")}`)
				break
			case "callout":
				lines.push(`> [!NOTE]\n> ${text.replaceAll("\\\n", "\n> ")}`)
				break
			case "code": {
				const value = plainText(block.content)
				const fence = codeFence(value, 3)
				lines.push(`${fence}${block.language ?? ""}\n${value}\n${fence}`)
				break
			}
			case "divider":
				lines.push("---")
				break
			case "toc":
				lines.push("[TOC]")
				break
			case "button":
				lines.push(`${pad}${text}`)
				break
			case "table": {
				const rows = tableRows(block).map(
					(r) =>
						`| ${r.map((c) => inCell(inlineText(c)).replaceAll("\\\n", "<br>") || " ").join(" | ")} |`,
				)
				const headRow = tableRows(block)[0] ?? []
				const rule = `|${headRow.map(() => " --- ").join("|")}|`
				// Markdown tables always have a header: without one, an empty row names the columns
				// A header row nobody has named yet is still a row of the table: it is written with a mark
				// (EMPTY_HEAD, a comment a Markdown reader shows as nothing), so reading it back does not
				// take it for "no header" and drop it
				const blankHead =
					block.table?.header === true && headRow.every((c) => inlineMarkdown(c) === "")
				const head =
					block.table?.header === true
						? blankHead
							? [`| ${headRow.map((_, j) => (j === 0 ? EMPTY_HEAD : " ")).join(" | ")} |`]
							: rows.slice(0, 1)
						: [`|${headRow.map(() => "   ").join("|")}|`]
				lines.push(
					[...head, rule, ...(block.table?.header === true ? rows.slice(1) : rows)].join("\n"),
				)
				break
			}
			case "image":
				lines.push(
					block.image === undefined
						? ""
						: `${pad}![${escapeMarkdown(plainText(block.content) || (block.image.alt ?? ""))}](${block.image.src})`,
				)
				break
			case "embed":
			case "database":
				lines.push(
					block.embed === undefined
						? ""
						: block.embed.media === "math" && block.embed.detail !== undefined
							? `$$${block.embed.detail}$$`
							: block.embed.href === undefined
								? escapeMarkdown(block.embed.title)
								: `[${escapeMarkdown(block.embed.title)}](${block.embed.href})`,
				)
				break
			default:
				lines.push(`${pad}${text}`)
		}
		if (options.lossless === true) {
			lines.push(withNote(lines.pop() ?? "", block))
		}
		previous = block
	}
	return lines.join("")
}

// ---------------------------------------------------------------------------
// HTML, for what's copied out to other apps (mail, other documents)
// ---------------------------------------------------------------------------

const escapeHtml = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

const inlineHtml = (content: ReadonlyArray<Inline>) =>
	content
		.map((inline) => {
			const href = safeHref(inline.mention?.href ?? inline.href ?? "")
			let html = escapeHtml(
				inline.mention === undefined ? inline.text : `@${inline.mention.label}`,
			).replaceAll("\n", "<br>")
			for (const [mark, tag] of [
				["code", "code"],
				["strike", "s"],
				["underline", "u"],
				["italic", "em"],
				["bold", "strong"],
			] as const) {
				if (inline.marks?.includes(mark) === true) {
					html = `<${tag}>${html}</${tag}>`
				}
			}
			return href === undefined ? html : `<a href="${escapeHtml(href)}">${html}</a>`
		})
		.join("")

const htmlTags: Partial<Record<BlockType, string>> = {
	heading1: "h1",
	heading2: "h2",
	heading3: "h3",
	quote: "blockquote",
	callout: "blockquote",
}

/**
 * The blocks as plain HTML: headings, paragraphs, nested lists, quotes, code, rules, pictures and
 * links. Words from one line are just their text and marks, to land inside the line they're pasted in.
 */
export const toHtml = (blocks: ReadonlyArray<Block>): string => {
	const one = blocks.length === 1 ? blocks[0] : undefined
	if (one !== undefined && isTextBlock(one) && one.type !== "code") {
		return inlineHtml(one.content)
	}
	const out: Array<string> = []
	const lists: Array<{ readonly tag: "ul" | "ol"; readonly depth: number }> = []
	const closeTo = (
		keep: (list: { readonly tag: "ul" | "ol"; readonly depth: number }) => boolean,
	) => {
		for (let last = lists.at(-1); last !== undefined && !keep(last); last = lists.at(-1)) {
			lists.pop()
			out.push(`</${last.tag}>`)
		}
	}
	for (const block of blocks) {
		const text = inlineHtml(block.content)
		const tag = block.type === "numbered" ? "ol" : isListLike(block.type) ? "ul" : null
		if (tag === null) {
			closeTo(() => false)
			if (block.type === "code") {
				out.push(`<pre><code>${escapeHtml(plainText(block.content))}</code></pre>`)
			} else if (block.type === "divider") {
				out.push("<hr>")
			} else if (block.type === "table") {
				const head = block.table?.header === true
				const cells = tableRows(block).map(
					(r, i) =>
						`<tr>${r.map((c) => (head && i === 0 ? `<th>${inlineHtml(c)}</th>` : `<td>${inlineHtml(c)}</td>`)).join("")}</tr>`,
				)
				out.push(
					`<table>${head ? `<thead>${cells[0]}</thead><tbody>${cells.slice(1).join("")}</tbody>` : `<tbody>${cells.join("")}</tbody>`}</table>`,
				)
			} else if (block.type === "image") {
				const src = block.image === undefined ? undefined : imageSrc(block.image.src)
				if (src !== undefined) {
					out.push(
						`<img src="${escapeHtml(src)}" alt="${escapeHtml(plainText(block.content) || (block.image?.alt ?? ""))}">`,
					)
				}
			} else if (block.embed !== undefined) {
				const href = safeHref(block.embed.href ?? "")
				const title = escapeHtml(block.embed.title)
				out.push(
					`<p>${href === undefined ? title : `<a href="${escapeHtml(href)}">${title}</a>`}</p>`,
				)
			} else if (text !== "" || block.type === "paragraph") {
				const element = htmlTags[block.type] ?? "p"
				out.push(`<${element}>${text}</${element}>`)
			}
			continue
		}
		const depth = indentOf(block)
		closeTo((list) => list.depth < depth || (list.depth === depth && list.tag === tag))
		const deepest = lists.at(-1)
		if (deepest === undefined || deepest.depth < depth) {
			out.push(`<${tag}>`)
			lists.push({ tag, depth })
		}
		const box = block.type === "todo" ? (block.checked === true ? "☑ " : "☐ ") : ""
		out.push(`<li>${box}${text}</li>`)
	}
	closeTo(() => false)
	return out.join("")
}

/** A part of a line being read: words already read, or a run of `*`, `_` or `~` that may mark them. */
type Reading =
	| { readonly _tag: "Read"; readonly content: ReadonlyArray<Inline>; readonly added: Array<Mark> }
	| {
			readonly _tag: "Delimiters"
			readonly char: string
			readonly length: number
			left: number
			canOpen: boolean
			canClose: boolean
			readonly added: Array<Mark>
	  }

/** A run of delimiters, and whether it can open or close a mark by the characters on either side. */
const delimiters = (
	char: string,
	length: number,
	before: string | undefined,
	after: string | undefined,
): Reading => {
	const leftFlanking =
		!isBlank(after) && (!isPunctuation(after) || isBlank(before) || isPunctuation(before))
	const rightFlanking =
		!isBlank(before) && (!isPunctuation(before) || isBlank(after) || isPunctuation(after))
	const underscore = char === "_"
	return {
		_tag: "Delimiters",
		char,
		length,
		left: length,
		canOpen: leftFlanking && (!underscore || !rightFlanking || isPunctuation(before)),
		canClose: rightFlanking && (!underscore || !leftFlanking || isPunctuation(after)),
		added: [],
	}
}

type Run = Extract<Reading, { readonly _tag: "Delimiters" }>

/** Whether an opener and a closer may pair: their char, and the rule of three for runs that can do both. */
const pairs = (opener: Run, closer: Run) => {
	if (opener.char !== closer.char || !opener.canOpen || opener.left === 0) {
		return false
	}
	if (opener.char === "~") {
		return opener.left === 2 && closer.left === 2
	}
	const both = opener.canClose || closer.canOpen
	return !(
		both &&
		(opener.length + closer.length) % 3 === 0 &&
		!(opener.length % 3 === 0 && closer.length % 3 === 0)
	)
}

/** `[words](address)` in markdown, at the start of what is left to read. */
const INLINE_LINK = new RegExp(String.raw`^\[((?:\\[\s\S]|[^\]\\])*)\]\((${ADDRESS})\)`, "u")
/** A line that is a picture alone: `![words](address)`. */
const PICTURE = new RegExp(String.raw`^!\[([^\]]*)\]\((${ADDRESS})\)$`, "u")
/** A web address on its own in markdown, `<…>` around it or not: the start of what is left to read. */
const AUTOLINK = /^<(https?:\/\/[^\s<>]+)>/iu
const BARE_ADDRESS = /^(?:https?:\/\/|www\.)[^\s<>*~`]+/iu
const WEB_ADDRESS = /^(?:https?:\/\/|www\.)\S+$/iu
/** The word just before the space that ends `text`. */
const wordBefore = (text: string): string => {
	const body = text.slice(0, -1)
	return body.slice(Math.max(body.lastIndexOf(" "), body.lastIndexOf("\n")) + 1)
}
/** The address written, as a page may follow it: a "www." one is on the web as http. */
const webAddress = (address: string) => (/^www\./iu.test(address) ? `http://${address}` : address)
/** `[words](address)` just typed, its bracket closed at the caret. */
const TYPED_LINK = new RegExp(String.raw`\[([^[\]]+)\]\((${ADDRESS})\)$`, "u")

/**
 * Reads `**bold**`, `*italic*` (or `_`), `` `code` ``, `~~strike~~` and `[text](url)`, as
 * Markdown pairs its delimiters: by the characters on either side of each run, nearest opener
 * first, never into or out of a link's text. Anything else is text.
 */
export const parseInline = (
	source: string,
	marks: ReadonlyArray<Mark> = [],
): ReadonlyArray<Inline> => {
	const parts: Array<Reading> = []
	let text = ""
	const flush = () => {
		if (text !== "") {
			parts.push({ _tag: "Read", content: [{ text }], added: [] })
		}
		text = ""
	}
	let i = 0
	while (i < source.length) {
		const rest = source.slice(i)
		const ch = source.charAt(i)
		if (ch === "\\" && i + 1 < source.length) {
			text += source[i + 1] === "\n" ? "\n" : source[i + 1]
			i += 2
			continue
		}
		if (ch === "`") {
			const opening = /^`+/u.exec(rest)?.[0] ?? "`"
			const body = rest.slice(opening.length)
			const closing = Array.from(body.matchAll(/`+/gu)).find(
				(run) => run[0].length === opening.length,
			)
			if (closing === undefined) {
				text += opening
				i += opening.length
				continue
			}
			flush()
			const value = body.slice(0, closing.index).replaceAll(/\r\n|[\r\n]/gu, " ")
			const trim = value.startsWith(" ") && value.endsWith(" ") && /[^ ]/u.test(value)
			parts.push({
				_tag: "Read",
				content: [{ text: trim ? value.slice(1, -1) : value, marks: ["code"] }],
				added: [],
			})
			i += opening.length + closing.index + closing[0].length
			continue
		}
		const autolink = ch === "<" ? AUTOLINK.exec(rest) : null
		const autohref = autolink === null ? undefined : safeHref(autolink[1] ?? "")
		if (autolink !== null && autohref !== undefined) {
			flush()
			parts.push({
				_tag: "Read",
				content: [{ text: autolink[1] ?? "", href: autohref }],
				added: [],
			})
			i += autolink[0].length
			continue
		}
		const tag = ch === "<" ? readTag(rest) : null
		if (tag !== null) {
			flush()
			parts.push({ _tag: "Read", content: tag.content, added: [] })
			i += tag.length
			continue
		}
		const link = INLINE_LINK.exec(rest)
		if (link !== null) {
			flush()
			const href = safeHref(link[2] ?? "")
			const inner = parseInline(link[1] ?? "")
			parts.push({
				_tag: "Read",
				content: href === undefined ? inner : inner.map((x) => ({ ...x, href })),
				added: [],
			})
			i += link[0].length
			continue
		}
		// an address standing alone in the words is a link, as it is in a message; not one inside a word
		const bare = /[\p{L}\p{N}]/u.test(source.charAt(i - 1)) ? null : BARE_ADDRESS.exec(rest)
		if (bare !== null) {
			const address = bareAddress(bare[0])
			const href = safeHref(webAddress(address))
			if (href !== undefined && address.length > 4) {
				flush()
				parts.push({ _tag: "Read", content: [{ text: address, href }], added: [] })
				i += address.length
				continue
			}
		}
		if (ch === "*" || ch === "_" || ch === "~") {
			let length = 1
			while (source[i + length] === ch) {
				length += 1
			}
			const run = ch.repeat(length)
			// strike is two tildes; any other number of them is text
			if (ch === "~" && run.length !== 2) {
				text += run
				i += run.length
				continue
			}
			flush()
			parts.push(delimiters(ch, run.length, source[i - 1], source[i + run.length]))
			i += run.length
			continue
		}
		text += ch
		i += 1
	}
	flush()
	parts.forEach((closer, at) => {
		if (closer._tag !== "Delimiters" || !closer.canClose) {
			return
		}
		while (closer.left > 0) {
			const from = parts.findLastIndex(
				(part, j) => j < at && part._tag === "Delimiters" && pairs(part, closer),
			)
			const opener = parts[from]
			if (opener?._tag !== "Delimiters") {
				return
			}
			const used = opener.char === "~" ? 2 : opener.left >= 2 && closer.left >= 2 ? 2 : 1
			const mark: Mark = opener.char === "~" ? "strike" : used === 2 ? "bold" : "italic"
			for (const part of parts.slice(from + 1, at)) {
				part.added.push(mark)
				// a run inside the pair can no longer pair across it
				if (part._tag === "Delimiters") {
					part.canOpen = false
					part.canClose = false
				}
			}
			opener.left -= used
			closer.left -= used
		}
	})
	return normalize(
		parts.flatMap((part) => {
			if (part._tag === "Read") {
				return part.content.map((x) => ({
					...x,
					marks: [...marks, ...(x.marks ?? []), ...part.added],
				}))
			}
			return part.left === 0
				? []
				: [{ text: part.char.repeat(part.left), marks: [...marks, ...part.added] }]
		}),
	)
}

const HEADINGS = ["heading1", "heading2", "heading3"] as const
/** The heading block for a level, the third for any deeper. */
const headingOf = (level: number): BlockType => HEADINGS[Math.min(3, level) - 1] ?? "heading3"

/** Reads Markdown into blocks, line by line. It never fails: what it doesn't know stays text. */
export const fromMarkdown = (source: string, makeId: MakeId = newBlockId): ReadonlyArray<Block> => {
	const lines = source.replaceAll("\r\n", "\n").split("\n")
	const out: Array<Block> = []
	let paragraphLines: Array<string> = []
	const flush = (note?: string) => {
		if (paragraphLines.length > 0) {
			out.push(
				noted(
					{ id: makeId(), type: "paragraph", content: parseInline(paragraphLines.join("\n")) },
					note,
				),
			)
		}
		paragraphLines = []
	}
	let i = 0
	// the list items above the line being read, outermost first, with the column each starts at and
	// the one its words start at: a list line goes in under the items it is indented past
	const trail: Array<{ readonly column: number; readonly words: number }> = []
	/** A line's words, and the note it ends with, if any. */
	interface NotedWords {
		readonly words: string
		readonly note: string | undefined
	}

	/** The words of a list item or a heading: its line, and the next for as long as one ends in a line break (`\`). */
	const wordsFrom = (first: string): NotedWords => {
		let words = first
		while (/(?<!\\)(?:\\\\)*\\$/u.test(words) && (lines[i + 1] ?? "").trim() !== "") {
			i += 1
			words += `\n${(lines[i] ?? "").trim()}`
		}
		return { words: words.replace(NOTE_AT_END, ""), note: NOTE_AT_END.exec(words)?.[1] }
	}
	while (i < lines.length) {
		const whole = lines[i] ?? ""
		const note = NOTE_AT_END.exec(whole)?.[1]
		const line = note === undefined ? whole : whole.replace(NOTE_AT_END, "")
		const fence = /^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/u.exec(line)
		if (fence !== null) {
			flush()
			const body: Array<string> = []
			i += 1
			const opening = fence[1] ?? ""
			while (i < lines.length) {
				const closing = /^\s*(`+|~+)\s*$/u.exec(lines[i] ?? "")?.[1]
				if (
					closing !== undefined &&
					closing[0] === opening[0] &&
					closing.length >= opening.length
				) {
					break
				}
				body.push(lines[i] ?? "")
				i += 1
			}
			i += 1
			const language = fence[2] === "" ? {} : { language: fence[2] ?? "" }
			out.push(
				noted(
					{
						id: makeId(),
						type: "code",
						content: body.length === 0 ? [] : [{ text: body.join("\n") }],
						...language,
					},
					note,
				),
			)
			continue
		}
		if (line.trim() === "" && note !== undefined) {
			// a line with no words yet, that has its place all the same
			flush()
			out.push(noted({ id: makeId(), type: "paragraph", content: [] }, note))
			i += 1
			continue
		}
		if (line.trim() === "") {
			flush()
			i += 1
			continue
		}
		const column = (/^\s*/u.exec(line)?.[0] ?? "").replaceAll("\t", "    ").length
		const trimmed = line.trim()
		// one with no words yet is its sign alone: the space after it doesn't outlast a save
		const heading = /^(#{1,6})(?:\s+(.*))?$/u.exec(trimmed)
		const picture = PICTURE.exec(trimmed)
		const task = /^[-*+]\s+\[([ xX])\](?:\s+(.*))?$/u.exec(trimmed)
		const bullet = /^(?:[-*+]\s+(.*)|-)$/u.exec(trimmed)
		const numbered = /^(\d+)(?:[.)]\s+(.*)|\.)$/u.exec(trimmed)
		const listed = task !== null || bullet !== null || numbered !== null
		if (listed) {
			const under = trail.findIndex((above) => above.column >= column)
			trail.length = under < 0 ? trail.length : under
			// spaces past the words of the item above, or of no item, are levels of two, as they are written
			let from = trail.at(-1)?.words ?? 0
			while (from + 2 <= column) {
				trail.push({ column: from, words: from + 2 })
				from += 2
			}
			trail.push({
				column,
				words: column + Math.max(2, /^(?:[-*+]|\d+[.)])\s*/u.exec(trimmed)?.[0].length ?? 0),
			})
		} else {
			trail.length = 0
		}
		const indent = Math.min(MAX_INDENT, listed ? trail.length - 1 : Math.floor(column / 2))
		const nest = indent > 0 ? { indent } : {}
		const tableCells = (row: string) =>
			row
				.trim()
				.replace(/^\|/u, "")
				.replace(/(?<!\\)\|$/u, "")
				.split(/(?<!\\)\|/u)
				.map((cell) =>
					parseInline(
						cell
							.trim()
							.replaceAll(String.raw`\|`, "|")
							.replaceAll(/<br\s*\/?>/giu, "\n"),
					),
				)
		if (
			trimmed.startsWith("|") &&
			/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/u.test(lines[i + 1]?.trim() ?? "")
		) {
			// a table: its header row, the rule under it, then its rows
			flush()
			// a header row written empty on purpose (EMPTY_HEAD): a row of the table, with nothing in it
			const blankHead = trimmed.includes(EMPTY_HEAD)
			const tableNote = NOTE_IN_TABLE.exec(trimmed)?.[1]
			const head = tableCells(trimmed.replace(EMPTY_HEAD, "").replace(NOTE_IN_TABLE, "|"))
			i += 2
			const body: Array<ReadonlyArray<ReadonlyArray<Inline>>> = []
			while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
				body.push(tableCells(lines[i] ?? ""))
				i += 1
			}
			const width = head.length
			const fit = (r: ReadonlyArray<ReadonlyArray<Inline>>) => [
				...r.slice(0, width),
				...Array.from({ length: Math.max(0, width - r.length) }, () => []),
			]
			// an empty header row is how Markdown writes a table without one
			const named = blankHead || head.some((c) => c.length > 0)
			out.push(
				noted(
					{
						id: makeId(),
						type: "table",
						content: [],
						table: {
							rows: (named ? [head, ...body] : body.length === 0 ? [head] : body).map(fit),
							...(named ? { header: true } : {}),
						},
					},
					tableNote,
				),
			)
			continue
		}
		if (/^\[toc\]$/iu.test(trimmed)) {
			flush()
			out.push(noted({ id: makeId(), type: "toc", content: [] }, note))
		} else if (/^(?:-{3,}|\*{3,}|_{3,})$/u.test(trimmed)) {
			flush()
			out.push(noted({ id: makeId(), type: "divider", content: [] }, note))
		} else if (picture !== null) {
			flush()
			// an address the page can't show (a file beside the one imported) keeps its place: the block
			// offers to choose a picture, and the address is written back as it came
			out.push(
				noted(
					makeBlock(makeId(), "image", parseInline(picture[1] ?? ""), {
						image: { src: (picture[2] ?? "").trim() },
						indent: indent > 0 ? indent : undefined,
					}),
					note,
				),
			)
		} else if (heading !== null) {
			flush()
			const level = Math.min(3, (heading[1] ?? "").length)
			const said =
				note === undefined ? wordsFrom(heading[2] ?? "") : { words: heading[2] ?? "", note }
			out.push(
				noted(
					{ id: makeId(), type: headingOf(level), content: parseInline(said.words) },
					said.note,
				),
			)
		} else if (task !== null) {
			flush()
			const said = note === undefined ? wordsFrom(task[2] ?? "") : { words: task[2] ?? "", note }
			out.push(
				noted(
					{
						id: makeId(),
						type: "todo",
						checked: task[1] !== " ",
						content: parseInline(said.words),
						...nest,
					},
					said.note,
				),
			)
		} else if (bullet !== null) {
			flush()
			const said =
				note === undefined ? wordsFrom(bullet[1] ?? "") : { words: bullet[1] ?? "", note }
			out.push(
				noted(
					{ id: makeId(), type: "bulleted", content: parseInline(said.words), ...nest },
					said.note,
				),
			)
		} else if (numbered !== null) {
			flush()
			const start = Number(numbered[1])
			const said =
				note === undefined ? wordsFrom(numbered[2] ?? "") : { words: numbered[2] ?? "", note }
			out.push(
				noted(
					{
						id: makeId(),
						type: "numbered",
						content: parseInline(said.words),
						...nest,
						...(start === 1 ? {} : { start }),
					},
					said.note,
				),
			)
		} else if (trimmed.startsWith(">")) {
			flush()
			const quoted: Array<string> = []
			while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
				quoted.push((lines[i] ?? "").trim().replace(/^>\s?/u, ""))
				i += 1
			}
			const alert = /^\[!(\w+)\]\s*$/u.exec(quoted[0] ?? "")
			const body = (alert === null ? quoted : quoted.slice(1)).join("\n")
			out.push(
				noted(
					{
						id: makeId(),
						type: alert === null ? "quote" : "callout",
						content: parseInline(body.replace(NOTE_AT_END, "")),
					},
					NOTE_AT_END.exec(body)?.[1],
				),
			)
			continue
		} else {
			paragraphLines.push(trimmed)
			// a note is the end of its block
			if (note !== undefined) {
				flush(note)
			}
		}
		i += 1
	}
	flush()
	return out
}

// ---------------------------------------------------------------------------
// Pasted HTML
// ---------------------------------------------------------------------------

/** What `fromHtml` reads of a node: the DOM's own shape, so the browser passes real nodes. */
export interface HtmlNodeLike {
	readonly nodeType: number
	readonly nodeName: string
	readonly textContent: string | null
	readonly childNodes: ArrayLike<HtmlNodeLike>
	readonly getAttribute?: (name: string) => string | null
}

const SKIP = new Set([
	"SCRIPT",
	"STYLE",
	"TEMPLATE",
	"NOSCRIPT",
	"IFRAME",
	"OBJECT",
	"EMBED",
	"SVG",
	"HEAD",
	"TITLE",
	"META",
	"LINK",
	"BUTTON",
	"SELECT",
	"TEXTAREA",
])
const BLOCK_TAGS = new Set([
	"P",
	"DIV",
	"H1",
	"H2",
	"H3",
	"H4",
	"H5",
	"H6",
	"LI",
	"BLOCKQUOTE",
	"PRE",
	"HR",
	"UL",
	"OL",
	"TABLE",
	"TR",
	"SECTION",
	"ARTICLE",
	"HEADER",
	"FOOTER",
	"MAIN",
	"ASIDE",
	"FIGURE",
	"DL",
	"DT",
	"DD",
	"BODY",
	"HTML",
])
/** The mark each formatting tag stands for. */
export const markTags: ReadonlyMap<string, Mark> = new Map([
	["B", "bold"],
	["STRONG", "bold"],
	["I", "italic"],
	["EM", "italic"],
	["U", "underline"],
	["INS", "underline"],
	["S", "strike"],
	["DEL", "strike"],
	["STRIKE", "strike"],
	["CODE", "code"],
	["KBD", "code"],
	["SAMP", "code"],
])

const children = (node: HtmlNodeLike) => Array.from(node.childNodes)
const attr = (node: HtmlNodeLike, name: string) => node.getAttribute?.(name) ?? null

/** Whether an element's style turns bold off. */
const unbolded = (node: HtmlNodeLike) =>
	/font-weight\s*:\s*(?:normal|[1-5]00)\b/u.test((attr(node, "style") ?? "").toLowerCase())

const styleMarks = (node: HtmlNodeLike): ReadonlyArray<Mark> => {
	const style = (attr(node, "style") ?? "").toLowerCase()
	const out: Array<Mark> = []
	if (/font-weight\s*:\s*(?:bold|[6-9]00)/u.test(style)) {
		out.push("bold")
	}
	if (/font-style\s*:\s*italic/u.test(style)) {
		out.push("italic")
	}
	if (/text-decoration[^;]*underline/u.test(style)) {
		out.push("underline")
	}
	if (/text-decoration[^;]*line-through/u.test(style)) {
		out.push("strike")
	}
	return out
}

/** The names pages give a language that a code block knows by another. */
const LANGUAGE_NAMES: ReadonlyMap<string, string> = new Map([
	["javascript", "js"],
	["jsx", "js"],
	["mjs", "js"],
	["typescript", "ts"],
	["tsx", "ts"],
	["sh", "bash"],
	["shell", "bash"],
	["zsh", "bash"],
	["console", "bash"],
	["py", "python"],
	["rb", "ruby"],
	["rs", "rust"],
	["yml", "yaml"],
	["golang", "go"],
	["md", "markdown"],
	["c++", "cpp"],
	["cs", "csharp"],
	["c#", "csharp"],
])

/** The language an element says its code is in, by the classes pages give it; undefined for none. */
const languageOn = (node: HtmlNodeLike): string | undefined => {
	const named =
		/(?:^|\s)(?:language-|lang-|highlight-source-)([\w+#-]+)/u.exec(
			attr(node, "class") ?? "",
		)?.[1] ??
		attr(node, "data-language") ??
		attr(node, "data-lang")
	const name = named?.trim().toLowerCase() ?? ""
	return !/^[\w+#-]+$/u.test(name) || /^(?:plain|text|plaintext|none|txt)$/u.test(name)
		? undefined
		: (LANGUAGE_NAMES.get(name) ?? name)
}

/** The language named on an element or on the only elements inside it, as `<pre><code class>` does. */
const languageIn = (node: HtmlNodeLike): string | undefined => {
	const inner = children(node).filter((child) => child.nodeType === 1)
	const [only, ...more] = inner
	return (
		languageOn(node) ?? (only !== undefined && more.length === 0 ? languageIn(only) : undefined)
	)
}

/** An element's text with its spaces as they are: a `<br>` and each box on it begin a line. */
const codeText = (node: HtmlNodeLike): string => {
	let text = ""
	const walk = (at: HtmlNodeLike) => {
		const tag = at.nodeName.toUpperCase()
		if (at.nodeType === 3) {
			text += at.textContent ?? ""
		} else if (tag === "BR") {
			text += "\n"
		} else if (at.nodeType === 1 && !SKIP.has(tag)) {
			const boxed = at !== node && BLOCK_TAGS.has(tag)
			if (boxed && text !== "" && !text.endsWith("\n")) {
				text += "\n"
			}
			const from = text.length
			children(at).forEach(walk)
			if (boxed && text.length > from && !text.endsWith("\n")) {
				text += "\n"
			}
		}
	}
	walk(node)
	return text.replaceAll("\r\n", "\n").replace(/\n$/u, "")
}

/** Whether an element is a code editor's copy: its lines in a fixed-width font, every space kept. */
const isEditorCopy = (node: HtmlNodeLike) => {
	const style = (attr(node, "style") ?? "").toLowerCase()
	return (
		/white-space\s*:\s*pre\s*(?:;|$)/u.test(style) &&
		/font-family[^;]*(?:mono|menlo|consolas|courier)/u.test(style)
	)
}

/**
 * Reads pasted HTML (already parsed into an inert document, as DOMParser does) into blocks. Only
 * text, a fixed set of marks, links with safe URLs, and block structure come through; scripts,
 * styles, attributes, images and everything else are dropped.
 */
export const fromHtml = (root: HtmlNodeLike, makeId: MakeId = newBlockId): ReadonlyArray<Block> => {
	const out: Array<Block> = []
	let line: Array<Inline> = []
	let lineBlock: Omit<Block, "id" | "content"> = { type: "paragraph" }
	// the link around the boxes being read: a whole card in one `<a>`
	let around: string | undefined
	// the language named on a box around the code being read
	let spoken: string | undefined
	/** Ends the line being read and begins another in the same block, when it has words. */
	const breakLine = () => {
		while (line.length > 0 && line.at(-1)?.text.trim() === "") {
			line.pop()
		}
		const last = line.at(-1)
		if (last !== undefined) {
			line = [...line.slice(0, -1), { ...last, text: last.text.trimEnd() }, { text: "\n" }]
		}
	}
	const code = (text: string, language: string | undefined) =>
		out.push({
			id: makeId(),
			type: "code",
			...(language === undefined ? {} : { language }),
			content: normalize([{ text }]),
		})
	const flush = () => {
		const content = normalize(line)
		const text = plainText(content)
		if (text.trim() !== "" || lineBlock.type === "todo") {
			const trimmed = normalize(
				content.map((inline, i) => {
					const start = i === 0 ? inline.text.trimStart() : inline.text
					return { ...inline, text: i === content.length - 1 ? start.trimEnd() : start }
				}),
			)
			out.push({ id: makeId(), ...lineBlock, content: trimmed })
		}
		line = []
		lineBlock = { type: "paragraph" }
	}
	const walkInline = (
		node: HtmlNodeLike,
		marks: ReadonlyArray<Mark>,
		href: string | undefined,
		pre: boolean,
	) => {
		if (node.nodeType === 3) {
			const raw = node.textContent ?? ""
			const text = pre ? raw : raw.replaceAll(/\s+/gu, " ")
			if (text !== "") {
				line.push(run(text, marks, href))
			}
			return
		}
		if (node.nodeType !== 1) {
			return
		}
		const tag = node.nodeName.toUpperCase()
		if (SKIP.has(tag)) {
			return
		}
		if (tag === "BR") {
			line.push({ text: "\n" })
			return
		}
		if (tag === "INPUT" && (attr(node, "type") ?? "").toLowerCase() === "checkbox") {
			lineBlock = { ...lineBlock, type: "todo", checked: attr(node, "checked") !== null }
			return
		}
		if (tag === "IMG") {
			const src = imageSrc(attr(node, "src") ?? "")
			const alt = (attr(node, "alt") ?? "").trim()
			if (src === undefined) {
				if (alt !== "") {
					line.push({ text: alt })
				}
				return
			}
			const keep = lineBlock
			flush()
			const width = Number(attr(node, "width"))
			const height = Number(attr(node, "height"))
			out.push(
				makeBlock(makeId(), "image", [], {
					image: {
						src,
						...(alt === "" ? {} : { alt }),
						...(width > 0 && height > 0 ? { width, height } : {}),
					},
				}),
			)
			lineBlock = keep
			return
		}
		if (BLOCK_TAGS.has(tag)) {
			walkBlock(node, marks, 0)
			return
		}
		const mark = markTags.get(tag)
		const styled = [...marks, ...(mark === undefined ? [] : [mark]), ...styleMarks(node)]
		// a `<b style="font-weight:normal">` wrapper, as some apps put around everything they copy, isn't bold
		const next = unbolded(node) ? styled.filter((m) => m !== "bold") : styled
		const link = tag === "A" ? safeHref(attr(node, "href") ?? "") : href
		const outer = around
		around = link
		for (const child of children(node)) {
			walkInline(child, next, link, pre)
		}
		around = outer
	}
	const walkBlock = (
		node: HtmlNodeLike,
		marks: ReadonlyArray<Mark>,
		depth: number,
		listType?: BlockType,
		/** what a paragraph in this element is: a quote's are the quote */
		words: "paragraph" | "quote" = "paragraph",
	) => {
		const tag = node.nodeName.toUpperCase()
		if (SKIP.has(tag)) {
			return
		}
		const nest = depth > 0 ? { indent: Math.min(MAX_INDENT, depth) } : {}
		switch (tag) {
			case "HR":
				flush()
				out.push({ id: makeId(), type: "divider", content: [] })
				return
			case "UL":
			case "OL":
				flush()
				for (const child of children(node)) {
					if (child.nodeName.toUpperCase() === "LI") {
						walkBlock(child, marks, depth, tag === "OL" ? "numbered" : "bulleted")
					} else if (child.nodeType === 1) {
						// a list straight inside a list is how some pages, and a doc's own copy, nest one
						walkBlock(
							child,
							marks,
							/^[UO]L$/u.test(child.nodeName.toUpperCase()) ? depth + 1 : depth,
						)
					}
				}
				return
			case "LI": {
				flush()
				lineBlock =
					depth > 0
						? { type: listType ?? "bulleted", indent: Math.min(MAX_INDENT, depth) }
						: { type: listType ?? "bulleted" }
				const walkItem = (box: HtmlNodeLike) => {
					for (const child of children(box)) {
						const childTag = child.nodeName.toUpperCase()
						if (childTag === "UL" || childTag === "OL") {
							flush()
							walkBlock(child, marks, depth + 1)
						} else if (childTag === "P" || childTag === "DIV") {
							// an item is one block: its paragraphs are lines of it
							breakLine()
							walkItem(child)
						} else {
							walkInline(child, marks, around, false)
						}
					}
				}
				walkItem(node)
				flush()
				return
			}
			case "PRE":
				flush()
				code(codeText(node), languageIn(node) ?? spoken)
				return
			case "TABLE": {
				// a table (a spreadsheet's copy, a page's table) stays a table; one cell is just its text
				flush()
				const rows: Array<ReadonlyArray<ReadonlyArray<Inline>>> = []
				let header = false
				const cellText = (cell: HtmlNodeLike) => {
					for (const child of children(cell)) {
						const childTag = child.nodeName.toUpperCase()
						if (child.nodeType !== 1 || !BLOCK_TAGS.has(childTag)) {
							walkInline(child, marks, around, false)
						} else if (childTag === "TABLE") {
							line.push({ text: (child.textContent ?? "").replaceAll(/\s+/gu, " ") })
						} else {
							if (line.length > 0) {
								line.push({ text: "\n" })
							}
							cellText(child)
						}
					}
				}
				const readRows = (group: HtmlNodeLike, head: boolean) => {
					for (const child of children(group)) {
						const childTag = child.nodeName.toUpperCase()
						if (childTag === "THEAD" || childTag === "TBODY" || childTag === "TFOOT") {
							readRows(child, childTag === "THEAD")
						} else if (childTag === "TR") {
							const cells = children(child).filter((c) => /^T[DH]$/u.test(c.nodeName.toUpperCase()))
							if (cells.length === 0) {
								continue
							}
							if (rows.length === 0) {
								header = head || cells.every((c) => c.nodeName.toUpperCase() === "TH")
							}
							rows.push(
								cells.map((c) => {
									line = []
									cellText(c)
									const content = normalize(line)
									line = []
									const last = content.length - 1
									return normalize(
										content.map((inline, i) => {
											const start = i === 0 ? inline.text.replace(/^\s+/u, "") : inline.text
											return { ...inline, text: i === last ? start.replace(/\s+$/u, "") : start }
										}),
									)
								}),
							)
						}
					}
				}
				readRows(node, false)
				if (rows.length === 0) {
					return
				}
				const only = rows.length === 1 && rows[0]?.length === 1 ? rows[0][0] : undefined
				if (only !== undefined) {
					line = [...only]
					flush()
					return
				}
				const width = Math.max(...rows.map((r) => r.length))
				out.push({
					id: makeId(),
					type: "table",
					content: [],
					table: {
						rows: rows.map((r) => [
							...r,
							...Array.from({ length: width - r.length }, (): ReadonlyArray<Inline> => []),
						]),
						...(header ? { header } : {}),
					},
					...nest,
				})
				return
			}
			case "TR":
				flush()
				out.push({
					id: makeId(),
					type: "paragraph",
					content: [
						{
							text: children(node)
								.map((c) => (c.textContent ?? "").trim())
								.join("\t"),
						},
					],
					...nest,
				})
				return
			default: {
				flush()
				if (isEditorCopy(node)) {
					const text = codeText(node)
					// one line is most often a name or a word, to land in the line it is pasted in
					if (text.includes("\n")) {
						code(text, languageOn(node))
						return
					}
				}
				const heading = /^H([1-6])$/u.exec(tag)
				const inside = tag === "BLOCKQUOTE" ? "quote" : words
				const outer = spoken
				spoken = languageOn(node) ?? spoken
				if (heading !== null) {
					lineBlock = { type: headingOf(Number(heading[1])) }
				} else {
					lineBlock = { type: inside }
				}
				for (const child of children(node)) {
					const childTag = child.nodeName.toUpperCase()
					if (child.nodeType === 1 && BLOCK_TAGS.has(childTag)) {
						flush()
						walkBlock(child, marks, depth, listType, inside)
						lineBlock = { type: inside }
					} else {
						walkInline(child, marks, around, false)
					}
				}
				flush()
				spoken = outer
			}
		}
	}
	walkBlock(root, [], 0)
	return out
}

/**
 * Tab-separated rows, as a spreadsheet copies its cells: each line a row, a quoted cell may hold tabs,
 * line breaks and doubled quotes. Null unless every row has the same two or more cells.
 */
export const fromTsv = (text: string): ReadonlyArray<ReadonlyArray<string>> | null => {
	const rows = tsvRows(text)
	const width = rows?.[0]?.length ?? 0
	return rows !== null && rows.length >= 2 && width >= 2 && rows.every((r) => r.length === width)
		? rows
		: null
}

/** Tab-separated rows as they come (one row, or rows of different widths, too); null without a tab. */
export const tsvRows = (text: string): ReadonlyArray<ReadonlyArray<string>> | null =>
	text.includes("\t") ? readTsv(text) : null

/** Plain text into blocks: read as Markdown when it has a sign of it, and tab-separated rows as a table. */
export const fromText = (text: string, makeId: MakeId = newBlockId): ReadonlyArray<Block> => {
	const tsv = fromTsv(text)
	return tsv !== null
		? [
				{
					id: makeId(),
					type: "table",
					content: [],
					table: { rows: tsv.map((r) => r.map((c) => (c === "" ? [] : [{ text: c }]))) },
				},
			]
		: MARKDOWN_SIGNS.some((sign) => sign.test(text))
			? fromMarkdown(asOurs(text), makeId)
			: paragraphsOf(text).map((words) => paragraph(makeId(), words))
}

/** What only Markdown has: any one of these, and a pasted text is read as it. */
const MARKDOWN_SIGNS: ReadonlyArray<RegExp> = [
	// a doc's own note on one of its blocks
	NOTE,
	// a heading, a list item, a quote, a fence of code
	/^[ \t]*(?:#{1,6}[ \t]|[-*+][ \t]+\S|\d+[.)][ \t]|>|```|~~~)/mu,
	// a rule on a line of its own
	/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/mu,
	// the row under a table's head
	/^[ \t]*\|(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*$/mu,
	// bold, a link or a picture, code, words struck out, words in italics
	/\*\*|\[[^\]]*\]\(/u,
	/`[^`\n]+`/u,
	/~~[^~\s][^~\n]*~~/u,
	/(?:^|[\s(])\*[^\s*](?:[^*\n]*[^\s*])?\*(?=[\s).,:;!?]|$)/mu,
]

/** A list item's line: how far it is set in, its sign, then its words. */
const LIST_LINE = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+\S/u

/**
 * Markdown written elsewhere, as `fromMarkdown` reads a doc's own: each step of a nested list set in
 * by two spaces, however many it had, and an item's words broken over lines put back on one.
 */
const asOurs = (text: string): string => {
	const out: Array<string> = []
	// how far each list the line is in was set in, outermost first
	let depths: ReadonlyArray<number> = []
	let fence: string | null = null
	let inItem = false
	for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
		const mark = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1]
		if (fence !== null || mark !== undefined) {
			fence = fence === null ? (mark ?? null) : mark?.startsWith(fence) === true ? null : fence
			inItem = false
			out.push(line)
			continue
		}
		const item = LIST_LINE.exec(line)
		if (item !== null) {
			const setIn = (item[1] ?? "").replaceAll("\t", "    ").length
			depths = [...depths.filter((depth) => depth < setIn), setIn]
			inItem = true
			out.push(`${"  ".repeat(depths.length - 1)}${line.trimStart()}`)
			continue
		}
		if (inItem && /^(?: {2}|\t)\s*(?!!\[)[^\s>#|]/u.test(line)) {
			const before = out.pop() ?? ""
			// a line break asked for: two spaces at the end of a line, or a backslash
			const breaks = / {2,}$|(?<!\\)(?:\\\\)*\\$/u.test(before)
			const words = before.trimEnd()
			out.push(
				...(breaks
					? [words.endsWith("\\") ? words : `${words}\\`, line]
					: [`${words} ${line.trim()}`]),
			)
			continue
		}
		inItem = false
		// words at the margin end the list; a blank line may only part its items
		if (/^\S/u.test(line)) {
			depths = []
		}
		out.push(line)
	}
	return out.join("\n")
}

/**
 * The paragraphs of a text with no Markdown in it. Where blank lines part them, a line that only
 * ends is a line of its paragraph; where there are none, each line is its own.
 */
const paragraphsOf = (text: string): ReadonlyArray<string> => {
	const lines = text
		.replaceAll("\r\n", "\n")
		.split("\n")
		.map((line) => line.trimEnd())
		.join("\n")
		.replaceAll(/^\n+|\n+$/gu, "")
	return lines.split(/\n{2,}/u).length > 1 ? lines.split(/\n{2,}/u) : lines.split("\n")
}

/**
 * How an embed names the line it is drawn from: an app that draws a line holding only a link as a
 * card keeps the line's own words here, after this mark, to write them back unchanged.
 */
export const CARD = "card:"

/** The line a block is written as: a card drawn from a link's line is that line again, word for word. */
export const asWritten = (block: Block): Block => {
	const embed = block.embed
	if (
		(block.type !== "embed" && block.type !== "database") ||
		embed === undefined ||
		!embed.id.startsWith(CARD)
	) {
		return block
	}
	const { embed: _, ...rest } = block
	// only code has a language: a view drawn from a code block is that code again
	if (block.language !== undefined) {
		return { ...rest, type: "code", content: [{ text: embed.id.slice(CARD.length) }] }
	}
	return {
		...rest,
		type: "paragraph",
		content: [
			{
				text: embed.id.slice(CARD.length),
				...(embed.href === undefined ? {} : { href: embed.href }),
			},
		],
	}
}

/** An address on `origin` as its path, so it means the same wherever the app is opened; any other as it is. */
const ownPath = (href: string, origin: string) =>
	href.startsWith(`${origin}/`) ? href.slice(origin.length) : href

/** A block with each address on `origin` as its path; an address that is its own words becomes the path too. */
export const withOwnPaths = (block: Block, origin: string): Block =>
	block.content.some((inline) => inline.href?.startsWith(`${origin}/`) === true)
		? {
				...block,
				content: block.content.map((inline) =>
					inline.href === undefined
						? inline
						: {
								...inline,
								href: ownPath(inline.href, origin),
								text: inline.text === inline.href ? ownPath(inline.text, origin) : inline.text,
							},
				),
			}
		: block

/** Mentions named by what they point at: the name drawn follows the record, and is no one's typing. */
const NAMED_BY_ID: ReadonlySet<string> = new Set([
	"person",
	"agent",
	"user",
	"page",
	"issue",
	"project",
])

/**
 * A block's words, as two people would compare them: not how it is drawn (a link's card and the
 * link alike, a mention by what it names, whether it is folded), nor what markdown writes apart (a
 * trailing space). Its column, depth and colors are part of what it says: changed by someone else,
 * an undo here must not take them back.
 */
const wordsIn = (block: Block): string => {
	const line = asWritten(block)
	const content = line.content.map((inline) =>
		inline.mention === undefined || !NAMED_BY_ID.has(inline.mention.kind)
			? inline
			: {
					...inline,
					text: inline.mention.id,
					mention: { ...inline.mention, label: inline.mention.id },
				},
	)
	return `${line.type} ${toMarkdown([{ ...line, content }], { lossless: true }).trimEnd()}`
}

/**
 * Whether two documents say the same, line by line, whatever each line is drawn as. With `origin`,
 * the app's own, an address on it and its path alone are the same address.
 */
export const sameWords = (
	a: ReadonlyArray<Block>,
	b: ReadonlyArray<Block>,
	origin?: string,
): boolean => {
	const words = (block: Block) => {
		const line = asWritten(block)
		return wordsIn(origin === undefined ? line : withOwnPaths(line, origin))
	}
	return (
		a.length === b.length &&
		a.every((block, at) => {
			const other = b[at]
			return other !== undefined && words(block) === words(other)
		})
	)
}

/** A fingerprint of what a document says: two that are `sameWords` have the same one. */
export const wordsOf = (blocks: ReadonlyArray<Block>): string => fingerprint(blocks.map(wordsIn))

/** A short, stable fingerprint of the content: agents name it back so they don't edit a stale copy. */
export const revision = (blocks: ReadonlyArray<Block>) => fingerprint(blocks)

const fingerprint = (content: ReadonlyArray<Block | string>) => {
	const text = JSON.stringify(content)
	let hash = 5381
	for (let i = 0; i < text.length; i += 1) {
		hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
	}
	return (hash >>> 0).toString(36)
}

// ---------------------------------------------------------------------------
// Whole blocks: what a block's handle and block selection do. A block takes the blocks nested
// under it (the ones after it, indented deeper) wherever it goes.
// ---------------------------------------------------------------------------

/** The index just past `index`'s block and the blocks nested under it. */
export const subtreeEnd = (blocks: ReadonlyArray<Block>, index: number) => {
	const block = blocks[index]
	if (block === undefined) {
		return index
	}
	const base = indentOf(block)
	let end = index + 1
	while (end < blocks.length && indentAt(blocks, end) > base) {
		end += 1
	}
	return end
}

/** The chosen blocks with everything nested under them, as the runs they make in the document: `[start, end)`. */
const chosenRuns = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
): ReadonlyArray<{ readonly start: number; readonly end: number }> => {
	const wanted = new Set(ids)
	const runs: Array<{ readonly start: number; end: number }> = []
	blocks.forEach((b, i) => {
		const last = runs.at(-1)
		if (!wanted.has(b.id)) {
			return
		}
		const end = subtreeEnd(blocks, i)
		if (last === undefined || i > last.end) {
			runs.push({ start: i, end })
		} else {
			last.end = Math.max(last.end, end)
		}
	})
	return runs
}

/** The chosen blocks with everything nested under them, in document order: what copying them takes. One between two of them that isn't chosen is not among them. */
export const chosenBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
): ReadonlyArray<Block> =>
	chosenRuns(blocks, ids).flatMap((run) => blocks.slice(run.start, run.end))

/** The ids of the chosen blocks with everything nested under them, in document order. */
export const withChildren = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
): ReadonlyArray<string> => chosenBlocks(blocks, ids).map((b) => b.id)

/**
 * The chosen blocks lifted out of the document, to be put down together, and what is left. Chosen
 * apart from each other, each run comes down to the first one's depth: they land side by side, not
 * under each other. Null when none of them is in the document.
 */
const lifted = (blocks: ReadonlyArray<Block>, ids: ReadonlyArray<string>) => {
	const runs = chosenRuns(blocks, ids)
	const first = runs[0]
	const last = runs.at(-1)
	if (first === undefined || last === undefined) {
		return null
	}
	const base = indentAt(blocks, first.start)
	const group = runs.flatMap((run) => {
		const shift = base - indentAt(blocks, run.start)
		const own = blocks.slice(run.start, run.end)
		return shift === 0 ? own : own.map((b) => setIndent(b, indentOf(b) + shift))
	})
	const moving = new Set(group.map((b) => b.id))
	return {
		start: first.start,
		end: last.end,
		starts: new Set(runs.map((run) => run.start)),
		group,
		moving,
		rest: blocks.filter((b) => !moving.has(b.id)),
	}
}

/** Of `ids`, those not nested under another of them, in document order. */
export const topmostOf = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
): ReadonlyArray<string> => {
	const wanted = new Set(ids)
	const top: Array<string> = []
	let covered = 0
	blocks.forEach((b, i) => {
		if (!wanted.has(b.id) || i < covered) {
			return
		}
		top.push(b.id)
		covered = subtreeEnd(blocks, i)
	})
	return top
}

const setIndent = (block: Block, indent: number): Block => {
	const value = Math.max(0, Math.min(MAX_INDENT, indent))
	if (value === indentOf(block)) {
		return block
	}
	const { indent: _, ...rest } = block
	return value === 0 ? rest : { ...block, indent: value }
}

/** Puts `group` at `at` in `rest`, shifting its indents so its first block nests at most one level under the block above. */
const placeGroup = (
	rest: ReadonlyArray<Block>,
	group: ReadonlyArray<Block>,
	at: number,
): ReadonlyArray<Block> => {
	const first = group[0]
	if (first === undefined) {
		return rest
	}
	const above = rest[at - 1]
	const most = above === undefined ? 0 : indentOf(above) + 1
	const shift = Math.min(0, most - indentOf(first))
	const placed = shift === 0 ? group : group.map((b) => setIndent(b, indentOf(b) + shift))
	return [...rest.slice(0, at), ...placed, ...rest.slice(at)]
}

/**
 * Mod+Shift+Up and Down: moves the chosen blocks (with their children) past the block above or below
 * at the same level. At the top or the bottom it leaves the document as it was.
 */
export const moveBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	delta: -1 | 1,
): ReadonlyArray<Block> => {
	const lift = lifted(blocks, ids)
	if (lift === null) {
		return blocks
	}
	const { start, end, group, rest } = lift
	const level = indentAt(group, 0)
	if (delta < 0) {
		if (start === 0) {
			return blocks
		}
		// the start of the unit above: its block at this level or shallower
		let at = start - 1
		while (at > 0 && indentAt(blocks, at) > level) {
			at -= 1
		}
		return placeGroup(rest, group, at)
	}
	if (end >= blocks.length) {
		return blocks
	}
	// past the next block and everything nested under it
	const at = subtreeEnd(rest, end - group.length)
	return placeGroup(rest, group, at)
}

/**
 * The depths blocks dropped before `before` (null: the end) can take: from one level under the
 * block that follows them, so it stays nested where it was, to one level under the block above, as
 * a toggle's or a list item's child. The blocks being moved don't count as above or below.
 */
/** Whether a line only links to a page: what nests under a page lives in that page, not under the link. */
export const isPageLink = (block: Block) => {
	const parts = block.content.filter((i) => i.mention !== undefined || i.text.trim() !== "")
	return parts.length === 1 && parts[0]?.mention?.kind === "page"
}

/**
 * Whether blocks can nest under `block`: a paragraph, a list item, a to-do, a toggle, a quote, a
 * callout or a heading that folds. Other headings, code, dividers, media, databases and a line that only links a page can't.
 */
export const holdsChildren = (block: Block) =>
	((block.type === "paragraph" ||
		block.type === "bulleted" ||
		block.type === "numbered" ||
		block.type === "todo" ||
		block.type === "toggle" ||
		block.type === "quote" ||
		block.type === "callout") &&
		!isPageLink(block)) ||
	folds(block)

/** Where `before` (null: the end) is once the blocks that move are out; before one of them, where they leave. -1 when it isn't there. */
const placeLeft = (
	blocks: ReadonlyArray<Block>,
	moving: ReadonlySet<string>,
	before: string | null,
): number => {
	const target = before === null ? blocks.length : indexOf(blocks, before)
	return target < 0 ? -1 : blocks.slice(0, target).filter((b) => !moving.has(b.id)).length
}

/** The least and most a dropped block may be indented. */
interface DropDepths {
	readonly min: number
	readonly max: number
}

export const dropDepths = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	before: string | null,
): DropDepths => {
	const lift = lifted(blocks, ids)
	const rest = lift?.rest ?? blocks
	const at = placeLeft(blocks, lift?.moving ?? new Set(), before)
	if (at < 0) {
		return { min: 0, max: 0 }
	}
	const above = rest[at - 1]
	const below = rest[at]
	// one level under the block above when it can hold blocks; beside it otherwise
	const max =
		above === undefined ? 0 : Math.min(MAX_INDENT, indentOf(above) + (holdsChildren(above) ? 1 : 0))
	const min = below === undefined ? 0 : Math.min(max, Math.max(0, indentOf(below) - 1))
	return { min, max }
}

/**
 * A drop: moves the chosen blocks (with their children) before the block `before`, or to the end
 * with null. Given `depth`, the first block lands at that depth (kept within `dropDepths`) and the
 * rest keep their nesting under it: a drop into a toggle, or out of one. A drop that leaves every
 * block where it was changes nothing.
 */
export const moveBlocksTo = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	before: string | null,
	/** the column they go into; `null` takes them out of columns; left out, they keep theirs */
	column?: number | null,
	depth?: number,
): ReadonlyArray<Block> => {
	const lift = lifted(blocks, ids)
	if (lift === null) {
		return blocks
	}
	const target = before === null ? blocks.length : indexOf(blocks, before)
	// among the blocks that move: nowhere else to go
	if (target < 0 || (before !== null && lift.moving.has(before) && !lift.starts.has(target))) {
		return blocks
	}
	const recolumn = (b: Block): Block => {
		if (column === undefined || b.column === (column ?? undefined)) {
			return b
		}
		if (column !== null) {
			return { ...b, column }
		}
		const { column: _, ...rest } = b
		return rest
	}
	const { rest } = lift
	const at = placeLeft(blocks, lift.moving, before)
	let group = lift.group.map(recolumn)
	if (depth !== undefined) {
		const range = dropDepths(blocks, ids, before)
		const shift = Math.max(range.min, Math.min(range.max, depth)) - indentAt(group, 0)
		if (shift !== 0) {
			group = group.map((b) => setIndent(b, indentOf(b) + shift))
		}
	}
	const next = tidyColumns(placeGroup(unrunEmptied(blocks, rest, lift.moving), group, at))
	return next.length === blocks.length && next.every((b, i) => b === blocks[i]) ? blocks : next
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

/** A run of blocks laid out side by side: `[start, end)` in the document, and each column's indexes. */
export interface ColumnRun {
	readonly start: number
	readonly end: number
	readonly columns: ReadonlyArray<ReadonlyArray<number>>
}

/**
 * The runs of blocks laid out as columns: blocks with a column, one after another, in order of their
 * columns. A block in a lower column than the one before it starts a new run; a block without one
 * ends it. A run with a single column is still a run, so its blocks keep their place.
 */
export const columnRuns = (blocks: ReadonlyArray<Block>): ReadonlyArray<ColumnRun> => {
	const runs: Array<ColumnRun> = []
	let start = -1
	let columns: Array<Array<number>> = []
	let last = -1
	const close = (end: number) => {
		if (start >= 0) {
			runs.push({ start, end, columns })
		}
		start = -1
		columns = []
		last = -1
	}
	blocks.forEach((block, index) => {
		if (block.column === undefined) {
			return close(index)
		}
		if (start >= 0 && block.column < last) {
			close(index)
		}
		if (start < 0) {
			start = index
		}
		if (block.column !== last) {
			columns.push([])
		}
		columns.at(-1)?.push(index)
		last = block.column
	})
	close(blocks.length)
	return runs
}

/** The run a block is in, if it's in one. */
export const columnRunOf = (blocks: ReadonlyArray<Block>, id: string): ColumnRun | undefined => {
	const index = indexOf(blocks, id)
	return columnRuns(blocks).find((run) => index >= run.start && index < run.end)
}

/**
 * Puts `count` columns (2 to 4), each an empty line, at `at`: in place of an empty line, or after
 * it. A line of text follows them, so there's always somewhere below to write. The caret goes to
 * the first column.
 */
export const insertColumns = (
	blocks: ReadonlyArray<Block>,
	at: string,
	count: number,
	makeId: MakeId = newBlockId,
): Edit => {
	const n = Math.max(2, Math.min(4, Math.round(count)))
	const index = indexOf(blocks, at)
	const block = blocks[index]
	const columns = Array.from({ length: n }, (_, column): Block => ({
		...paragraph(makeId()),
		column,
	}))
	const next = blocks[index + 1]
	const below = next !== undefined && next.column === undefined ? [] : [paragraph(makeId())]
	if (block === undefined) {
		return {
			blocks: [...blocks, ...columns, paragraph(makeId())],
			caret: { block: columns[0]?.id ?? at, offset: 0 },
		}
	}
	// columns don't go inside columns: they go after the run
	const run = block.column === undefined ? undefined : columnRunOf(blocks, block.id)
	const empty =
		run === undefined &&
		isTextBlock(block) &&
		block.type !== "image" &&
		contentLength(block.content) === 0
	const after = run === undefined ? (empty ? index : index + 1) : run.end
	const rest = run === undefined ? index + 1 : run.end
	const tail =
		blocks[rest] !== undefined && blocks[rest].column === undefined
			? []
			: run === undefined
				? below
				: [paragraph(makeId())]
	return {
		blocks: [...blocks.slice(0, after), ...columns, ...tail, ...blocks.slice(rest)],
		caret: { block: columns[0]?.id ?? at, offset: 0 },
	}
}

/**
 * Columns after blocks moved: a column whose last block left is gone, the rest close up (0, 1, 2…),
 * and a run left with one column stacks again. Blocks that change nothing stay the same objects.
 */
export const tidyColumns = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> => {
	const runs = columnRuns(blocks)
	if (runs.length === 0) {
		return blocks
	}
	const next = [...blocks]
	for (const run of runs) {
		run.columns.forEach((indexes, rank) => {
			for (const index of indexes) {
				const block = next[index]
				if (block === undefined) {
					continue
				}
				if (run.columns.length === 1) {
					const { column: _, ...rest } = block
					next[index] = rest
				} else if (block.column !== rank) {
					next[index] = { ...block, column: rank }
				}
			}
		})
	}
	return next.every((b, i) => b === blocks[i]) ? blocks : next
}

/**
 * Blocks left alone in their run's only column once `moved` went out of it stack again, before the
 * run can run into the next one. `before` is the document as it was; `rest` is it without `moved`.
 */
const unrunEmptied = (
	before: ReadonlyArray<Block>,
	rest: ReadonlyArray<Block>,
	moved: ReadonlySet<string>,
	keep?: string,
): ReadonlyArray<Block> => {
	const lone = new Set<string>()
	for (const run of columnRuns(before)) {
		const left = before.slice(run.start, run.end).filter((b) => !moved.has(b.id))
		// the run a drop goes beside keeps its column: the drop makes it two again
		if (keep !== undefined && left.some((b) => b.id === keep)) {
			continue
		}
		if (left.length < run.end - run.start && new Set(left.map((b) => b.column)).size === 1) {
			for (const b of left) {
				lone.add(b.id)
			}
		}
	}
	if (lone.size === 0) {
		return rest
	}
	return rest.map((b) => {
		if (!lone.has(b.id)) {
			return b
		}
		const { column: _, ...plain } = b
		return plain
	})
}

/**
 * A drop on a block's left or right edge: the chosen blocks (with their children) become a column
 * beside it. Beside a block in columns, a new column goes in there; beside any other top-level block,
 * the two make a run of two columns. The blocks land at the top level of their column.
 */
export const dropBeside = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	target: string,
	side: "left" | "right",
): ReadonlyArray<Block> => {
	const lift = lifted(blocks, ids)
	if (lift === null || lift.moving.has(target)) {
		return blocks
	}
	const rest = unrunEmptied(blocks, lift.rest, lift.moving, target)
	const base = indentAt(lift.group, 0)
	const group = lift.group.map((b) => setIndent(b, indentOf(b) - base))
	const at = indexOf(rest, target)
	const aim = rest[at]
	if (aim === undefined || indentOf(aim) > 0) {
		return blocks
	}
	const run =
		aim.column === undefined ? undefined : columnRuns(rest).find((r) => at >= r.start && at < r.end)
	if (run === undefined || aim.column === undefined) {
		// the block and what's nested under it make one column, the dropped blocks the other
		const end = subtreeEnd(rest, at)
		const span = rest.slice(at, end).map((b) => ({ ...b, column: side === "right" ? 0 : 1 }))
		const placed = group.map((b) => ({ ...b, column: side === "right" ? 1 : 0 }))
		const row = side === "right" ? [...span, ...placed] : [...placed, ...span]
		return tidyColumns([...rest.slice(0, at), ...row, ...rest.slice(end)])
	}
	const column = aim.column
	const fresh = side === "right" ? column + 1 : column
	const shifted = rest.map((b, i) =>
		i >= run.start && i < run.end && b.column !== undefined && b.column >= fresh
			? { ...b, column: b.column + 1 }
			: b,
	)
	const own = run.columns.find((indexes) => indexes.includes(at)) ?? [at]
	const where = side === "right" ? (own.at(-1) ?? at) + 1 : (own[0] ?? at)
	return tidyColumns([
		...shifted.slice(0, where),
		...group.map((b) => ({ ...b, column: fresh })),
		...shifted.slice(where),
	])
}

/**
 * New blocks between two blocks of the same run (pasted, or put in by the app) join the column of
 * the block before them, so a run never splits around them.
 */
export const settleColumns = (
	before: ReadonlyArray<Block>,
	after: ReadonlyArray<Block>,
): ReadonlyArray<Block> => {
	const known = new Set(before.map((b) => b.id))
	if (!after.some((b) => b.column === undefined && !known.has(b.id))) {
		return after
	}
	// the first block after each place that was there before or sits in a column, found in one pass
	// from the end: 5,000 pasted blocks once looked down the rest of the page each
	const nextFixed: Array<Block | undefined> = Array.from({ length: after.length })
	let fixed: Block | undefined
	for (let i = after.length - 1; i >= 0; i--) {
		nextFixed[i] = fixed
		const b = after[i]
		if (b === undefined) {
			continue
		}
		if (known.has(b.id) || b.column !== undefined) {
			fixed = b
		}
	}
	const out: Array<Block> = []
	after.forEach((block, index) => {
		if (block.column !== undefined || known.has(block.id)) {
			return out.push(block)
		}
		const previous = out.at(-1)
		const next = nextFixed[index]
		const joins =
			previous?.column !== undefined && next?.column !== undefined && next.column >= previous.column
		out.push(joins ? { ...block, column: previous.column } : block)
	})
	return out
}

/** Copies the chosen blocks (with their children) just after them, with new ids. */
export const duplicateBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	makeId: MakeId = newBlockId,
): { readonly blocks: ReadonlyArray<Block>; readonly ids: ReadonlyArray<string> } => {
	// each run's copies go right after it, where they nest as it does
	const copied: Array<string> = []
	const out: Array<Block> = []
	let at = 0
	for (const run of chosenRuns(blocks, ids)) {
		const copies = blocks.slice(run.start, run.end).map((b) => ({ ...b, id: makeId() }))
		copied.push(...copies.map((b) => b.id))
		out.push(...blocks.slice(at, run.end), ...copies)
		at = run.end
	}
	return copied.length === 0
		? { blocks, ids: [] }
		: { blocks: [...out, ...blocks.slice(at)], ids: copied }
}

/** Deletes the chosen blocks and what's nested under them; the document keeps one line. */
export const deleteBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	makeId: MakeId = newBlockId,
): ReadonlyArray<Block> => {
	const gone = new Set(withChildren(blocks, ids))
	return ensureLine(
		blocks.filter((b) => !gone.has(b.id)),
		makeId,
	)
}

/**
 * Turns the chosen blocks into a type: text blocks only; a divider, card or database stays. `toggle`
 * says whether a heading folds; left out, one that does still does.
 */
export const setTypes = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	type: BlockType,
	toggle?: boolean,
): ReadonlyArray<Block> => {
	// one pass over the page, however many blocks are chosen
	const chosen = new Set(ids)
	let moved = false
	const out = blocks.map((b) => {
		if (!chosen.has(b.id) || !isTextBlock(b)) {
			return b
		}
		const next = retyped(b, type, toggle === undefined ? {} : { toggle })
		moved ||= next !== b
		return next
	})
	return moved ? letGo(blocks, out) : blocks
}

/** A synced block in a page: its id and where its run of blocks starts and ends (exclusive). */
export interface SyncedRun {
	readonly id: string
	readonly start: number
	readonly end: number
}

/** The synced blocks in a page, in order; a synced block split in two counts by its first run. */
export const syncedRuns = (blocks: ReadonlyArray<Block>): ReadonlyArray<SyncedRun> => {
	const runs: Array<SyncedRun> = []
	blocks.forEach((b, i) => {
		if (b.synced === undefined || blocks[i - 1]?.synced === b.synced) {
			return
		}
		if (runs.some((r) => r.id === b.synced)) {
			return
		}
		let end = i + 1
		while (blocks[end]?.synced === b.synced) {
			end++
		}
		runs.push({ id: b.synced, start: i, end })
	})
	return runs
}

/** A page with each synced block it holds as `contents` has it now; one `contents` lacks stays as it is. */
export const withSynced = (
	blocks: ReadonlyArray<Block>,
	contents: Readonly<Record<string, ReadonlyArray<Block>>>,
): ReadonlyArray<Block> => {
	const runs = syncedRuns(blocks).filter((r) => (contents[r.id]?.length ?? 0) > 0)
	if (runs.length === 0) {
		return blocks
	}
	const out: Array<Block> = []
	let at = 0
	for (const run of runs) {
		out.push(
			...blocks.slice(at, run.start),
			...(contents[run.id] ?? []).map((b) => ({ ...b, synced: run.id })),
		)
		at = run.end
	}
	return [...out, ...blocks.slice(at)]
}

/**
 * Makes the chosen blocks (with their children) one synced block with the id `synced`, or with
 * undefined, plain blocks again: the whole synced block of each one chosen.
 */
export const syncBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	synced: string | undefined,
): ReadonlyArray<Block> => {
	if (synced === undefined) {
		const gone = new Set(
			blocks.flatMap((b) => (ids.includes(b.id) && b.synced !== undefined ? [b.synced] : [])),
		)
		return blocks.map((b) =>
			b.synced !== undefined && gone.has(b.synced) ? (({ synced: _, ...rest }) => rest)(b) : b,
		)
	}
	const chosen = new Set(withChildren(blocks, ids))
	return blocks.map((b) => (chosen.has(b.id) ? { ...b, synced } : b))
}

/** Colors the chosen blocks, or takes their color off with undefined. */
export const colorBlocks = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	color: BlockColor | undefined,
): ReadonlyArray<Block> => {
	const chosen = new Set(ids)
	return blocks.map((b) => (chosen.has(b.id) ? changed(b, { color }) : b))
}

/**
 * Puts an embed block (a file, a web bookmark, a linked object) at `at`: in place of an empty line,
 * or just after it. The caret goes to the line after it.
 */
export const insertEmbed = (
	blocks: ReadonlyArray<Block>,
	at: string,
	embed: Embed,
	makeId: MakeId = newBlockId,
): Edit => insertCard(blocks, at, "embed", embed, makeId)

const insertCard = (
	blocks: ReadonlyArray<Block>,
	at: string,
	type: "database" | "embed",
	embed: Embed,
	makeId: MakeId,
): Edit => {
	const index = indexOf(blocks, at)
	const block = blocks[index]
	const database = makeBlock(makeId(), type, [], {
		embed,
		indent: block?.indent,
		column: block?.column,
	})
	const after = inColumnOf(block, paragraph(makeId()))
	if (block === undefined) {
		return { blocks: [...blocks, database, after], caret: { block: after.id, offset: 0 } }
	}
	const empty = isTextBlock(block) && contentLength(block.content) === 0
	const next = blocks[index + 1]
	const tail =
		next !== undefined && isTextBlock(next) && contentLength(next.content) === 0 ? [] : [after]
	const caret = tail.length === 0 && next !== undefined ? next.id : after.id
	return {
		blocks: [
			...blocks.slice(0, empty ? index : index + 1),
			database,
			...tail,
			...blocks.slice(index + 1),
		],
		caret: { block: caret, offset: 0 },
	}
}

// ---------------------------------------------------------------------------
// Co-editing: two people's edits to one document, merged block by block
// ---------------------------------------------------------------------------

// blocks are never changed in place, so a block's JSON holds for as long as the block does
const printed = new WeakMap<Block, string>()
const print = (block: Block) => {
	let text = printed.get(block)
	if (text === undefined) {
		text = JSON.stringify(block)
		printed.set(block, text)
	}
	return text
}
const sameList = (a: ReadonlyArray<Block>, b: ReadonlyArray<Block>) =>
	a === b ||
	(a.length === b.length &&
		a.every((x, i) => {
			const y = b[i]
			return x === y || (y !== undefined && print(x) === print(y))
		}))

/** One value two people may have changed: mine when I changed it, otherwise theirs. */
export const mergeValue = <A>(base: A, mine: A, theirs: A): A =>
	JSON.stringify(mine) === JSON.stringify(base) ? theirs : mine

interface TextChange {
	readonly from: number
	readonly to: number
	readonly inserted: ReadonlyArray<Inline>
}

/** What one side did to a block's text, as one replaced stretch, or null when it changed marks too. */
const textChange = (
	base: ReadonlyArray<Inline>,
	next: ReadonlyArray<Inline>,
): TextChange | null => {
	const a = offsetText(base)
	const b = offsetText(next)
	let start = 0
	while (start < a.length && start < b.length && a[start] === b[start]) {
		start++
	}
	let end = 0
	while (
		end < a.length - start &&
		end < b.length - start &&
		a[a.length - 1 - end] === b[b.length - 1 - end]
	) {
		end++
	}
	const change = { from: start, to: a.length - end, inserted: slice(next, start, b.length - end) }
	// the stretch must rebuild the side's content exactly, or the side restyled text it kept
	const rebuilt = normalize([
		...slice(base, 0, change.from),
		...change.inserted,
		...slice(base, change.to),
	])
	return JSON.stringify(rebuilt) === JSON.stringify(normalize(next)) ? change : null
}

/** A key of a block, as its schema names them. */
const isBlockPart = (key: string): key is keyof Block => key in Block.fields

/**
 * Both sides changed one block's text: keep both when they touched different stretches ("fix the
 * typo" here, "add a sentence" there), else mine. Its other parts (checked, color, indent) merge one
 * by one.
 */
const mergeBlock = (base: Block, mine: Block, theirs: Block): Block => {
	const parts = new Set(
		[...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)].filter(isBlockPart),
	)
	const out: Partial<Draft<Block>> = {}
	const merge = <K extends keyof Block>(part: K) => {
		const value = mergeValue(base[part], mine[part], theirs[part])
		if (value !== undefined) {
			out[part] = value
		}
	}
	for (const part of parts) {
		if (part !== "content") {
			merge(part)
		}
	}
	const content = (() => {
		const m = JSON.stringify(mine.content)
		const t = JSON.stringify(theirs.content)
		const b = JSON.stringify(base.content)
		if (m === b || m === t) {
			return theirs.content
		}
		if (t === b) {
			return mine.content
		}
		const ours = textChange(base.content, mine.content)
		const others = textChange(base.content, theirs.content)
		if (ours === null || others === null) {
			return mine.content
		}
		// two inserts at one place, or stretches that overlap, are one edit both made: mine stands
		const [first, second] = ours.from <= others.from ? [ours, others] : [others, ours]
		if (
			first.to > second.from ||
			(first.from === second.from && first.to === first.from && second.to === second.from)
		) {
			return mine.content
		}
		const kept = (from: number, to: number) => slice(base.content, from, to)
		return normalize([
			...kept(0, first.from),
			...first.inserted,
			...kept(first.to, second.from),
			...second.inserted,
			...kept(second.to, Number.POSITIVE_INFINITY),
		])
	})()
	return {
		id: mergeValue(base.id, mine.id, theirs.id),
		type: mergeValue(base.type, mine.type, theirs.type),
		...out,
		content,
	}
}

/**
 * Two people's edits to one document, merged block by block. `base` is the document both started
 * from; `mine` and `theirs` are what each made of it. A block one side changed takes that change; a
 * block both changed keeps both where they touched different text, and mine where they didn't. A
 * block one side deleted goes, unless the other side changed it, which keeps it. A new block lands
 * after the block it followed. When only one side moved blocks, its order leads; when both did,
 * mine does. `mergeBlocks(base, mine, base)` is `mine`.
 */
export const mergeBlocks = (
	base: ReadonlyArray<Block>,
	mine: ReadonlyArray<Block>,
	theirs: ReadonlyArray<Block>,
): ReadonlyArray<Block> => {
	if (sameList(mine, base)) {
		return theirs
	}
	// the person's own list when nothing else changed, so a view keeps the same blocks
	if (sameList(theirs, base) || sameList(mine, theirs)) {
		return mine
	}
	const byId = (list: ReadonlyArray<Block>) => new Map(list.map((b) => [b.id, b] as const))
	const was = byId(base)
	const ours = byId(mine)
	const others = byId(theirs)
	const pick = (id: string): Block | null => {
		const b = was.get(id)
		const m = ours.get(id)
		const t = others.get(id)
		if (b === undefined) {
			return m ?? t ?? null
		}
		if (m === undefined) {
			return t !== undefined && print(t) !== print(b) ? t : null
		}
		if (t === undefined) {
			return print(m) !== print(b) ? m : null
		}
		if (print(m) === print(b)) {
			return t
		}
		if (print(t) === print(b) || print(t) === print(m)) {
			return m
		}
		return mergeBlock(b, m, t)
	}
	// a side moved blocks when the blocks it shares with the base sit in another order
	const baseOrder = (list: ReadonlyArray<Block>) => {
		const kept = new Set(list.map((b) => b.id))
		return base.flatMap((b) => (kept.has(b.id) ? [b.id] : [])).join("\n")
	}
	const ownOrder = (list: ReadonlyArray<Block>) =>
		list.flatMap((b) => (was.has(b.id) ? [b.id] : [])).join("\n")
	const [lead, follow] =
		ownOrder(mine) !== baseOrder(mine) || ownOrder(theirs) === baseOrder(theirs)
			? [mine, theirs]
			: [theirs, mine]
	const out: Array<Block> = []
	const placed = new Set<string>()
	for (const b of lead) {
		const kept = pick(b.id)
		if (kept !== null && !placed.has(b.id)) {
			out.push(kept)
			placed.add(b.id)
		}
	}
	// the other side's new blocks, each after the block it follows there
	let after = -1
	for (const b of follow) {
		if (placed.has(b.id)) {
			after = out.findIndex((x) => x.id === b.id)
			continue
		}
		const kept = pick(b.id)
		if (kept === null) {
			continue
		}
		out.splice(after + 1, 0, kept)
		placed.add(b.id)
		after += 1
	}
	return out
}

/** A short print of one block's version, to know a version this client saved when it comes back. */
export const blockPrint = (block: Block): string => {
	const known = prints.get(block)
	if (known !== undefined) {
		return known
	}
	const text = print(block)
	let hash = 0
	for (let i = 0; i < text.length; i++) {
		hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0
	}
	const made = `${block.id}:${text.length}-${(hash >>> 0).toString(36)}`
	prints.set(block, made)
	return made
}
const prints = new WeakMap<Block, string>()
