import { Schema } from "effect"
import { codeRuns } from "./CodeRuns.ts"
import { ADDRESS, bareAddress, CAPTION } from "./LinkAddress.ts"

// The blocks a doc's markdown says, and the one reader of it (`fromMarkdown`): the editor reads a doc
// with it, and so does the page a guest is given (DocGuest.ts). It never fails, and passes no markup
// through: what it doesn't know stays text.

/** A choice's color, as a database shows its pills. Semantic, so every theme and scheme has one. */
export const OptionTone = /* @__PURE__ */ Schema.Literals([
	"gray",
	"red",
	"orange",
	"yellow",
	"green",
	"blue",
	"indigo",
	"purple",
])
export type OptionTone = typeof OptionTone.Type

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
	/** a table block's cells */
	table: Schema.optional(BlockTable),
	/** what its note in Markdown says that this editor doesn't know: written back as it was read */
	note: Schema.optional(Schema.String),
})

export type Block = typeof Block.Type

/** The colors a block can take: the choice palette records use. */
export const BlockColor = OptionTone

export type BlockColor = OptionTone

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

export const MAX_INDENT = 6

export const inlineLength = (inline: Inline) =>
	inline.mention === undefined ? inline.text.length : 1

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

export const isHeadingType = (type: BlockType) =>
	type === "heading1" || type === "heading2" || type === "heading3"

/** In Markdown, the first cell of a header row that has no words yet; see where a table is written. */
export const EMPTY_HEAD = "<!---->"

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

const isBlank = (char: string | undefined) => char === undefined || /\s/u.test(char)

const isPunctuation = (char: string | undefined) => char !== undefined && /[\p{P}\p{S}]/u.test(char)

// Underline and the two colors have no delimiters in Markdown. Where they are kept they are written
// as the HTML a Markdown text may hold: `<u>`, and `<span>` and `<mark>` with the color's name.
const isColor = Schema.is(OptionTone)

const TAG = /^<(u|span|mark)(?: data-color="([a-z]+)")?>/u

/**
 * Where a tag opened before a place closes: past escapes and code, in which the same letters are text.
 * A place already looked from without finding the end is not looked from again.
 */
const closings = (source: string, codeEnd: ReturnType<typeof codeRuns>) => {
	const endless = new Map<string, Uint8Array>()
	return (from: number, close: string): number => {
		const passed = endless.get(close) ?? new Uint8Array(source.length + 2)
		endless.set(close, passed)
		let i = from
		while (i < source.length && passed[i] === 0) {
			if (source.startsWith(close, i)) {
				passed.fill(0, from, i)
				return i
			}
			passed[i] = 1
			if (source[i] === "`") {
				const length = ticksAt(source, i)
				i = (codeEnd(length, i + length) ?? i) + length
			} else {
				i += source[i] === "\\" ? 2 : 1
			}
		}
		return -1
	}
}

/** How many backticks there are together from here. */
const ticksAt = (source: string, from: number): number => {
	let end = from
	while (source[end] === "`") {
		end += 1
	}
	return end - from
}

/** What a tag at a place says of the runs inside it, and where what follows it begins. */
const readTag = (
	source: string,
	at: number,
	closingAt: ReturnType<typeof closings>,
): { readonly content: ReadonlyArray<Inline>; readonly end: number } | null => {
	const [opening, name, tone] = TAG.exec(source.slice(at)) ?? []
	if (opening === undefined || name === undefined || (name === "u") !== (tone === undefined)) {
		return null
	}
	const close = `</${name}>`
	const end = closingAt(at + opening.length, close)
	if (end < 0) {
		return null
	}
	const inside = parseInline(source.slice(at + opening.length, end))
	const content = inside.map((inline): Inline =>
		name === "u"
			? { ...inline, marks: [...(inline.marks ?? []), "underline"] }
			: !isColor(tone)
				? inline
				: name === "span"
					? { ...inline, color: tone }
					: { ...inline, highlight: tone },
	)
	return { content, end: end + close.length }
}

// What a block is that Markdown has no way to say (that it folds, how deep it sits, its column, its
// color) is written after its words as a comment, `<!-- block: toggle column=1 -->`, which a Markdown
// reader shows as nothing. Words never read as one: a `<` typed in them is written escaped.
export const NOTE = /(?<![ \t])[ \t]*(?<!\\)<!-- block: ([^<>|\n]+) -->/u

const NOTE_IN_TABLE = new RegExp(`^\\|${NOTE.source}`, "u")

const NOTE_AT_END = new RegExp(`${NOTE.source}\\s*$`, "u")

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

/** A part of a line being read: words already read, or a run of `*`, `_` or `~` that may mark them. */
type Reading =
	| { readonly _tag: "Read"; readonly content: ReadonlyArray<Inline> }
	| {
			readonly _tag: "Delimiters"
			readonly char: string
			readonly length: number
			left: number
			readonly canOpen: boolean
			readonly canClose: boolean
	  }

/** A run of delimiters, and whether it can open or close a mark by the characters on either side. */
export const delimiters = (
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
	}
}

type Run = Extract<Reading, { readonly _tag: "Delimiters" }>

/** Whether an opener and a closer may pair: their char, and the rule of three for runs that can do both. */
const pairs = (opener: Run, closer: Run) => {
	if (opener.char !== closer.char) {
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

/** A link's address, from the "]" that ends its words. */
const LINK_TARGET = new RegExp(String.raw`\]\((${ADDRESS})\)`, "uy")

/** Pair brackets once, skipping code and escapes. A link cannot contain another link. */
const linksIn = (source: string, codeEnd: ReturnType<typeof codeRuns>) => {
	const links = new Map<number, { at: number; address: string }>()
	if (!source.includes("](")) {
		return links
	}
	const open: Array<number> = []
	for (let i = 0; i < source.length; i += 1) {
		const ch = source[i]
		if (ch === "\\") {
			i += 1
		} else if (ch === "`") {
			const length = ticksAt(source, i)
			i = (codeEnd(length, i + length) ?? i) + length - 1
		} else if (ch === "[") {
			open.push(i)
		} else if (ch === "]") {
			const start = open.pop()
			if (start === undefined || source[i + 1] !== "(") {
				continue
			}
			LINK_TARGET.lastIndex = i
			const address = LINK_TARGET.exec(source)?.[1]
			if (address !== undefined) {
				links.set(start, { at: i, address })
				open.length = 0
				i = LINK_TARGET.lastIndex - 1
			}
		}
	}
	return links
}

/**
 * The marks between pairs of delimiters, for each part of a line: each closer pairs with the nearest
 * opener that may, and nothing between the two pairs across them after. An opener is looked at once
 * by each kind of closer, so a line of thousands that never pair is read as fast as any other.
 */
const paired = (parts: ReadonlyArray<Reading>): ReadonlyArray<ReadonlyArray<Mark>> => {
	/** the marks that begin at each part, and those that end before it */
	const begins = parts.map((): Array<Mark> => [])
	const ends = parts.map((): Array<Mark> => [])
	const openers: Array<{ readonly run: Run; readonly at: number }> = []
	/** by kind of closer, the part before which it has no opener */
	const none = new Map<string, number>()
	parts.forEach((closer, at) => {
		if (closer._tag !== "Delimiters") {
			return
		}
		const kind = `${closer.char}${closer.canOpen}${closer.length % 3}`
		while (closer.canClose && closer.left > 0) {
			const from = openers.findLastIndex(
				(each) => each.at < (none.get(kind) ?? 0) || pairs(each.run, closer),
			)
			const opener = openers[from]
			if (opener === undefined || opener.at < (none.get(kind) ?? 0)) {
				none.set(kind, at)
				break
			}
			const used = opener.run.char === "~" ? 2 : opener.run.left >= 2 && closer.left >= 2 ? 2 : 1
			const mark: Mark = opener.run.char === "~" ? "strike" : used === 2 ? "bold" : "italic"
			begins[opener.at + 1]?.push(mark)
			ends[at]?.push(mark)
			opener.run.left -= used
			closer.left -= used
			openers.length = opener.run.left === 0 ? from : from + 1
		}
		if (closer.canOpen && closer.left > 0) {
			openers.push({ run: closer, at })
		}
	})
	const open = { bold: 0, italic: 0, underline: 0, strike: 0, code: 0 } satisfies Record<
		Mark,
		number
	>
	return parts.map((_, at) => {
		for (const mark of ends[at] ?? []) {
			open[mark] -= 1
		}
		for (const mark of begins[at] ?? []) {
			open[mark] += 1
		}
		return Mark.literals.filter((mark) => open[mark] > 0)
	})
}

/** A line that is a picture alone: `![words](address)`. */
const PICTURE = new RegExp(String.raw`^!\[(${CAPTION})\]\((${ADDRESS})\)$`, "u")

/** A web address on its own in markdown, `<…>` around it or not: the start of what is left to read. */
const AUTOLINK = /^<(https?:\/\/[^\s<>]+)>/iu

const BARE_ADDRESS = /^(?:https?:\/\/|www\.)[^\s<>*~`]+/iu

/** The address written, as a page may follow it: a "www." one is on the web as http. */
export const webAddress = (address: string) =>
	/^www\./iu.test(address) ? `http://${address}` : address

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
			parts.push({ _tag: "Read", content: [{ text }] })
		}
		text = ""
	}
	const codeEnd = codeRuns(source)
	const closingAt = closings(source, codeEnd)
	const links = linksIn(source, codeEnd)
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
			const ticks = ticksAt(source, i)
			const closing = codeEnd(ticks, i + ticks)
			if (closing === undefined) {
				text += "`".repeat(ticks)
				i += ticks
				continue
			}
			flush()
			const value = source.slice(i + ticks, closing).replaceAll(/\r\n|[\r\n]/gu, " ")
			const trim = value.startsWith(" ") && value.endsWith(" ") && /[^ ]/u.test(value)
			parts.push({
				_tag: "Read",
				content: [{ text: trim ? value.slice(1, -1) : value, marks: ["code"] }],
			})
			i = closing + ticks
			continue
		}
		const autolink = ch === "<" ? AUTOLINK.exec(rest) : null
		const autohref = autolink === null ? undefined : safeHref(autolink[1] ?? "")
		if (autolink !== null && autohref !== undefined) {
			flush()
			parts.push({
				_tag: "Read",
				content: [{ text: autolink[1] ?? "", href: autohref }],
			})
			i += autolink[0].length
			continue
		}
		const tag = ch === "<" ? readTag(source, i, closingAt) : null
		if (tag !== null) {
			flush()
			parts.push({ _tag: "Read", content: tag.content })
			i = tag.end
			continue
		}
		const link = ch === "[" ? links.get(i) : undefined
		if (link !== undefined) {
			const { at: linkWords, address: linked } = link
			flush()
			const href = safeHref(linked)
			const inner = parseInline(source.slice(i + 1, linkWords))
			parts.push({
				_tag: "Read",
				content: href === undefined ? inner : inner.map((x) => ({ ...x, href })),
			})
			i = linkWords + linked.length + 3
			continue
		}
		// an address standing alone in the words is a link, as it is in a message; not one inside a word
		const bare = /[\p{L}\p{N}]/u.test(source.charAt(i - 1)) ? null : BARE_ADDRESS.exec(rest)
		if (bare !== null) {
			const address = bareAddress(bare[0])
			const href = safeHref(webAddress(address))
			if (href !== undefined && address.length > 4) {
				flush()
				parts.push({ _tag: "Read", content: [{ text: address, href }] })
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
	const added = paired(parts)
	return normalize(
		parts.flatMap((part, at) => {
			const between = [...marks, ...(added[at] ?? [])]
			if (part._tag === "Read") {
				return part.content.map((x) => ({ ...x, marks: [...between, ...(x.marks ?? [])] }))
			}
			return part.left === 0 ? [] : [{ text: part.char.repeat(part.left), marks: between }]
		}),
	)
}

const HEADINGS = ["heading1", "heading2", "heading3"] as const

/** The heading block for a level, the third for any deeper. */
export const headingOf = (level: number): BlockType =>
	HEADINGS[Math.min(3, level) - 1] ?? "heading3"

/** The most empty cells a table's short rows are filled up with. */
const FILLED_MOST = 100_000

/** Reads Markdown into blocks, line by line. It never fails: what it doesn't know stays text. */
export const fromMarkdown = (source: string, makeId: MakeId): ReadonlyArray<Block> => {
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
		const said = [first]
		while (/(?<!\\)(?:\\\\)*\\$/u.test(said.at(-1) ?? "") && (lines[i + 1] ?? "").trim() !== "") {
			i += 1
			said.push((lines[i] ?? "").trim())
		}
		const words = said.join("\n")
		return { words: words.replace(NOTE_AT_END, ""), note: NOTE_AT_END.exec(words)?.[1] }
	}
	while (i < lines.length) {
		const whole = lines[i] ?? ""
		const note = NOTE_AT_END.exec(whole)?.[1]
		const line = note === undefined ? whole : whole.replace(NOTE_AT_END, "")
		const fence = /^\s*(`{3,}|~{3,})\s*(?:([\w+-]+)\s*)?$/u.exec(line)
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
			const language = fence[2] === undefined ? {} : { language: fence[2] }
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
		const heading = /^(#{1,6})(?:\s+(?!\s)(.*))?$/u.exec(trimmed)
		const picture = PICTURE.exec(trimmed)
		const task = /^[-*+]\s+\[([ xX])\](?:\s+(?!\s)(.*))?$/u.exec(trimmed)
		const bullet = /^(?:[-*+]\s+(?!\s)(.*)|-)$/u.exec(trimmed)
		const numbered = /^(\d+)(?:[.)]\s+(?!\s)(.*)|\.)$/u.exec(trimmed)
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
			// a short row is filled up, but for one of a table so wide and long that its empty cells
			// alone would be more than a page can hold
			let filled = 0
			const fit = (r: ReadonlyArray<ReadonlyArray<Inline>>) => {
				const lacks = Math.max(0, width - r.length)
				filled += lacks
				return filled > FILLED_MOST
					? r.slice(0, width)
					: [...r.slice(0, width), ...Array.from({ length: lacks }, () => [])]
			}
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
