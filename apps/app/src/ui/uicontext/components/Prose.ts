import { isStoredFile } from "@kira/board/StoredFile"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Markdown, MarkdownParser } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import { FencedText } from "./CodeText.ts"
import { Elsewhere, siteOf } from "./Elsewhere.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, font, motion, space, corner } from "./tokens.stylex.ts"

// Prose: Markdown from people and agents, rendered as elements (never as HTML). Text the parser
// doesn't accept (raw HTML, unknown syntax) stays in its place as the words it is, so nothing an
// agent writes can inject markup, and none of it goes missing. A picture loads by itself only when
// it is a file kept here: one anywhere else would tell that site it was read, with whatever its address
// was made to carry. It is a link to the picture, in its words, and a button that shows it (Elsewhere.ts).

const styles = stylex.create({
	// isolated: what a link in it lifts over its neighbours for a finger stays inside the text
	prose: {
		isolation: "isolate",
		color: color.fg,
		fontSize: font.base,
		lineHeight: 1.6,
		overflowWrap: "anywhere",
	},
	// the rhythm between blocks is a gap, not margins, so a page's own margin reset can't erase it
	flow: { display: "flex", flexDirection: "column", gap: "0.7em" },
	// a comfortable line: about 65 characters, however wide the column
	p: { margin: 0, maxInlineSize: "65ch" },
	heading: {
		margin: 0,
		paddingTop: { default: "0.5em", ":first-child": 0 },
		fontSize: font.lg,
		fontWeight: 600,
		letterSpacing: "-0.01em",
		lineHeight: 1.35,
	},
	// inline code: a quiet gray chip, no border
	code: {
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: "0.875em",
		paddingBlock: 1,
		paddingInline: space.xs,
		borderRadius: corner.tag,
		backgroundColor: color.selected,
	},
	// code blocks: a well
	pre: {
		margin: 0,
		paddingBlock: space.lg,
		paddingInline: space.xl,
		overflowX: "auto",
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.sm,
		lineHeight: 1.6,
		tabSize: 2,
	},
	link: {
		color: color.fg,
		fontWeight: 500,
		textDecoration: "underline",
		textDecorationColor: { default: color.lineStrong, ":hover": color.fg },
		textDecorationThickness: 1,
		textUnderlineOffset: 3,
		transitionProperty: "text-decoration-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	// a top-level heading reads a step larger; deeper ones stay at the reading size
	heading1: { fontSize: "1.3em" },
	heading2: { fontSize: "1.15em" },
	heading4: { fontSize: "1em" },
	list: {
		margin: 0,
		paddingInlineStart: space.xxl,
		display: "flex",
		flexDirection: "column",
		gap: "0.25em",
	},
	listItem: { paddingInlineStart: space.xxs, "::marker": { color: color.faint } },
	rule: {
		width: "100%",
		margin: 0,
		borderWidth: 0,
		borderTopWidth: 1,
		borderTopStyle: "solid",
		borderTopColor: color.line,
	},
	image: {
		display: "block",
		maxWidth: "100%",
		height: "auto",
		borderRadius: corner.control,
		boxShadow: `0 0 0 1px ${color.line}`,
	},
	// a wide table scrolls inside its own frame instead of widening the page
	tableFrame: {
		maxWidth: "100%",
		overflowX: "auto",
		borderRadius: corner.control,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
	},
	table: {
		width: "100%",
		borderCollapse: "collapse",
		fontSize: "0.93em",
		fontVariantNumeric: "tabular-nums",
		overflowWrap: "normal",
	},
	cell: {
		paddingBlock: space.sm,
		paddingInline: space.lg,
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		textAlign: "start",
		verticalAlign: "top",
		minWidth: 80,
	},
	headCell: {
		backgroundColor: color.raised,
		color: color.muted,
		fontWeight: 600,
		whiteSpace: "nowrap",
	},
	alignLeft: { textAlign: "start" },
	alignCenter: { textAlign: "center" },
	alignRight: { textAlign: "end" },
	quote: {
		margin: 0,
		display: "flex",
		flexDirection: "column",
		gap: "0.5em",
		paddingInlineStart: space.lg,
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.lineStrong,
		color: color.muted,
	},
})

export interface ProseOptions<M, R = never> {
	/**
	 * Views for more Markdown nodes, or in place of Prose's own, merged over them: CitedProse turns
	 * `[n]` markers in `Text` into chips this way. Everything not replaced keeps Prose's elements and
	 * styles.
	 */
	readonly views?: Partial<Markdown.Views<M, R>>
	/** styles laid over Prose's own, such as a larger reading size in a conversation */
	readonly style?: Style
}

/** Code as it was written: what a view of code blocks falls back on for one it doesn't draw. */
export const codeBlockView = <M>(h: Html.H<M>, block: Markdown.CodeBlock) =>
	h.pre
		// it scrolls sideways, so it takes focus for the arrow keys, named for what it holds
		.attrs({
			dir: "ltr",
			tabindex: "0",
			role: "region",
			"aria-label": Option.match(block.language, {
				onNone: () => "Code",
				onSome: (language) => `${language} code`,
			}),
			...sx(styles.pre),
		})
		.children(
			h.code
				.attrs({ "data-language": Option.getOrUndefined(block.language) })
				.children(...FencedText(h, block.value, Option.getOrUndefined(block.language))),
		)

const pictureWords = (image: Markdown.Image) => image.alt || image.url

/** A link to a picture another site holds, and after it the button that shows the picture here. */
export const withPicture = <M, R>(
	h: Html.H<M>,
	link: View.Content<M, R>,
	image: Pick<Markdown.Image, "alt" | "url">,
): View.Content<M, R> => {
	const site = siteOf(image.url)
	return site === undefined
		? link
		: h.span.children(
				link,
				" ",
				Elsewhere(h, { kind: "picture", address: image.url, title: image.alt }, site),
			)
}

/** Prose's own views, which `options.views` are merged over. */
// Text from people and agents can be in any language: each block takes the direction of its own first
// letters (`dir="auto"`), so a Hebrew reply reads right to left inside an English page and back.
export const proseViews = <M, R = never>(): Partial<Markdown.Views<M, R>> => ({
	Paragraph: (h, _p, content) => h.p.attrs({ dir: "auto", ...sx(styles.p) }).children(...content),
	// every level is an h3, so text from people and agents never outranks the page's own headings
	Heading: (h, heading, content) =>
		h.h3
			.attrs({
				dir: "auto",
				...sx(
					styles.heading,
					heading.level === 1 && styles.heading1,
					heading.level === 2 && styles.heading2,
					heading.level >= 4 && styles.heading4,
				),
			})
			.children(...content),
	InlineCode: (h, code) => h.code.attrs(sx(styles.code)).children(code.value),
	CodeBlock: codeBlockView,
	Link: (h, link, content) =>
		h.a
			.attrs({ href: link.url, target: "_blank", rel: "noopener noreferrer", ...sx(styles.link) })
			// a picture from elsewhere is a link by itself: in another's it is its words, not a link in a link
			.children(
				...link.content.map((each, at) =>
					each._tag === "Image" && !isStoredFile(each.url)
						? pictureWords(each)
						: (content[at] ?? ""),
				),
			),
	// an ordered list keeps the number it starts from: "3. Deploy" stays 3
	List: (h, list, items) =>
		list.isOrdered
			? h.ol
					.attrs({
						start: Option.getOrUndefined(Option.map(list.startNumber, String)),
						...sx(styles.list),
					})
					.children(...items)
			: h.ul.attrs(sx(styles.list)).children(...items),
	ListItem: (h, _item, blocks) =>
		h.li.attrs({ dir: "auto", ...sx(styles.listItem) }).children(...blocks),
	Blockquote: (h, _q, content) =>
		h.blockquote.attrs({ dir: "auto", ...sx(styles.quote) }).children(...content),
	ThematicBreak: (h) => h.hr.attrs(sx(styles.rule)),
	Image: (h, image) => {
		if (isStoredFile(image.url)) {
			return h.img.attrs({
				src: image.url,
				alt: image.alt,
				title: Option.getOrUndefined(image.title),
				loading: "lazy",
				decoding: "async",
				...sx(styles.image),
			})
		}
		const link = h.a
			.attrs({
				href: image.url,
				target: "_blank",
				rel: "noopener noreferrer",
				title: Option.getOrUndefined(image.title),
				...sx(styles.link),
			})
			.children(pictureWords(image))
		return withPicture(h, link, image)
	},
	Table: (h, _table, head, rows) =>
		h.div
			.attrs({ role: "region", "aria-label": "Table", tabindex: "0", ...sx(styles.tableFrame) })
			.children(
				h.table.attrs(sx(styles.table)).children(h.thead.children(head), h.tbody.children(...rows)),
			),
	TableCell: (h, _cell, content, alignment, isHeader) =>
		(isHeader ? h.th.attrs({ scope: "col" }) : h.td)
			.attrs(
				sx(
					styles.cell,
					isHeader && styles.headCell,
					alignment === "Left" && styles.alignLeft,
					alignment === "Center" && styles.alignCenter,
					alignment === "Right" && styles.alignRight,
				),
			)
			.children(...content),
})

// A long conversation renders every message on each streamed token, so parsed documents are kept by
// their text: an unchanged message costs a lookup, not a parse. The oldest go first past the limit.
const parsed = new Map<string, Markdown.Document>()
const PARSED_LIMIT = 400

/**
 * Code as it was typed, a fence not closed yet too, or a link or image to a scheme Markdown refuses
 * (`javascript:`, `data:`), with its words. Code comes first, so such a link in it is left alone.
 */
const CODE_OR_REFUSED_LINK =
	/(^ {0,3}(```+|~~~+)[\s\S]*?(?:^ {0,3}\2|$(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\3(?!`))|!?\[([^\]]*)\]\(\s*<?(?!(?:https?|mailto|tel):)[a-z][a-z0-9+.-]*:(?:[^()\s>]|\([^()\s]*\))*>?(?:\s+"[^"]*")?\s*\)/gimu

/**
 * The text as a document, with every word kept. What the parser can't read (raw HTML, a reference
 * link, words shaped like its own `:Name[...]` and `:::name` directives, of which Prose has none)
 * stays as the words it is, and the rest still reads as Markdown. A link to a refused scheme is
 * its words alone.
 */
export const proseDocument = (text: string): Markdown.Document => {
	const known = parsed.get(text)
	if (known !== undefined) {
		return known
	}
	const safe = text.replaceAll(
		CODE_OR_REFUSED_LINK,
		(_, code?: string, _fence?: string, _tick?: string, words?: string) => code ?? words ?? "",
	)
	const { document } = MarkdownParser.parseMarkdownLenient(safe, { islands: {}, inlineIslands: {} })
	if (parsed.size >= PARSED_LIMIT) {
		const oldest = parsed.keys().next()
		if (oldest.done !== true) {
			parsed.delete(oldest.value)
		}
	}
	parsed.set(text, document)
	return document
}

/**
 * Views that need services, such as a live chip in a word, pass them through: `R` is what they
 * need.
 */
export const Prose = <M, R = never>(h: Html.H<M>, text: string, options: ProseOptions<M, R> = {}) =>
	h.div.attrs(sx(styles.prose, styles.flow, options.style)).children(
		...Markdown.viewBlocks<M, R>(h, proseDocument(text), {
			views: { ...proseViews<M, R>(), ...options.views },
		}),
	)
