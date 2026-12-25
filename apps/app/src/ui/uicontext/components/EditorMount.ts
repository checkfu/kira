import { isStoredFile } from "@kira/board/StoredFile"
import { Mount } from "effect/ui"
import { Positioning } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { menuFit } from "./editor.stylex.ts"
import { varName } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, weight, font } from "./tokens.stylex.ts"
import {
	Mark,
	afterMentionSpace,
	asWritten,
	backspaceAtStart,
	cardBefore,
	Block,
	BlockColor,
	blockShortcut,
	blocksIn,
	contentLength,
	deleteAtEnd,
	deleteBlocks,
	duplicateBlocks,
	deleteRange,
	endingInWords,
	ensureLine,
	fromHtml,
	fromText,
	hiddenBlocks,
	folds,
	idsIn,
	imageSrc,
	mediaSrc,
	frameSrc,
	indentBlocks,
	insertImage,
	insertEmbed,
	fileEmbed,
	linkAt,
	inlineShortcut,
	toInlineMath,
	insertText,
	isCollapsed,
	isMath,
	isTextBlock,
	lineAfter,
	lineAtEnd,
	pageOnLine,
	marksAt,
	markTags,
	MENTION_CHAR,
	mentionRef,
	dropDepths,
	indentOf,
	moveBlocks,
	moveBlocksTo,
	dropBeside,
	newBlockId,
	numbering,
	plainText,
	offsetText,
	ordered,
	opensRule,
	pressEnter,
	Range,
	replaceRange,
	run,
	safeHref,
	setLink,
	setTypes,
	pasteCells,
	setCell,
	addTableRow,
	removeTableRow,
	addTableColumn,
	tableRows,
	tsvRows,
	textIn,
	toggleMark,
	toHtml,
	toMarkdown,
	updateBlock,
	withChildren,
	chosenBlocks,
	topmostOf,
	BlockType,
	headingsOf,
	columnRuns,
	settleColumns,
	blockElementId,
	sameWords,
	wordsOf,
} from "./Blocks.ts"
import type { Edit, MentionRef, Heading, Inline } from "./Blocks.ts"
import { formatsOf, takeToClipboard } from "./BlocksClipboard.ts"
import { inlineKey } from "./Direction.ts"
import { EditorChangeToken, EditorSync, Trigger } from "./Editor.core.ts"
import {
	blockStyle,
	blockStyles,
	embedStyle,
	codeLanguages,
	blockTag,
	classOf,
	elsewhereKind,
	isPerson,
	isTime,
	layTex,
	markerStyle,
	markStyle,
	mentionStyle,
	PAGE_GLYPH,
	textColorStyle,
	headingAnchor,
	textDirection,
	textStyle,
	tocLevels,
} from "./EditorBlocks.ts"
import type { TexKit } from "./EditorBlocks.ts"
import type { EarlyGlobal } from "./EditorEarly.ts"
import { replayEarly } from "./EditorEarly.core.ts"
import { elsewhereNode, siteOf } from "./Elsewhere.ts"
import { parseTex } from "./Tex.ts"
import { iconPaths } from "./icons/paths.ts"
import { isHtmlElement, isNode, isTag } from "./Nodes.ts"

// Editor's Mount: one native contenteditable, run with the platform. The browser types, selects,
// spell-checks, composes (IME) and deletes inside a block; this Mount reads the block back after each
// `input` and reports it. What the browser would do badly across blocks (Enter, Backspace at a
// block's start, deleting a selection that spans blocks, paste, formatting, undo) is cancelled in
// `beforeinput` or `keydown` and done on the block model instead, then drawn. Pasted content is
// read into blocks through an allow-list (`fromHtml`); no HTML from content is ever inserted.
//
// It also places the editor's floating parts (slash menu, selection toolbar, an aside such as an AI
// prompt) through the CSSOM, and keeps a held range highlighted while focus is elsewhere.

export { EditorChangeToken, EditorSync, Trigger }

/** A JSON value as a block holds it: a missing key is undefined. */
type Plain =
	| null
	| boolean
	| number
	| string
	| ReadonlyArray<Plain>
	| { readonly [key: string]: Plain | undefined }

const isList = (value: Plain): value is ReadonlyArray<Plain> => Array.isArray(value)

/** Two JSON values alike, walked in place: no strings built, so nothing for the collector to sweep. A missing key equals undefined. */
const sameJson = (a: Plain | undefined, b: Plain | undefined): boolean => {
	if (a === b) {
		return true
	}
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
		return false
	}
	if (isList(a)) {
		return isList(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]))
	}
	if (isList(b)) {
		return false
	}
	for (const key in a) {
		if (!sameJson(a[key], b[key])) {
			return false
		}
	}
	for (const key in b) {
		if (!(key in a) && b[key] !== undefined) {
			return false
		}
	}
	return true
}

/**
 * Two block lists alike, compared cheaply: the Mount compares its args on every render, and a
 * long page's blocks compared field by field through the schema cost more than a frame per key.
 */
const sameBlocks = (a: ReadonlyArray<Block>, b: ReadonlyArray<Block>) =>
	a === b || (a.length === b.length && a.every((x, i) => sameJson(x, b[i])))

/**
 * An edit the component made for the reader (a block picked from `/`, bold from the toolbar): its
 * number, and what the document says with it in. It comes to the Mount as blocks that aren't the
 * Mount's own typing, as someone else's change does; by this the Mount tells them apart, and takes
 * it as a step to undo only while the document says that and no more.
 */
export const OwnEdit = /* @__PURE__ */ Schema.Struct({
	number: Schema.Finite,
	words: Schema.String,
})
export type OwnEdit = typeof OwnEdit.Type

export const EditorArgs = /* @__PURE__ */ Schema.Struct({
	blocks: Schema.Array(Block).annotate({ toEquivalence: () => sameBlocks }),
	sync: Schema.optional(EditorSync),
	placeholder: Schema.String,
	emptyPlaceholder: Schema.String,
	menuOpen: Schema.Boolean,
	/** the trigger the component drew the menu for: while it differs from the Mount's, the menu is on its way */
	trigger: Schema.NullOr(Trigger),
	slash: Schema.Boolean,
	mentions: Schema.Boolean,
	/** a pasted web address opens the menu of how it shows */
	linkChoices: Schema.optional(Schema.Boolean),
	/** the block types this editor may hold, where it holds fewer than all: a typed shortcut makes no other */
	blockTypes: Schema.optional(Schema.Array(BlockType)),
	/** see `EditorProps.placed`: a change handed now is a step of the reader's own to undo */
	placed: Schema.optional(Schema.Finite),
	/** the last edit the component made for the reader: see `OwnEdit` */
	own: Schema.NullOr(OwnEdit),
	/** a selection to put back, once per nonce (after a menu or toolbar edit); `slash` opens the block menu at it */
	select: Schema.NullOr(
		Schema.Struct({
			range: Range,
			nonce: Schema.Finite,
			slash: Schema.optional(Schema.Boolean),
			cell: Schema.optional(Schema.Struct({ row: Schema.Finite, column: Schema.Finite })),
		}),
	),
	/** opens the system's file picker for this line, once per nonce; `accept`: for these kinds alone */
	pickFiles: Schema.NullOr(
		Schema.Struct({
			block: Schema.String,
			accept: Schema.NullOr(Schema.String),
			nonce: Schema.Finite,
		}),
	),
	/** a range kept highlighted while focus is elsewhere */
	held: Schema.NullOr(Range),
	/** the toolbar holds the link form: it opens under the words linked, hiding none of the lines above */
	linking: Schema.optional(Schema.Boolean),
	menuId: Schema.String,
	toolbarId: Schema.String,
	asideId: Schema.String,
	/** where the held range is drawn: an element behind the editor */
	layerId: Schema.String,
	/** blocks have handles: hover shows the gutter, a drag moves blocks, Escape selects whole blocks */
	handles: Schema.Boolean,
	/** the gutter (the add button and the handle), placed beside the block under the pointer */
	gutterId: Schema.String,
	/** the line that shows where a dragged block lands */
	dropId: Schema.String,
	/** ranges people commented on: highlighted, each with a bubble in the margin */
	comments: Schema.Array(
		Schema.Struct({ id: Schema.String, range: Range, active: Schema.Boolean }),
	),
	/** where other people are in the text: a bar at each one's caret in their color, named, and a wash over what they selected */
	carets: Schema.optional(
		Schema.Array(
			Schema.Struct({ id: Schema.String, range: Range, color: Schema.String, name: Schema.String }),
		),
	),
	/** where the doc's find bar found its words: each marked, the current one in another color and kept in view */
	found: Schema.optional(Schema.Array(Schema.Struct({ range: Range, current: Schema.Boolean }))),
	/** where the comment bubbles are: buttons with `data-comment-bubble` */
	bubblesId: Schema.String,
	/** where the app's database views are: elements with `data-database-for`, placed over their blocks */
	databasesId: Schema.String,
	/** the written-in table cell's menu button: placed at the cell's top end */
	cellMenuId: Schema.optional(Schema.String),
	/** the words drawn inside the document, in the reader's language */
	words: Schema.Struct({
		contents: Schema.String,
		contentsEmpty: Schema.String,
		database: Schema.String,
		button: Schema.String,
		editButton: Schema.String,
		addRow: Schema.String,
		addColumn: Schema.String,
		uploading: Schema.String,
		cancel: Schema.String,
		retry: Schema.String,
		remove: Schema.String,
	}),
	/** files on their way in: how far each got (0 to 1) in words, or why it stopped */
	uploads: Schema.Array(
		Schema.Struct({
			block: Schema.String,
			fraction: Schema.Finite,
			status: Schema.String,
			failed: Schema.Boolean,
		}),
	),
	/** the title above the body (its `data-page-title`): the caret goes between the two as between lines */
	pageTitle: Schema.optional(Schema.String),
})
export type EditorArgs = typeof EditorArgs.Type

export type MenuKey = "ArrowDown" | "ArrowUp" | "Enter" | "Tab" | "Escape"

export type EditorReport =
	| { readonly _tag: "Live" }
	| {
			readonly _tag: "Edited"
			readonly blocks: ReadonlyArray<Block>
			readonly selection: Range | null
			readonly change: EditorChangeToken | undefined
	  }
	| { readonly _tag: "Selected"; readonly selection: Range | null }
	| { readonly _tag: "Triggered"; readonly trigger: Trigger | null }
	/** with the document as the person sees it, which the app may not have sent back yet */
	| {
			readonly _tag: "PressedMenuKey"
			readonly key: MenuKey
			readonly blocks: ReadonlyArray<Block>
	  }
	| {
			readonly _tag: "PressedShortcut"
			readonly shortcut: "link" | "toolbar" | "escape" | "comment"
	  }
	| { readonly _tag: "OpenedLink"; readonly href: string }
	| { readonly _tag: "OpenedMention"; readonly mention: MentionRef }
	/** the block the gutter is beside now */
	| { readonly _tag: "Hovered"; readonly block: string }
	/** the table cell written in last: the block menu acts on its row and column */
	| {
			readonly _tag: "FocusedCell"
			readonly block: string
			readonly row: number
			readonly column: number
	  }
	/** whether the page leaves room left of the gutter for the block menu; without it, the menu opens below */
	| { readonly _tag: "PlacedGutter"; readonly roomBeside: boolean }
	/** whole blocks chosen with Escape, Shift+click or the handle; empty when back to text */
	| { readonly _tag: "SelectedBlocks"; readonly blocks: ReadonlyArray<string> }
	| { readonly _tag: "OpenedComment"; readonly comment: string }
	/** a picture or another file was pasted, dropped or chosen: the app stores it and sends back its address */
	| { readonly _tag: "AddedFile"; readonly block: string; readonly file: ImageFile }
	/** Cancel or Remove on a file's card (its block is already gone), or Retry */
	| { readonly _tag: "CanceledUpload"; readonly block: string }
	| { readonly _tag: "RetriedUpload"; readonly block: string }
	/** one of a card's `actions` was pressed */
	| { readonly _tag: "PressedEmbedAction"; readonly block: string; readonly action: string }
	/** a button block was pressed, or the small button beside it that edits its steps */
	| { readonly _tag: "PressedButton"; readonly block: string }
	| { readonly _tag: "OpenedButton"; readonly block: string }
	/** blocks chosen could not be put on the clipboard (so a cut took nothing out); `cut` says which */
	| { readonly _tag: "RefusedCopy"; readonly cut: boolean }

/** A picture or file the person added, for the app to store: plain facts, and a local preview to read it from. */
export const ImageFile = /* @__PURE__ */ Schema.Struct({
	name: Schema.String,
	size: Schema.Finite,
	type: Schema.String,
	/** an object URL the app can fetch the picture from while it uploads */
	preview: Schema.String,
})
export type ImageFile = typeof ImageFile.Type

/** Copied blocks, so a paste inside an editor keeps marks and structure. */
export const BLOCKS_MIME = "application/x-editor-blocks+json"
/**
 * The space between the gutter's handle and the block it's beside, in pixels. The handle's own box
 * already pads its grip, so this keeps the hover off the letters while a page's usual 56px margin
 * still holds the whole gutter.
 */
const GUTTER_GAP = 4
/** How much room the block menu needs left of the gutter to open there, in pixels. */
const BLOCK_MENU_ROOM = 240

/** The gap between the selection's lines and the toolbar, in pixels. */
export const TOOLBAR_GAP = 8

/** A line's top and bottom on the screen. */
export interface Span {
	readonly top: number
	readonly bottom: number
}

/** What is seen of the page, top to bottom: the window, less a phone's keyboard; all of it when zoomed into. */
export const seenSpan = (
	windowHeight: number,
	seen: { readonly offsetTop: number; readonly height: number; readonly scale: number } | null,
): Span =>
	seen === null || Math.abs(seen.scale - 1) > 0.01
		? { top: 0, bottom: windowHeight }
		: { top: seen.offsetTop, bottom: seen.offsetTop + seen.height }

const seenNow = () => seenSpan(innerHeight, window.visualViewport)

/** The least height the `/` menu has: about two rows. */
export const MENU_LEAST = 96

/** How tall the `/` menu may be and stay off the line it is for: the larger of under and over it, less its gaps. */
export const menuRoom = (line: Span, seen: Span): number =>
	Math.max(MENU_LEAST, Math.floor(Math.max(seen.bottom - line.bottom, line.top - seen.top)) - 14)

/**
 * Which side of a selection the selection toolbar goes, so it covers no words a person is about
 * to read or press. Above, only when the selection starts on the editor's first line and the
 * editor's own margin above that line holds the toolbar and its gap: nothing is there to cover.
 * Otherwise below the selection's last line, never over its own lines (an undo that brings back
 * the line above must be seen, and a double-click there must reach its word). Off the bottom of
 * the screen, it goes above after all, if it fits there on the screen.
 */
export const toolbarSide = (place: {
	/** the selection's lines, first to last */
	readonly lines: ReadonlyArray<Span>
	/** the top of the editor's first line of text */
	readonly textTop: number
	/** the top of the editor itself: its margin above the text is between this and `textTop` */
	readonly editorTop: number
	readonly height: number
	/** the bottom of the screen, or of what a keyboard leaves of it */
	readonly screenBottom: number
	/** the top of what is seen: 0 unless a keyboard moved it */
	readonly screenTop?: number
}): "above" | "below" => {
	const first = place.lines[0]
	const last = place.lines.at(-1)
	if (first === undefined || last === undefined) {
		return "below"
	}
	const onFirstLine = first.top - place.textTop < (first.bottom - first.top) / 2
	const above = first.top - TOOLBAR_GAP - place.height
	if (onFirstLine && above >= Math.max(place.editorTop, place.screenTop ?? 0)) {
		return "above"
	}
	if (last.bottom + TOOLBAR_GAP + place.height <= place.screenBottom) {
		return "below"
	}
	return above >= (place.screenTop ?? 0) ? "above" : "below"
}

/** Where a block's gutter goes, and whether that is inside the clip. */
interface GutterPlace {
	readonly inside: boolean
	readonly left: number
}

/**
 * Where the gutter goes beside a block: in the margin left of it, a clear gap off the text, unless
 * that's off the page or under whatever clips it (`clip`, its left edge); then on the block's right
 * end. `left` is the margin's spot either way, for the block menu's room.
 */
export const gutterPlace = (
	block: { readonly left: number },
	width: number,
	clip: number,
): GutterPlace => {
	const left = block.left - width - GUTTER_GAP
	return { inside: left < clip, left }
}

const styles = stylex.create({
	// one rectangle of a held range, drawn behind the text while focus is in an aside
	held: {
		position: "absolute",
		borderRadius: `calc(${corner.tag} - 4px)`,
		backgroundColor: tint.accentStrong,
		pointerEvents: "none",
	},
	// what someone else selected: a wash of their color (set on the mark)
	caretWash: { position: "absolute", opacity: 0.22, pointerEvents: "none" },
	// someone else's caret: a bar of their color, with their name on a flag above it
	caretBar: {
		position: "absolute",
		pointerEvents: "none",
		"::after": {
			content: "attr(data-name)",
			position: "absolute",
			insetBlockEnd: "100%",
			insetInlineStart: 0,
			paddingInline: 4,
			borderRadius: "3px 3px 3px 0",
			backgroundColor: "inherit",
			color: "white",
			fontSize: 10,
			fontWeight: 500,
			lineHeight: "14px",
			whiteSpace: "nowrap",
		},
	},
	// text someone commented on: a warm underline, stronger while its thread is open
	comment: {
		position: "absolute",
		backgroundColor: tint.cautionSoft,
		boxShadow: `inset 0 -2px 0 color-mix(in srgb, ${color.caution} 60%, transparent)`,
		pointerEvents: "none",
	},
	// what the find bar found, and the one it is on
	found: {
		position: "absolute",
		borderRadius: 2,
		backgroundColor: `color-mix(in srgb, ${color.caution} 35%, transparent)`,
		pointerEvents: "none",
	},
	foundCurrent: {
		backgroundColor: `color-mix(in srgb, ${color.accent} 45%, transparent)`,
		boxShadow: `0 0 0 1px ${color.accent}`,
	},
	commentActive: {
		backgroundColor: tint.cautionEdge,
		boxShadow: `inset 0 -2px 0 ${color.caution}`,
	},
	// the blocks a drag carries, under the pointer: a see-through copy, under the drop line
	ghost: {
		position: "absolute",
		top: 0,
		zIndex: 2,
		maxHeight: 180,
		overflow: "hidden",
		opacity: 0.45,
		pointerEvents: "none",
		maskImage: "linear-gradient(to bottom, black 80%, transparent)",
		willChange: "transform",
	},
	// how many blocks a drag carries, when it's more than one
	ghostCount: {
		position: "absolute",
		top: 4,
		insetInlineEnd: 4,
		minWidth: 18,
		height: 18,
		paddingInline: 5,
		borderRadius: corner.pill,
		backgroundColor: color.fg,
		color: color.panel,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		// the line is the badge's height, so the text sits centered
		lineHeight: "18px",
		textAlign: "center",
	},
	// the rectangle dragged from the margin to choose blocks
	marquee: {
		position: "absolute",
		top: 0,
		zIndex: 4,
		borderRadius: `calc(${corner.tag} - 4px)`,
		backgroundColor: tint.infoSoft,
		boxShadow: `inset 0 0 0 1px ${tint.infoStrong}`,
		pointerEvents: "none",
	},
})

const decodeBlocks = Schema.decodeUnknownSync(Schema.Array(Block))

/** The comment bubbles sit this far beside the text, closer when the margin is narrow... */
const BUBBLE_GAP = 20
/** ...and keep this much room from the edge that ends the margin. */
const BUBBLE_ROOM = 12

type Snapshot = { readonly blocks: ReadonlyArray<Block>; readonly selection: Range | null }

type Stored = { readonly image?: Block["image"]; readonly embed?: Block["embed"] }

/**
 * Pictures and files the app has stored since `before`: each preview's address, or that of a picture
 * brought in from another site, with what replaces it.
 */
const storedPictures = (before: ReadonlyArray<Block>, after: ReadonlyArray<Block>) => {
	const stored = new Map<string, Stored>()
	let now: Map<string, Block> | undefined
	for (const b of before) {
		const pictured =
			b.image?.uploading === true || (b.image !== undefined && siteOf(b.image.src) !== undefined)
		if (!pictured && b.embed?.uploading !== true) {
			continue
		}
		now ??= new Map(after.map((a) => [a.id, a]))
		const { image, embed } = now.get(b.id) ?? {}
		if (
			b.image !== undefined &&
			image !== undefined &&
			image.uploading !== true &&
			image.src !== b.image.src &&
			(b.image.uploading === true || isStoredFile(image.src))
		) {
			stored.set(b.image.src, { image })
		}
		const preview = b.embed?.href
		if (
			b.embed?.uploading === true &&
			preview !== undefined &&
			embed !== undefined &&
			embed.uploading !== true &&
			embed.href !== preview
		) {
			stored.set(preview, { embed })
		}
	}
	return stored
}

/** Puts stored pictures and files in place of their previews. */
const swapPictures = (blocks: ReadonlyArray<Block>, stored: ReadonlyMap<string, Stored>) =>
	blocks.map((b) => {
		const image = b.image === undefined ? undefined : stored.get(b.image.src)?.image
		if (image !== undefined) {
			return { ...b, image }
		}
		const embed =
			b.embed?.uploading !== true || b.embed.href === undefined
				? undefined
				: stored.get(b.embed.href)?.embed
		return embed === undefined ? b : { ...b, embed }
	})

const typePlaceholder: Partial<Record<BlockType, string>> = {
	heading1: "Heading 1",
	heading2: "Heading 2",
	heading3: "Heading 3",
	bulleted: "List",
	numbered: "List",
	todo: "To-do",
	toggle: "Toggle",
	quote: "Quote",
	callout: "Callout",
}

/** Mod+Alt+digit turns the block into a type (the keys document editors share). */
const typeByDigit: ReadonlyMap<string, BlockType> = new Map([
	["Digit0", "paragraph"],
	["Digit1", "heading1"],
	["Digit2", "heading2"],
	["Digit3", "heading3"],
	["Digit4", "todo"],
	["Digit5", "bulleted"],
	["Digit6", "numbered"],
	["Digit7", "toggle"],
	["Digit8", "code"],
])

// ---------------------------------------------------------------------------
// Drawing blocks
// ---------------------------------------------------------------------------

const domKit: TexKit<Node> = {
	node: (tag, styles, children, grid) => {
		const node = document.createElement(tag)
		node.className = classOf(...styles)
		if (grid !== undefined) {
			node.style.gridTemplateColumns = grid
		}
		node.append(...children)
		return node
	},
	text: (value) => document.createTextNode(value),
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) => {
	const node = document.createElement(tag)
	if (className !== undefined && className !== "") {
		node.className = className
	}
	return node
}

const fillInline = (container: HTMLElement, content: ReadonlyArray<Inline>) => {
	for (const inline of content) {
		if (inline.mention !== undefined && isMath(inline.mention)) {
			const m = inline.mention
			const tex = parseTex(m.label)
			const chip = el(
				"span",
				classOf(blockStyles.mathInline, ...(tex === undefined ? [blockStyles.mathSource] : [])),
			)
			chip.contentEditable = "false"
			chip.dataset.mention = m.kind
			chip.dataset.id = m.id
			chip.dataset.label = m.label
			chip.setAttribute("role", "math")
			chip.setAttribute("aria-label", m.label)
			if (tex === undefined) {
				chip.textContent = m.label
			} else {
				chip.append(layTex(domKit, tex))
			}
			container.append(chip)
			continue
		}
		if (inline.mention !== undefined) {
			const m = inline.mention
			const href = m.href === undefined ? undefined : safeHref(m.href)
			const look = classOf(...mentionStyle(m))
			const chip = href === undefined ? el("span", look) : el("a", look)
			if (href !== undefined) {
				chip.setAttribute("href", href)
			}
			chip.contentEditable = "false"
			chip.dataset.mention = m.kind
			chip.dataset.id = m.id
			chip.dataset.label = m.label
			if (m.icon !== undefined) {
				chip.dataset.icon = m.icon
			}
			if (isPerson(m) || isTime(m)) {
				const at = el("span", classOf(blockStyles.mentionAt))
				at.textContent = "@"
				chip.append(at, m.label)
				if (m.kind === "reminder") {
					const clock = el("span", classOf(blockStyles.mentionAfter))
					clock.setAttribute("aria-hidden", "true")
					clock.textContent = "⏰"
					chip.append(clock)
				}
			} else {
				if (m.icon !== undefined) {
					const icon = el("span", classOf(blockStyles.mentionIcon))
					icon.setAttribute("aria-hidden", "true")
					icon.textContent = m.icon
					chip.append(icon)
				} else {
					chip.append(pageGlyph())
				}
				const name = el("span", classOf(blockStyles.mentionObject))
				name.textContent = m.label
				chip.append(name)
			}
			container.append(chip)
			continue
		}
		const marks = inline.marks ?? []
		let node: Node = document.createTextNode(inline.text)
		if (marks.length > 0) {
			const tag = marks.includes("code")
				? "code"
				: marks.includes("bold")
					? "strong"
					: marks.includes("italic")
						? "em"
						: "span"
			const run = el(tag, classOf(...marks.map((mark) => markStyle[mark])))
			run.dataset.marks = marks.join(" ")
			run.append(node)
			node = run
		}
		if (inline.color !== undefined || inline.highlight !== undefined) {
			const tone = el("span", classOf(...textColorStyle(inline)))
			if (inline.color !== undefined) {
				tone.dataset.color = inline.color
			}
			if (inline.highlight !== undefined) {
				tone.dataset.highlight = inline.highlight
			}
			tone.append(node)
			node = tone
		}
		const href = inline.href === undefined ? undefined : safeHref(inline.href)
		if (href !== undefined) {
			const link = el("a", classOf(blockStyles.link))
			link.setAttribute("href", href)
			link.setAttribute("rel", "noopener noreferrer")
			link.append(node)
			node = link
		}
		container.append(node)
	}
	// an empty line, or one ending in a line break, needs a placeholder break to show its last line
	const last = content.at(-1)
	if (last === undefined || (last.mention === undefined && last.text.endsWith("\n"))) {
		const br = el("br")
		br.dataset.trailing = ""
		container.append(br)
	}
}

const SVG = "http://www.w3.org/2000/svg"
/** The pencil on the small button that edits a button block's steps. */
const pencilGlyph = () => {
	const svg = document.createElementNS(SVG, "svg")
	svg.setAttribute("viewBox", "0 0 24 24")
	svg.setAttribute("width", "14")
	svg.setAttribute("height", "14")
	svg.setAttribute("aria-hidden", "true")
	svg.setAttribute("fill", "none")
	svg.setAttribute("stroke", "currentColor")
	svg.setAttribute("stroke-width", "2")
	svg.setAttribute("stroke-linecap", "round")
	svg.setAttribute("stroke-linejoin", "round")
	const path = document.createElementNS(SVG, "path")
	path.setAttribute("d", iconPaths.pencil)
	svg.append(path)
	return svg
}
const pageGlyph = () => {
	const svg = document.createElementNS(SVG, "svg")
	svg.setAttribute("viewBox", "0 0 16 16")
	svg.setAttribute("aria-hidden", "true")
	svg.setAttribute("fill", "none")
	svg.setAttribute("stroke", "currentColor")
	svg.setAttribute("stroke-width", "1.3")
	svg.setAttribute("stroke-linejoin", "round")
	svg.setAttribute("class", classOf(blockStyles.mentionGlyph))
	const path = document.createElementNS(SVG, "path")
	path.setAttribute("d", PAGE_GLYPH)
	svg.append(path)
	return svg
}

const textContainer = (block: Block) => {
	const container = el(block.type === "code" ? "code" : "span", classOf(...textStyle(block)))
	container.dataset.text = ""
	if (block.type === "code") {
		container.spellcheck = false
	}
	fillInline(container, block.content)
	return container
}

/** Sets the block's own reading direction from its text, or lets it follow the page. */
const readsIn = (node: HTMLElement, block: Block) => {
	const dir =
		block.type === "code"
			? "ltr"
			: isTextBlock(block)
				? textDirection(plainText(block.content))
				: undefined
	if (dir === undefined) {
		node.removeAttribute("dir")
	} else {
		node.dir = dir
	}
}

const marker = (block: Block) => {
	const span = el("span", classOf(...markerStyle(block)))
	span.contentEditable = "false"
	return span
}

/** Where dragged blocks land: before a block (`null`: the end), in a column or out of columns, and the line to draw. */
interface Drop {
	readonly before: string | null
	readonly column: number | null
	/** how deep the first block lands */
	readonly depth: number
	readonly line: {
		readonly y: number
		readonly left: number
		readonly width: number
		readonly height?: number
	} | null
	/** a drop on a block's left or right edge, which puts the blocks in a column beside it */
	readonly beside?: { readonly target: string; readonly side: "left" | "right" }
}

const englishWords: EditorArgs["words"] = {
	contents: "Table of contents",
	contentsEmpty: "Add headings to the page and they're listed here.",
	database: "Database",
	button: "Button",
	editButton: "Edit button",
	addRow: "Add a row",
	addColumn: "Add a column",
	uploading: "Uploading",
	cancel: "Cancel",
	retry: "Retry",
	remove: "Remove",
}

/**
 * Under a file's card while it uploads: a bar, how far it got, and Cancel; once it stops, why, with
 * Retry and Remove. `paintUpload` fills it in from the app's `uploads`.
 */
const uploadRow = (words: EditorArgs["words"]) => {
	const row = el("div", classOf(blockStyles.uploadRow))
	row.dataset.upload = ""
	const track = el("span", classOf(blockStyles.uploadTrack))
	const fill = el("span", classOf(blockStyles.uploadFill))
	fill.dataset.fill = ""
	track.append(fill)
	const status = el("span", classOf(blockStyles.uploadStatus))
	status.dataset.status = ""
	status.setAttribute("role", "status")
	status.textContent = words.uploading
	const button = (action: string, label: string) => {
		const b = el("button", classOf(blockStyles.uploadButton))
		b.type = "button"
		b.dataset.action = action
		b.textContent = label
		return b
	}
	const retry = button("retry-upload", words.retry)
	retry.hidden = true
	row.append(track, status, retry, button("cancel-upload", words.cancel))
	return row
}

/** Shows a file's progress, or why it stopped, in its `uploadRow`. */
const paintUpload = (
	row: HTMLElement,
	upload: EditorArgs["uploads"][number] | undefined,
	words: EditorArgs["words"],
) => {
	const failed = upload?.failed === true
	row.toggleAttribute("data-failed", failed)
	const fill = row.querySelector<HTMLElement>("[data-fill]")
	if (fill !== null) {
		fill.style.transform = `scaleX(${failed ? 0 : Math.min(1, Math.max(0, upload?.fraction ?? 0))})`
	}
	const status = row.querySelector<HTMLElement>("[data-status]")
	const text = upload?.status ?? words.uploading
	if (status !== null && status.textContent !== text) {
		status.textContent = text
	}
	const retry = row.querySelector<HTMLButtonElement>('[data-action="retry-upload"]')
	if (retry !== null) {
		retry.hidden = !failed
	}
	const cancel = row.querySelector<HTMLButtonElement>('[data-action="cancel-upload"]')
	if (cancel !== null) {
		cancel.textContent = failed ? words.remove : words.cancel
	}
}

const drawBlock = (
	block: Block,
	first: boolean,
	number: number | undefined,
	hidden: boolean,
	headings: ReadonlyArray<Heading> = [],
	words: EditorArgs["words"] = englishWords,
): HTMLElement => {
	const node = el(
		isTextBlock(block) ? (blockTag(block) as keyof HTMLElementTagNameMap) : "div",
		classOf(...blockStyle(block, first, hidden)),
	)
	node.dataset.block = block.id
	node.dataset.type = block.type
	readsIn(node, block)
	if (number !== undefined) {
		node.dataset.number = String(number)
	}
	switch (block.type) {
		case "divider": {
			node.contentEditable = "false"
			node.append(el("hr", classOf(blockStyles.rule)))
			return node
		}
		case "toc": {
			// each heading is a link that moves the caret to it; the list is drawn again when a heading changes
			node.contentEditable = "false"
			const nav = el("nav", classOf(blockStyles.toc))
			nav.setAttribute("aria-label", words.contents)
			if (headings.length === 0) {
				const empty = el("span", classOf(blockStyles.tocEmpty))
				empty.textContent = words.contentsEmpty
				nav.append(empty)
			}
			for (const heading of headings) {
				const link = el("a", classOf(blockStyles.tocLink, tocLevels[heading.level]))
				link.setAttribute("href", `#${headingAnchor(heading.id)}`)
				link.dataset.action = "toc"
				link.dataset.target = heading.id
				link.textContent = heading.text
				nav.append(link)
			}
			node.append(nav)
			return node
		}
		case "button": {
			// a real button with its label, and a small one beside it that opens its steps
			node.contentEditable = "false"
			const face = el("button", classOf(blockStyles.buttonFace))
			face.type = "button"
			face.dataset.action = "press-button"
			face.textContent = plainText(block.content) || words.button
			const edit = el("button", classOf(blockStyles.buttonEdit))
			edit.type = "button"
			edit.dataset.action = "edit-button"
			edit.setAttribute("aria-label", words.editButton)
			edit.title = words.editButton
			edit.append(pencilGlyph())
			node.append(face, edit)
			return node
		}
		case "table": {
			// each cell is a small editable line of its own; + below and beside add a row and a column
			node.contentEditable = "false"
			const frame = el("div", classOf(blockStyles.tableFrame))
			frame.dataset.table = ""
			const scroll = el("div", classOf(blockStyles.tableScroll))
			const table = el("table", classOf(blockStyles.table))
			const body = el("tbody")
			tableRows(block).forEach((cells, row) => {
				const tr = el("tr")
				cells.forEach((content, column) => {
					const head = row === 0 && block.table?.header === true
					const td = el(head ? "th" : "td", classOf(blockStyles.cell, head && blockStyles.headCell))
					if (head) {
						td.setAttribute("scope", "col")
					}
					const text = el("div", classOf(blockStyles.cellText))
					text.contentEditable = "true"
					text.dataset.cell = ""
					text.dataset.row = String(row)
					text.dataset.column = String(column)
					fillInline(text, content)
					td.append(text)
					tr.append(td)
				})
				body.append(tr)
			})
			table.append(body)
			scroll.append(table)
			const add = (action: "add-row" | "add-column", label: string) => {
				const button = el(
					"button",
					classOf(
						blockStyles.tableAdd,
						action === "add-row" ? blockStyles.tableAddRow : blockStyles.tableAddColumn,
					),
				)
				button.type = "button"
				button.tabIndex = -1
				button.dataset.action = action
				button.setAttribute("aria-label", label)
				button.title = label
				button.textContent = "+"
				return button
			}
			frame.append(scroll, add("add-column", words.addColumn), add("add-row", words.addRow))
			node.append(frame)
			return node
		}
		case "database": {
			// the app's view is placed over this space; its height follows the view's
			node.contentEditable = "false"
			node.dataset.database = block.id
			node.setAttribute("aria-label", block.embed?.title ?? words.database)
			return node
		}
		case "embed": {
			node.contentEditable = "false"
			const e = block.embed
			if (e === undefined) {
				return node
			}
			if (e.media === "math") {
				// an equation: typeset from the TeX in `detail`; what the subset can't read shows as written
				const source = e.detail ?? ""
				const tex = parseTex(source)
				node.setAttribute("role", "math")
				node.setAttribute("aria-label", source)
				const box = el(
					tex === undefined ? "code" : "div",
					classOf(blockStyles.math, ...(tex === undefined ? [blockStyles.mathSource] : [])),
				)
				if (tex === undefined) {
					box.textContent = source
				} else {
					box.setAttribute("aria-hidden", "true")
					box.append(layTex(domKit, tex, true))
				}
				node.append(box)
				return node
			}
			// a video, a recording, a PDF or a web page plays or opens in the page, above its card; a file still uploading only shows its card
			const media =
				e.media === undefined || e.href === undefined || e.uploading === true
					? undefined
					: e.media === "frame"
						? frameSrc(e.src ?? e.href)
						: mediaSrc(e.src ?? e.href)
			if (e.media !== undefined && media !== undefined) {
				const site = siteOf(media)
				if (site !== undefined) {
					const asked = { kind: elsewhereKind(e.media), address: media, title: e.title }
					node.append(elsewhereNode(asked, site))
				} else if (e.media === "pdf") {
					// the app serves the file as a PDF (and nothing else at that address), so the browser's viewer opens it
					const doc = el("iframe", classOf(blockStyles.media, blockStyles.mediaPdf))
					doc.src = media
					doc.title = e.title
					doc.loading = "lazy"
					node.append(doc)
				} else if (e.media !== "frame") {
					const player = el(e.media, classOf(blockStyles.media))
					player.src = media
					player.controls = true
					player.preload = "metadata"
					player.setAttribute("aria-label", e.title)
					node.append(player)
				}
			}
			const href = e.href === undefined || e.uploading === true ? undefined : safeHref(e.href)
			const card = el(href === undefined ? "span" : "a", classOf(...embedStyle(e)))
			if (href !== undefined) {
				card.setAttribute("href", href)
			}
			card.dataset.embed = ""
			const kind = e.line === true ? pageGlyph() : el("span", classOf(blockStyles.embedKind))
			if (e.line !== true) {
				kind.textContent = e.kind
			}
			const title = el(
				"span",
				classOf(blockStyles.embedTitle, e.line === true && blockStyles.embedLineTitle),
			)
			title.textContent = e.title
			card.append(kind, title)
			if (e.detail !== undefined) {
				const detail = el("span", classOf(blockStyles.embedDetail))
				detail.textContent = e.detail
				card.append(detail)
			}
			node.append(card)
			if (e.uploading === true) {
				node.append(uploadRow(words))
			}
			if (e.actions !== undefined && e.actions.length > 0) {
				const row = el("div", classOf(blockStyles.embedActions))
				row.setAttribute("role", "group")
				row.setAttribute("aria-label", e.title)
				for (const action of e.actions) {
					const b = el("button", classOf(blockStyles.uploadButton))
					b.type = "button"
					b.dataset.action = "embed-action"
					b.dataset.id = action.id
					b.textContent = action.label
					row.append(b)
				}
				node.append(row)
			}
			return node
		}
		case "todo": {
			// a label, so a press anywhere on the marker checks the box
			const box = el("label", classOf(...markerStyle(block), blockStyles.checkMarker))
			box.contentEditable = "false"
			const input = el("input", classOf(blockStyles.check))
			input.type = "checkbox"
			input.checked = block.checked === true
			input.dataset.action = "check"
			input.setAttribute("aria-label", block.checked === true ? "Done" : "Not done")
			box.append(input)
			node.append(box)
			break
		}
		case "heading1":
		case "heading2":
		case "heading3":
		case "toggle": {
			// a heading that folds gets a toggle's button; other headings have no marker
			if (!folds(block)) {
				break
			}
			const box = marker(block)
			const button = el(
				"button",
				classOf(blockStyles.toggleButton, block.collapsed !== true && blockStyles.toggleOpen),
			)
			button.type = "button"
			button.dataset.action = "toggle"
			button.setAttribute("aria-expanded", block.collapsed === true ? "false" : "true")
			button.setAttribute(
				"aria-label",
				block.collapsed === true ? "Show what's inside" : "Hide what's inside",
			)
			button.textContent = "▶"
			box.append(button)
			node.append(box)
			break
		}
		case "image": {
			const frame = el("span", classOf(blockStyles.pictureFrame))
			frame.contentEditable = "false"
			const src = block.image === undefined ? undefined : imageSrc(block.image.src)
			const site = src === undefined ? undefined : siteOf(src)
			if (block.image !== undefined && src !== undefined && site !== undefined) {
				const title = block.image.alt ?? plainText(block.content)
				frame.append(elsewhereNode({ kind: "picture", address: src, title }, site))
			} else if (block.image === undefined || src === undefined) {
				// no picture yet: choose a file, or paste or drop one here
				const pick = el("span", classOf(blockStyles.picturePick))
				const button = el("label", classOf(blockStyles.pickButton))
				const input = el("input", classOf(blockStyles.pickInput))
				input.type = "file"
				input.accept = "image/*"
				input.dataset.action = "image-file"
				button.append(input, "Choose an image")
				const hint = el("span")
				hint.textContent = "or paste or drop one"
				pick.append(button, hint)
				frame.append(pick)
			} else {
				const img = el(
					"img",
					classOf(blockStyles.picture, block.image.uploading === true && blockStyles.uploading),
				)
				img.src = src
				img.alt = block.image.alt ?? plainText(block.content)
				img.draggable = false
				if (block.image.width !== undefined && block.image.height !== undefined) {
					img.width = block.image.width
					img.height = block.image.height
				}
				frame.append(img)
				if (block.image.uploading === true) {
					const label = el("span", classOf(blockStyles.uploadingLabel))
					label.setAttribute("role", "status")
					label.textContent = "Uploading…"
					frame.append(label)
				}
			}
			node.append(frame)
			break
		}
		case "callout": {
			const icon = el("span", classOf(blockStyles.calloutIcon))
			icon.contentEditable = "false"
			icon.setAttribute("aria-hidden", "true")
			icon.textContent = "💡"
			node.append(icon)
			break
		}
		case "code": {
			// the language, chosen from a list in the block's corner
			const label = el("span", classOf(blockStyles.codeLabel))
			label.contentEditable = "false"
			const select = el("select", classOf(blockStyles.codeLanguage))
			select.dataset.action = "language"
			select.setAttribute("aria-label", "Code language")
			const known = codeLanguages.some(([value]) => value === block.language)
			const options: ReadonlyArray<readonly [string, string]> =
				block.language === undefined || known
					? codeLanguages
					: [...codeLanguages, [block.language, block.language]]
			for (const [value, name] of options) {
				const option = el("option")
				option.value = value
				option.textContent = name
				option.selected = value === (block.language ?? "")
				select.append(option)
			}
			label.append(select)
			node.append(label)
			break
		}
		default:
			break
	}
	node.append(textContainer(block))
	return node
}

// ---------------------------------------------------------------------------
// Reading blocks back, and offsets
// ---------------------------------------------------------------------------

/** What the editor listens on, the root, the document or the window, by the events the page names. */
interface Listened {
	addEventListener<K extends keyof GlobalEventHandlersEventMap>(
		type: K,
		listener: (event: GlobalEventHandlersEventMap[K]) => void,
		options?: AddEventListenerOptions,
	): void
	removeEventListener<K extends keyof GlobalEventHandlersEventMap>(
		type: K,
		listener: (event: GlobalEventHandlersEventMap[K]) => void,
		options?: AddEventListenerOptions,
	): void
}

const isMark = Schema.is(Mark)
const nodeOf = (target: EventTarget | null): Node | null => (isNode(target) ? target : null)
const elementOf = (target: EventTarget | null): HTMLElement | null =>
	isNode(target) && isElement(target) ? target : null
const isFocusEvent = (event: Event): event is FocusEvent =>
	"relatedTarget" in event && !("button" in event)
const relatedOf = (event: Event): EventTarget | null =>
	isFocusEvent(event) ? event.relatedTarget : null
const isClipboardEvent = (event: Event): event is ClipboardEvent => "clipboardData" in event
const isKeyEvent = (event: Event): event is KeyboardEvent => "key" in event
const isElement = (node: Node): node is HTMLElement => node.nodeType === 1
const isText = (node: Node): node is Text => node.nodeType === 3
/** The table cell a node is in, if any. */
const cellOf = (node: Node | null): HTMLElement | null =>
	node === null
		? null
		: ((isElement(node) ? node : node.parentElement)?.closest<HTMLElement>("[data-cell]") ?? null)

/** Reads a text container's inline content: text, marks, links and mentions. */
const readInline = (container: HTMLElement): ReadonlyArray<Inline> => {
	const out: Array<Inline & { br?: true }> = []
	const walk = (
		node: Node,
		marks: ReadonlyArray<Mark>,
		href: string | undefined,
		tone: Pick<Inline, "color" | "highlight">,
	) => {
		for (const child of Array.from(node.childNodes)) {
			if (isText(child)) {
				const text = child.data.replaceAll("\u200B", "")
				if (text !== "") {
					out.push({ ...run(text, marks, href), ...tone })
				}
			} else if (isElement(child)) {
				if (child.dataset.mention !== undefined) {
					const label = child.dataset.label ?? child.textContent ?? ""
					const link = child.getAttribute("href")
					out.push({
						text: label,
						mention: mentionRef(
							child.dataset.mention,
							child.dataset.id ?? "",
							label,
							link,
							child.dataset.icon,
						),
					})
				} else if (child.tagName === "BR") {
					out.push({ text: "\n", br: true })
				} else if (child.contentEditable !== "false") {
					const own = child.dataset.marks
					const added: ReadonlyArray<Mark> =
						own !== undefined
							? own.split(" ").filter(isMark)
							: [markTags.get(child.tagName)].filter((m) => m !== undefined)
					const link =
						child.tagName === "A" ? (safeHref(child.getAttribute("href") ?? "") ?? href) : href
					const color = child.dataset.color
					const highlight = child.dataset.highlight
					walk(child, [...marks, ...added], link, {
						...tone,
						...(color !== undefined && Schema.is(BlockColor)(color) ? { color } : {}),
						...(highlight !== undefined && Schema.is(BlockColor)(highlight) ? { highlight } : {}),
					})
				}
			}
		}
	}
	walk(container, [], undefined, {})
	// the last break only holds the line open
	if (out.at(-1)?.br === true) {
		out.pop()
	}
	return out.map(({ br: _, ...inline }) => inline)
}

type Unit = { readonly node: Node; readonly length: number }

/** The pieces of a container that offsets count: text, mentions (1) and line breaks (1). */
const unitsOf = (container: HTMLElement): ReadonlyArray<Unit> => {
	const out: Array<Unit> = []
	const walk = (node: Node) => {
		for (const child of Array.from(node.childNodes)) {
			if (isText(child)) {
				out.push({ node: child, length: child.data.length })
			} else if (isElement(child)) {
				if (child.dataset.mention !== undefined) {
					out.push({ node: child, length: 1 })
				} else if (child.tagName === "BR") {
					out.push({ node: child, length: child.dataset.trailing === undefined ? 1 : 0 })
				} else if (child.contentEditable !== "false") {
					walk(child)
				}
			}
		}
	}
	walk(container)
	// a trailing break the browser left counts for nothing
	const last = out.at(-1)
	if (last !== undefined && isElement(last.node) && last.node.tagName === "BR") {
		out[out.length - 1] = { node: last.node, length: 0 }
	}
	return out
}

const precedes = (a: Node, b: Node) =>
	!b.contains(a) && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

const offsetBefore = (units: ReadonlyArray<Unit>, target: Node) =>
	units.reduce(
		(sum, unit) => (unit.node !== target && precedes(unit.node, target) ? sum + unit.length : sum),
		0,
	)

const offsetInContainer = (container: HTMLElement, node: Node, offset: number) => {
	const units = unitsOf(container)
	if (isText(node)) {
		return offsetBefore(units, node) + Math.min(offset, node.data.length)
	}
	if (node === container && offset >= node.childNodes.length) {
		return units.reduce((s, u) => s + u.length, 0)
	}
	const child = node.childNodes[offset]
	if (child !== undefined) {
		return offsetBefore(units, child)
	}
	const inside = units.filter((u) => node.contains(u.node)).reduce((s, u) => s + u.length, 0)
	return offsetBefore(units, node) + inside
}

const domPointIn = (container: HTMLElement, offset: number): readonly [Node, number] => {
	let at = 0
	for (const unit of unitsOf(container)) {
		if (isText(unit.node)) {
			if (offset <= at + unit.length) {
				return [unit.node, offset - at]
			}
		} else if (offset === at) {
			const parent = unit.node.parentNode
			if (parent !== null) {
				return [parent, Array.prototype.indexOf.call(parent.childNodes, unit.node)]
			}
		}
		at += unit.length
	}
	const last = container.lastChild
	if (last !== null && isElement(last) && last.tagName === "BR") {
		return [container, container.childNodes.length - 1]
	}
	return [container, container.childNodes.length]
}

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.platform)

type HeldKey = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">

/**
 * Whether a key is the page's and the browser's, not the place in the editor it was pressed in: a
 * function key (F5 reloads, F6 moves between regions), or a key held with Ctrl or Cmd (search,
 * reload, find, the frame's keys) other than the Mod keys that place uses itself (`own`).
 */
export const goesToPage = (event: HeldKey, mod: boolean, own: ReadonlySet<string>): boolean =>
	/^F\d{1,2}$/u.test(event.key) ||
	((event.ctrlKey || event.metaKey) && !(mod && own.has(event.key.toLowerCase())))

/** The mark a key held with Mod puts on the selection: Mod+B bold, Mod+I italic, Mod+U, Mod+E, Mod+Shift+S or X. */
export const MARK_KEYS: ReadonlyArray<readonly [key: string, shift: boolean, mark: Mark]> = [
	["b", false, "bold"],
	["i", false, "italic"],
	["u", false, "underline"],
	["e", false, "code"],
	["s", true, "strike"],
	["x", true, "strike"],
]

/** The key that, held with Mod, links the words picked or edits the link at the caret; with neither, it is the page's (Search). */
export const LINK_KEY = "k"

/** The mark a key asks for: Mod is Cmd on a Mac and Ctrl elsewhere; with Alt held it is no mark key. */
export const markKey = (event: HeldKey, mac: boolean): Mark | undefined => {
	const mod = mac ? event.metaKey : event.ctrlKey
	if (!mod || event.altKey) {
		return undefined
	}
	const lower = event.key.toLowerCase()
	return MARK_KEYS.find(([key, shift]) => key === lower && shift === event.shiftKey)?.[2]
}

/** The Mod keys used after a second Escape (nothing chosen, no caret): Mod+A chooses every block. A plain key does nothing there. */
export const RESTING_KEYS: ReadonlySet<string> = new Set(["a"])

/**
 * Where the caret goes once the blocks go from `before` to `after` by undo, redo or a change from
 * outside: where it was (`was`) while both its ends are still there, else at the end of the first
 * block that differs (the change), or of the block before a run taken out at the end. Never left to
 * fall to the top of the page. Null when nothing differs and there was no caret.
 */
export const caretAtChange = (
	before: ReadonlyArray<Block>,
	after: ReadonlyArray<Block>,
	was: Range | null,
): Range | null => {
	const ids = new Set(after.map((block) => block.id))
	if (was !== null && ids.has(was.anchor.block) && ids.has(was.focus.block)) {
		return was
	}
	const differs = (block: Block, at: number) =>
		before[at]?.id !== block.id || JSON.stringify(before[at]) !== JSON.stringify(block)
	const at = after.findIndex(differs)
	const index = at >= 0 ? at : before.length > after.length ? after.length - 1 : -1
	const block = after[index]
	if (block === undefined) {
		return was
	}
	const point = { block: block.id, offset: contentLength(block.content) }
	return { anchor: point, focus: point }
}

/**
 * How a document handed to the editor came: the reader's own words coming back (`echo`, `acknowledge`),
 * a change of the reader's that their keys did not make (`picked`, `own`: see `arrivalOf`), or
 * someone else's (`replace`, by the pulse or a read).
 */
export type Arrival = "echo" | "acknowledge" | "replace" | "own" | "picked"

/**
 * What a document handed to the editor does to its undo and redo, which hold whole pages. Someone
 * else's change that alters the words clears them: every page they hold lacks those words, so an
 * undo past the change would draw a page without them and save it as the reader's own edit, taking
 * the other person's saved words out of the doc for everyone (SEEN on live: two people in one doc,
 * the first pressed Cmd+Z three times and the second's saved line was gone, after a reload too).
 * The reader's own words coming back keep both, so Cmd+Z goes on undoing their typing across saves.
 */
export const historyOnArrival = (arrival: Arrival, wordsChanged: boolean): "Keep" | "Clear" =>
	arrival === "replace" && wordsChanged ? "Clear" : "Keep"

/**
 * Whether `after` is `before` with one line added and nothing else changed: the line is a single
 * link (one run that has an address). Only then is a placed link the whole of an arrival: with
 * someone else's words beside it, undoing the step would go back past their words.
 */
export const placedOnly = (before: ReadonlyArray<Block>, after: ReadonlyArray<Block>): boolean =>
	after.length === before.length + 1 &&
	after.some((drawn, at) => {
		// the page hands a table's link already drawn as its card
		const added = asWritten(drawn)
		const [only] = added.content
		return (
			added.type === "paragraph" &&
			added.content.length === 1 &&
			only?.href !== undefined &&
			sameWords(before, [...after.slice(0, at), ...after.slice(at + 1)])
		)
	})

/** Where a line that is one link and nothing else goes, whether it is drawn as the link or as its card. */
const soleHref = (block: Block | undefined): string | undefined => {
	if (block === undefined) {
		return undefined
	}
	const line = asWritten(block)
	return line.type === "paragraph" && line.content.length === 1 ? line.content[0]?.href : undefined
}

/** An address without what it asks of its page: one page, whichever of its views is shown. */
const pageOf = (href: string | undefined): string | undefined => href?.split(/[?#]/u, 1)[0]

/**
 * Whether `after` is `before` with one link shown another way (a card or a page as its link again, its
 * address as the page's title), or the same page under another of its views (`?view=`): the same
 * line, going to the same place. As with `placedOnly`, only while that is the whole of the arrival.
 */
export const reshownOnly = (before: ReadonlyArray<Block>, after: ReadonlyArray<Block>): boolean => {
	if (after.length !== before.length) {
		return false
	}
	const at = after.findIndex((block, index) => !sameWords(before.slice(index, index + 1), [block]))
	const was = before[at]
	const now = after[at]
	return (
		was !== undefined &&
		now !== undefined &&
		was.id === now.id &&
		soleHref(now) !== undefined &&
		pageOf(soleHref(was)) === pageOf(soleHref(now)) &&
		sameWords(before.slice(at + 1), after.slice(at + 1))
	)
}

/**
 * Whose change a document that is not the Mount's own typing is: an edit the component made for the
 * reader (`picked`), one they asked the page for (`own`), or someone else's (`replace`). It is the
 * reader's only while it is the whole change: with someone else's words in it, it is theirs.
 */
export const arrivalOf = (
	doc: ReadonlyArray<Block>,
	next: Pick<EditorArgs, "blocks" | "own" | "placed">,
	/** the numbers of the last of each already taken */
	taken: { readonly own: number; readonly placed: number },
): "picked" | "own" | "replace" =>
	next.own !== null && next.own.number > taken.own && next.own.words === wordsOf(next.blocks)
		? "picked"
		: next.placed !== undefined &&
			  next.placed > taken.placed &&
			  (placedOnly(doc, next.blocks) || reshownOnly(doc, next.blocks))
			? "own"
			: "replace"

/**
 * Whether a document handed to the editor is a step of the reader's to undo: a change of theirs
 * that their keys did not make (`arrivalOf`). The page before it is pushed, with the caret where it
 * was, so one undo takes it back and a second goes on to what was before it.
 */
export const stepOnArrival = (arrival: Arrival, wordsChanged: boolean): "Push" | "None" =>
	(arrival === "own" || arrival === "picked") && wordsChanged ? "Push" : "None"

/** The Mod keys a table cell uses (`cellKey`): undo, redo (Mod+Shift+Z, and Mod+Y), and the cell's menu. */
export const CELL_KEYS: ReadonlySet<string> = new Set(["z", "y", "/"])

/**
 * Whether a table's event stops at the editor, so the page's own handlers leave a table to its
 * listener. A key the page should have goes on (`goesToPage`), and the text's own key handlers
 * pass over it instead; a plain key typed in a cell still stops. Focus moving in and out is everyone's.
 */
export const stopsAtTable = (type: string, key: HeldKey | null, mod: boolean): boolean =>
	type === "keydown"
		? key === null || !goesToPage(key, mod, CELL_KEYS)
		: type !== "focusin" && type !== "focusout"

const unsent = new WeakMap<Element, () => ReadonlyArray<Block> | null>()

/** How many blocks a long page draws before it shows, and then in each step until all are drawn. */
const FIRST_BLOCKS = 150
const MORE_BLOCKS = 1000
/**
 * What the person does that needs the whole page drawn first. Scrolling is a wheel or a finger (keys
 * and the scrollbar are a keydown or a press), not a scroll event: the browser scrolls to keep the
 * view in place as blocks are drawn, and that mustn't draw them all at once.
 */
const DRAWS_REST = /* @__PURE__ */ new Set([
	"keydown",
	"beforeinput",
	"mousedown",
	"pointerdown",
	"click",
	"focus",
	"selectstart",
	"copy",
	"cut",
	"paste",
	"dragover",
	"drop",
	"wheel",
	"touchmove",
])

/** What a block's element was drawn from: a block is drawn again only when this changes. */
const drawnKey = (
	block: Block,
	index: number,
	numbers: ReadonlyMap<string, number>,
	hidden: ReadonlySet<string>,
	headings: ReadonlyArray<Heading>,
) =>
	JSON.stringify([
		block,
		numbers.get(block.id) ?? 0,
		hidden.has(block.id),
		index === 0,
		block.type === "toc" ? headings : 0,
	])

/**
 * The middle of a block's first line, measured from the page itself: the first character's box
 * wherever the block has text, so type, font, line height and padding all agree; an empty line's
 * text box and its line height otherwise; the top of anything else (a divider, a picture).
 */
const firstLineMiddle = (block: HTMLElement, box: DOMRect) => {
	// a code block's first line is its language label
	const label = block.querySelector<HTMLElement>('[data-action="language"]')
	if (label !== null) {
		const r = label.getBoundingClientRect()
		if (r.height > 0) {
			return r.top + r.height / 2
		}
	}
	const text = block.querySelector<HTMLElement>("[data-text]")
	if (text === null) {
		return box.top + Math.min(box.height, 28) / 2
	}
	const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, {
		acceptNode: (n) =>
			(n.nodeValue ?? "").trim() === "" ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
	})
	const first = walker.nextNode()
	if (first !== null) {
		const range = document.createRange()
		const at = (first.nodeValue ?? "").search(/\S/u)
		range.setStart(first, at)
		range.setEnd(first, at + 1)
		const rect = [...range.getClientRects()].find((r) => r.height > 0)
		if (rect !== undefined) {
			return rect.top + rect.height / 2
		}
	}
	const style = getComputedStyle(text)
	const size = Number.parseFloat(style.fontSize)
	const resolved = Number.parseFloat(style.lineHeight)
	const line = Number.isFinite(resolved) ? resolved : size * 1.2
	return (
		text.getBoundingClientRect().top +
		Number.parseFloat(style.paddingTop || "0") +
		Number.parseFloat(style.borderTopWidth || "0") +
		line / 2
	)
}

/** The left edge `el` can show at: the page's, or that of the nearest box around it that clips. */
const clipLeft = (el: HTMLElement) => {
	for (let at = el.parentElement; at !== null && at !== document.body; at = at.parentElement) {
		if (getComputedStyle(at).overflowX !== "visible") {
			return Math.max(0, at.getBoundingClientRect().left)
		}
	}
	return 0
}

const clipRight = (el: HTMLElement) => {
	for (let at = el.parentElement; at !== null && at !== document.body; at = at.parentElement) {
		if (getComputedStyle(at).overflowX !== "visible") {
			return Math.min(window.innerWidth, at.getBoundingClientRect().right)
		}
	}
	return window.innerWidth
}

const openPart = (id: string) => {
	const node = document.getElementById(id)
	return node !== null && node.matches(":popover-open") ? node : null
}

/** Moves anything the browser typed beside a block's text into it. */
const adopt = (blockEl: HTMLElement) => {
	const container = blockEl.querySelector<HTMLElement>("[data-text]")
	if (container === null) {
		return
	}
	let after = false
	for (const child of Array.from(blockEl.childNodes)) {
		if (child === container) {
			after = true
			continue
		}
		if (isElement(child) && child.contentEditable === "false") {
			continue
		}
		if (after) {
			container.append(child)
		} else {
			container.insertBefore(child, container.firstChild)
		}
	}
}

/** Whether the caret is on the cell's first (or last) line. */
const onEdgeLine = (cell: HTMLElement, up: boolean) => {
	const sel = document.getSelection()
	if (sel === null || sel.rangeCount === 0) {
		return true
	}
	const caret = sel.getRangeAt(0).getClientRects()[0]
	if (caret === undefined || caret.height === 0) {
		return true
	}
	const box = cell.getBoundingClientRect()
	return up
		? caret.top - box.top < caret.height * 0.75
		: box.bottom - caret.bottom < caret.height * 0.75
}

/** Whether an event is a table's: one the listener below gives the table, and the text's handlers leave alone. */
const inTable = (event: Event) =>
	isNode(event.target) && isElement(event.target) && event.target.closest("[data-table]") !== null

/** Where a block's text would start at no nesting. */
const baseLeft = (node: HTMLElement) =>
	node.getBoundingClientRect().left -
	(Number.parseFloat(getComputedStyle(node).getPropertyValue("margin-inline-start")) || 0)

const reduced = () =>
	typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

/** Blocks on screen or a screen away: the only ones a slide is seen on. */
const nearView = (r: DOMRect) => r.bottom > -innerHeight && r.top < innerHeight * 2

const createSession = (root: HTMLElement, first: EditorArgs, report: (r: EditorReport) => void) => {
	let args = first
	let doc: ReadonlyArray<Block> = ensureLine(first.blocks)
	let lastArgsJson = JSON.stringify(first.blocks)
	// Without `sync`, the edits reported and not yet back as args, oldest first: on a busy page an
	// echo can arrive after more typing, and drawing it would drop what was typed since.
	const echoes: Array<string> = []
	unsent.set(root, () => (echoes.length > 0 ? doc : null))
	const session = first.sync === undefined ? "" : newBlockId()
	let revision = first.sync?.revision
	let sequence = 0
	const nodes = new Map<string, { readonly el: HTMLElement; readonly key: string }>()
	let byId = new Map<string, Block>()
	let composing = false
	let pendingArgs: EditorArgs | null = null
	let pendingReplacement: EditorArgs | null = null
	let trigger: Trigger | null = null
	let selection: Range | null = null
	let lastNonce = first.select?.nonce ?? -1
	let lastPick = first.pickFiles?.nonce ?? -1
	/** the last mark the page put on a change that is the reader's own step (`placed`) */
	let lastPlaced = first.placed ?? 0
	/** the last edit of the component's taken as a step (`own`) */
	let lastOwn = first.own?.number ?? 0
	// Enter or Tab picked from the menu: the component makes the edit and puts the caret back. Text
	// typed before that lands is held here and typed at the new caret, so "/head⏎Plan" typed at speed
	// still makes a heading that says "Plan".
	let picking: { typed: string; timer: ReturnType<typeof setTimeout> } | null = null
	/** Shift+Tab, as held in `picking.typed` (a tab stands for Tab). */
	const BACK_TAB = "\uE000"
	const flushPicked = () => {
		if (picking === null) {
			return
		}
		const { typed: held, timer } = picking
		picking = null
		clearTimeout(timer)
		// a Tab held with the text (as BACK_TAB or a tab) is pressed again where it falls, in order
		const tab = /[\t\uE000]/u.exec(held)
		const typed = tab === null ? held : held.slice(0, tab.index)
		const rest = tab === null ? "" : held.slice(tab.index + 1)
		const replay = () => {
			if (tab === null) {
				return
			}
			const at =
				isHtmlElement(document.activeElement) && root.contains(document.activeElement)
					? document.activeElement
					: root
			at.dispatchEvent(
				new KeyboardEvent("keydown", {
					key: "Tab",
					shiftKey: tab[0] === BACK_TAB,
					bubbles: true,
					cancelable: true,
				}),
			)
			if (rest !== "") {
				picking = { typed: rest, timer: setTimeout(() => {}, 0) }
				flushPicked()
			}
		}
		// what was typed after picking a table goes in its first cell
		if (cellOf(document.getSelection()?.focusNode ?? null) !== null) {
			if (typed !== "") {
				document.execCommand("insertText", false, typed)
			}
			return replay()
		}
		const at = read()
		// after a picked mention's own space, a space typed out of habit isn't doubled
		const text =
			at !== null && isCollapsed(at) && typed.startsWith(" ") && afterMentionSpace(doc, at.anchor)
				? typed.slice(1)
				: typed
		if (text !== "" && at !== null) {
			apply(insertText(doc, at, text), "typing")
		}
		replay()
	}
	let focused = false
	let tabOut = false
	/**
	 * The blocks a second Escape let go of. Nothing is chosen and there is no caret: typing does
	 * nothing (rather than landing at the page's start), the arrows choose these again, Enter writes
	 * at their end, and Tab leaves the editor.
	 */
	let resting: ReadonlyArray<string> = []
	let pendingMarks: ReadonlyArray<Mark> | null = null
	let frame = 0
	const undo: Array<Snapshot> = []
	/** a card's action was just pressed, with no finger: the change it makes brings the caret to the text */
	let pressedCard = false
	/** the line an address was just pasted on, until the next edit: the page may draw it as a card */
	let pastedLink: string | null = null
	const redo: Array<Snapshot> = []
	let lastKind = ""
	let lastTime = 0
	// whole blocks: the block the gutter is beside, the blocks chosen with Escape, and a drag
	let hovered: string | null = null
	let blockSel: ReadonlyArray<string> = []
	let blockAnchor: string | null = null
	let blockFocus: string | null = null
	let drag: {
		readonly x: number
		readonly y: number
		readonly ids: ReadonlyArray<string>
		readonly shift: boolean
		readonly pointer: number
		/** where the picked-up block's text starts at no nesting */
		readonly base: number
		/** where on the block it was picked up, so the lifted copy stays under the pointer there */
		readonly grab: { readonly x: number; readonly y: number }
		active: boolean
		before: Drop | undefined
		at: { readonly x: number; readonly y: number } | null
	} | null = null
	let layoutFrame = 0
	const dbHeights = new Map<string, number>()
	/** the row element of each run of columns, by its first block */
	const rows = new Map<string, HTMLElement>()
	const wrap = root.parentElement ?? root
	const cleanup: Array<() => void> = []
	// A long page opens with the blocks near the top drawn, and the rest follow a chunk at a time once
	// it shows; a long paste draws its first blocks, the rest follow, and then the caret goes after
	// them. Anything the person does first draws them all, so a key, a press, a copy, a wheel, a finger
	// or the browser's find always meets the whole page in the DOM.
	/** the blocks still to come, by index; any change to the page draws them first */
	let undrawn: { from: number; readonly to: number } | null = null
	/** the caret a long paste puts after its blocks, once they're all drawn */
	let afterDrawn: (() => void) | null = null
	let restTimer: ReturnType<typeof setTimeout> | undefined
	const drewAll = () => {
		const then = afterDrawn
		afterDrawn = null
		then?.()
	}
	const drawRest = () => {
		if (undrawn === null) {
			return
		}
		clearTimeout(restTimer)
		undrawn = null
		draw()
		drewAll()
	}
	/** Draws the blocks to come a chunk at a time, each after the last has been painted. */
	const drawLater = () => {
		restTimer = setTimeout(() => {
			if (undrawn === null) {
				return
			}
			undrawn.from += MORE_BLOCKS
			if (undrawn.from >= undrawn.to) {
				undrawn = null
			}
			draw()
			if (undrawn === null) {
				drewAll()
			} else {
				drawLater()
			}
		}, 0)
	}
	const on = <K extends keyof GlobalEventHandlersEventMap>(
		target: Listened,
		type: K,
		handler: (event: GlobalEventHandlersEventMap[K]) => void,
		options?: AddEventListenerOptions,
	) => {
		const listener = DRAWS_REST.has(type)
			? (event: GlobalEventHandlersEventMap[K]) => {
					drawRest()
					handler(event)
				}
			: handler
		target.addEventListener(type, listener, options)
		cleanup.push(() => target.removeEventListener(type, listener, options))
	}

	/** file blocks the app is still storing */
	let uploadingBlocks: ReadonlyArray<string> = []
	/**
	 * whether the editor shows yet: its blocks take their element ids only then, since a page opened
	 * at a block scrolls to it the moment the id is there, and a hidden one is nowhere
	 */
	let shown = false
	const draw = () => {
		const inCell = cellCaret()
		drawBlocks()
		if (inCell !== null && !inCell.cell.isConnected) {
			focusCell(inCell.block, inCell.row, inCell.column, inCell.offset)
		}
	}
	const drawBlocks = () => {
		const numbers = numbering(doc)
		const hidden = hiddenBlocks(doc)
		const headings = headingsOf(doc)
		byId = new Map(doc.map((b) => [b.id, b]))
		uploadingBlocks = doc.flatMap((b) => (b.embed?.uploading === true ? [b.id] : []))
		const seen = new Set<string>()
		/** `inPlace`: a block drawn again takes its old element's place there, when that's at the top level */
		const element = (block: Block, index: number, inPlace = true) => {
			const key = drawnKey(block, index, numbers, hidden, headings)
			let entry = nodes.get(block.id)
			if (entry === undefined || entry.key !== key || seen.has(block.id)) {
				const old = !inPlace || seen.has(block.id) ? undefined : entry?.el
				entry = {
					el: drawBlock(
						block,
						index === 0,
						numbers.get(block.id),
						hidden.has(block.id),
						headings,
						args.words,
					),
					key,
				}
				nodes.set(block.id, entry)
				if (shown) {
					entry.el.id = blockElementId(block.id)
				}
				// a block drawn again takes its old element's place, so the blocks after it stay where they are
				// rather than each being moved up past the old one
				if (old !== undefined && old.parentNode === root) {
					old.replaceWith(entry.el)
				}
			}
			seen.add(block.id)
			return entry.el
		}
		// a run of blocks in columns sits in a row of column elements; everything else is a child of the root
		const runs = new Map(columnRuns(doc).map((run) => [run.start, run]))
		const usedRows = new Set<string>()
		let before: ChildNode | null = root.firstChild
		for (let index = 0; index < doc.length; index++) {
			if (undrawn !== null && index >= undrawn.from && index < undrawn.to) {
				index = undrawn.to - 1
				continue
			}
			const block = doc[index]
			if (block === undefined) {
				continue
			}
			const run = runs.get(index)
			if (run === undefined) {
				const node = element(block, index)
				// the element expected here was just drawn again in its place
				if (before !== null && before.parentNode === null) {
					before = node
				}
				if (node !== before) {
					root.insertBefore(node, before)
				}
				before = node.nextSibling
				continue
			}
			const key = block.id
			usedRows.add(key)
			let row = rows.get(key)
			if (row === undefined) {
				row = el("div", classOf(blockStyles.columns))
				row.dataset.columns = ""
				rows.set(key, row)
			}
			if (row !== before) {
				root.insertBefore(row, before)
			}
			before = row.nextSibling
			while (row.children.length > run.columns.length) {
				row.lastElementChild?.remove()
			}
			run.columns.forEach((indexes, c) => {
				const had = row.children.item(c)
				let column = isHtmlElement(had) ? had : undefined
				if (column === undefined) {
					column = el("div", classOf(blockStyles.column))
					column.dataset.column = ""
					row.append(column)
				}
				column.dataset.column = String(doc[indexes[0] ?? -1]?.column ?? c)
				let at: ChildNode | null = column.firstChild
				for (const i of indexes) {
					const inColumn = doc[i]
					if (inColumn === undefined) {
						continue
					}
					const node = element(inColumn, i, false)
					if (node !== at) {
						column.insertBefore(node, at)
					}
					at = node.nextSibling
				}
				while (at !== null) {
					const next: ChildNode | null = at.nextSibling
					at.remove()
					at = next
				}
			})
			index = run.end - 1
		}
		// forget removed blocks first, so their elements go too
		for (const id of Array.from(nodes.keys())) {
			if (!seen.has(id)) {
				nodes.delete(id)
			}
		}
		for (const key of Array.from(rows.keys())) {
			if (!usedRows.has(key)) {
				rows.delete(key)
			}
		}
		const current = new Set<Node>([...Array.from(nodes.values(), (e) => e.el), ...rows.values()])
		for (const child of Array.from(root.childNodes)) {
			if (!current.has(child)) {
				child.remove()
			}
		}
		placeholders()
		markSelected()
		placeDatabases()
		paintUploads()
	}

	/** Each uploading file's card shows how far it got, from the app's `uploads`. */
	const paintUploads = () => {
		const byBlock =
			args.uploads.length === 0 ? undefined : new Map(args.uploads.map((u) => [u.block, u]))
		for (const id of uploadingBlocks) {
			const row = nodes.get(id)?.el.querySelector<HTMLElement>("[data-upload]")
			if (row !== null && row !== undefined) {
				paintUpload(row, byBlock?.get(id), args.words)
			}
		}
	}

	// ---- whole blocks ----

	const visibleBlocks = () =>
		doc.flatMap((block) => {
			const node = nodes.get(block.id)?.el
			return node !== undefined && node.isConnected && node.offsetParent !== null
				? [{ block, el: node }]
				: []
		})

	const markSelected = () => {
		const chosen = new Set(blockSel)
		for (const [id, entry] of nodes) {
			if (chosen.has(id)) {
				entry.el.dataset.selected = ""
			} else {
				delete entry.el.dataset.selected
			}
		}
		// whole blocks chosen: no caret blinks in the text
		if (blockSel.length > 0) {
			root.style.setProperty("caret-color", "transparent")
		} else {
			root.style.removeProperty("caret-color")
		}
	}

	const gutter = () => (args.handles ? document.getElementById(args.gutterId) : null)
	const showGutter = (show: boolean) => {
		const g = gutter()
		if (g === null) {
			return
		}
		if (show) {
			g.dataset.visible = ""
		} else {
			delete g.dataset.visible
		}
	}
	const gutterBusy = () => {
		const g = gutter()
		return (
			g !== null &&
			(g.contains(document.activeElement) || g.querySelector("[data-popup-open]") !== null)
		)
	}

	let roomBeside = true
	/** Puts the gutter beside the hovered block's first line. */
	const placeGutter = () => {
		const g = gutter()
		if (g === null) {
			return
		}
		const entry = hovered === null ? undefined : nodes.get(hovered)
		if (entry === undefined || !entry.el.isConnected || entry.el.offsetParent === null) {
			if (!gutterBusy()) {
				showGutter(false)
			}
			return
		}
		const origin = wrap.getBoundingClientRect()
		const box = entry.el.getBoundingClientRect()
		const middle = firstLineMiddle(entry.el, box)
		g.style.setProperty("top", `${Math.round(middle - origin.top - g.offsetHeight / 2)}px`)
		const { inside, left: outside } = gutterPlace(box, g.offsetWidth, clipLeft(wrap))
		g.toggleAttribute("data-inside", inside)
		// the block menu opens left of the handle where the page has room for it, so it covers neither
		// the block's line nor the page above; on a narrow page, below
		const room = !inside && outside >= BLOCK_MENU_ROOM
		if (room !== roomBeside) {
			roomBeside = room
			report({ _tag: "PlacedGutter", roomBeside: room })
		}
		g.style.setProperty(
			"left",
			`${Math.round((inside ? box.right - g.offsetWidth : outside) - origin.left)}px`,
		)
	}

	const setHovered = (id: string | null) => {
		if (id !== null && id !== hovered) {
			hovered = id
			report({ _tag: "Hovered", block: id })
		}
		placeGutter()
	}

	/**
	 * The block level with `y`. Side by side in columns, the one whose column `x` is in, or whose
	 * gutter it's in: a column's handles sit in the gap left of it, so the way to them stays its own.
	 */
	const blockAt = (y: number, x?: number) => {
		const level: Array<{ readonly id: string; readonly left: number; readonly right: number }> = []
		let nearest = Infinity
		for (const { block, el: node } of visibleBlocks()) {
			const r = node.getBoundingClientRect()
			const distance = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
			if (distance > nearest) {
				continue
			}
			if (distance < nearest) {
				level.length = 0
			}
			nearest = distance
			const box =
				block.column === undefined ? r : (node.parentElement?.getBoundingClientRect() ?? r)
			level.push({ id: block.id, left: box.left, right: box.right })
		}
		if (x === undefined || level.length < 2) {
			return level[0]?.id ?? null
		}
		const within = level.find((c) => x >= c.left && x <= c.right)
		const ahead = level
			.filter((c) => c.left > x && c.left - x <= 64)
			.sort((a, b) => a.left - b.left)[0]
		return (within ?? ahead ?? level[0])?.id ?? null
	}

	const selectBlocks = (
		ids: ReadonlyArray<string>,
		anchor: string | null,
		focus: string | null = anchor,
	) => {
		resting = []
		blockSel = ids
		blockAnchor = anchor
		blockFocus = focus
		markSelected()
		report({ _tag: "SelectedBlocks", blocks: ids })
		if (focus !== null) {
			setHovered(focus)
			showGutter(true)
			nodes.get(focus)?.el.scrollIntoView({ block: "nearest" })
		}
	}
	const clearBlocks = () => {
		if (blockSel.length === 0) {
			return
		}
		blockSel = []
		blockAnchor = null
		blockFocus = null
		markSelected()
		report({ _tag: "SelectedBlocks", blocks: [] })
	}
	/** The visible blocks from `a` to `b`, in order. */
	const blocksBetween = (a: string, b: string) => {
		const ids = visibleBlocks().map((v) => v.block.id)
		const i = ids.indexOf(a)
		const j = ids.indexOf(b)
		if (i < 0 || j < 0) {
			return [b]
		}
		return ids.slice(Math.min(i, j), Math.max(i, j) + 1)
	}
	const caretAtEnd = (id: string) => {
		const block = byId.get(id)
		if (block === undefined) {
			return
		}
		root.focus({ preventScroll: true })
		const offset = isTextBlock(block) ? contentLength(block.content) : 0
		write({ anchor: { block: id, offset }, focus: { block: id, offset } })
	}

	/**
	 * Where a caret kept across a replacement goes: where it was, unless its line became a block that
	 * holds no text (an upload that turned the line into a file card), when it goes to the start of the
	 * next line that does, or the end of the one before.
	 */
	const caretBeside = (keep: Range): Range => {
		const block = byId.get(keep.anchor.block)
		if (!isCollapsed(keep) || block === undefined || isTextBlock(block)) {
			return keep
		}
		const at = doc.findIndex((b) => b.id === block.id)
		const after = doc.slice(at + 1).find(isTextBlock)
		if (after !== undefined) {
			return { anchor: { block: after.id, offset: 0 }, focus: { block: after.id, offset: 0 } }
		}
		const before = doc.slice(0, at).findLast(isTextBlock)
		if (before === undefined) {
			return keep
		}
		const offset = contentLength(before.content)
		return { anchor: { block: before.id, offset }, focus: { block: before.id, offset } }
	}

	/** Moves blocks to a new document, keeping the caret or the chosen blocks. */
	const rearrange = (next: ReadonlyArray<Block>, kind: string) => {
		if (next === doc) {
			return
		}
		const sel = blockSel.length === 0 ? (selection ?? read()) : null
		record(kind)
		doc = ensureLine(next)
		draw()
		if (sel !== null) {
			write(sel)
		}
		emit()
		follow()
		const first = blockSel[0] ?? sel?.focus.block
		if (first !== undefined) {
			nodes.get(first)?.el.scrollIntoView({ block: "nearest" })
		}
	}

	const blockMenuTrigger = () =>
		gutter()?.querySelector<HTMLElement>("[data-block-handle] button") ?? null
	/** Opens the block menu from its handle, as a press on it would. */
	const openBlockMenu = (id: string) => {
		setHovered(id)
		showGutter(true)
		// at once, so a key pressed right after reaches the menu rather than the text
		const trigger = blockMenuTrigger()
		if (trigger === null) {
			return
		}
		trigger.focus({ preventScroll: true })
		trigger.click()
		// then into the menu, on its first item, as opening it from the keyboard would
		let frames = 0
		const land = () => {
			const item =
				gutter()?.querySelector<HTMLElement>(
					'[data-menu-popup] input, [role="menu"] [role^="menuitem"]',
				) ?? null
			if (item === null) {
				if (frames++ < 30) {
					requestAnimationFrame(land)
				}
				return
			}
			if (document.activeElement === trigger) {
				item.focus()
			}
		}
		requestAnimationFrame(land)
	}

	// ---- database views, comment bubbles: the app's elements, placed over and beside the blocks ----

	const placeDatabases = () => {
		const layer = document.getElementById(args.databasesId)
		if (layer === null) {
			return
		}
		const overlays = Array.from(layer.querySelectorAll<HTMLElement>("[data-database-for]"))
		// no views to place: don't make the browser lay out the page now
		if (overlays.length === 0) {
			return
		}
		const origin = wrap.getBoundingClientRect()
		for (const overlay of overlays) {
			const id = overlay.dataset.databaseFor ?? ""
			const holder = nodes.get(id)?.el
			if (holder === undefined || !holder.isConnected || holder.offsetParent === null) {
				overlay.style.setProperty("display", "none")
				continue
			}
			overlay.style.removeProperty("display")
			if (!watched.has(overlay)) {
				watched.add(overlay)
				resize.observe(overlay)
			}
			const height = overlay.offsetHeight
			if (height > 0) {
				dbHeights.set(id, height)
			}
			const want = `${dbHeights.get(id) ?? 120}px`
			if (holder.style.height !== want) {
				holder.style.setProperty("height", want)
			}
			const box = holder.getBoundingClientRect()
			overlay.style.setProperty("position", "absolute")
			overlay.style.setProperty("top", `${Math.round(box.top - origin.top)}px`)
			overlay.style.setProperty("left", `${Math.round(box.left - origin.left)}px`)
			overlay.style.setProperty("width", `${Math.round(box.width)}px`)
		}
	}

	const commentRects = (range: Range) => {
		const r = domRange(range)
		return r === null ? [] : Array.from(r.getClientRects()).filter((rect) => rect.width > 1)
	}

	const placeBubbles = () => {
		const box = document.getElementById(args.bubblesId)
		if (box === null || getComputedStyle(box).display === "none") {
			return
		}
		// the bubbles keep clear of whatever ends the page beside them (a panel, the window): close to
		// the text when the margin is narrow, never against its far edge
		const host = box.offsetParent?.getBoundingClientRect()
		if (host !== undefined) {
			const rtl = getComputedStyle(box).direction === "rtl"
			const margin = rtl ? host.left - clipLeft(box) : clipRight(box) - host.right
			const widest = Math.max(
				0,
				...Array.from(
					box.querySelectorAll<HTMLElement>("[data-comment-bubble]"),
					(b) => b.offsetWidth,
				),
			)
			const gap = Math.max(BUBBLE_ROOM / 3, Math.min(BUBBLE_GAP, margin - widest - BUBBLE_ROOM))
			box.style.setProperty("inset-inline-start", `calc(100% + ${Math.round(gap)}px)`)
		}
		const origin = box.getBoundingClientRect()
		let floor = Number.NEGATIVE_INFINITY
		const placed = Array.from(box.querySelectorAll<HTMLElement>("[data-comment-bubble]"))
			.map((bubble) => {
				const comment = args.comments.find((c) => c.id === bubble.dataset.commentBubble)
				const first = comment === undefined ? undefined : commentRects(comment.range)[0]
				return {
					bubble,
					top: first === undefined ? null : first.top - origin.top + (first.height - 24) / 2,
				}
			})
			.sort((a, b) => (a.top ?? 0) - (b.top ?? 0))
		for (const { bubble, top } of placed) {
			if (top === null) {
				bubble.style.setProperty("visibility", "hidden")
				continue
			}
			// bubbles never overlap: one below another when their lines are close
			const at = Math.max(top, floor + 4)
			floor = at + bubble.offsetHeight
			bubble.style.removeProperty("visibility")
			bubble.style.setProperty("top", `${Math.round(at)}px`)
		}
	}

	const relayout = () => {
		if (layoutFrame !== 0) {
			return
		}
		layoutFrame = requestAnimationFrame(() => {
			layoutFrame = 0
			placeDatabases()
			placeGutter()
			highlight()
			placeBubbles()
		})
	}
	const watched = new WeakSet<Element>()
	const resize = new ResizeObserver(() => relayout())
	resize.observe(root)
	cleanup.push(() => resize.disconnect())
	// a database view that arrives takes its place in the same frame: a frame late, the page would jump
	const added = new MutationObserver((records) => {
		const layer = document.getElementById(args.databasesId)
		if (layer !== null && records.some((r) => layer.contains(r.target))) {
			placeDatabases()
		}
		relayout()
	})
	const watchLayer = () => {
		const layer = document.getElementById(args.databasesId)
		if (layer !== null) {
			added.observe(layer, { childList: true, subtree: true })
		}
		const bubbles = document.getElementById(args.bubblesId)
		if (bubbles !== null) {
			added.observe(bubbles, { childList: true, subtree: true })
		}
	}
	cleanup.push(() => added.disconnect())

	const containerOf = (id: string) =>
		nodes.get(id)?.el.querySelector<HTMLElement>("[data-text]") ?? null

	/** The root, or a column: the elements whose children are blocks. */
	const holdsBlocks = (node: Node | null) =>
		node === root ||
		(node !== null &&
			isElement(node) &&
			node.dataset.column !== undefined &&
			node.parentElement?.parentNode === root)

	const blockElementOf = (node: Node): HTMLElement | null => {
		let at: Node | null = node
		while (at !== null && at !== root && !holdsBlocks(at.parentNode)) {
			at = at.parentNode
		}
		return at !== null && at !== root && isElement(at) && at.dataset.block !== undefined ? at : null
	}

	/** The block elements in document order, the ones inside columns included, and anything else there. */
	const blockChildren = (): ReadonlyArray<ChildNode> => {
		// plain loops: this runs on every key, over every block of a long page
		const out: Array<ChildNode> = []
		const rowElements = new Set<Node>(rows.values())
		for (let child = root.firstChild; child !== null; child = child.nextSibling) {
			if (!rowElements.has(child)) {
				out.push(child)
				continue
			}
			for (let column = child.firstChild; column !== null; column = column.nextSibling) {
				for (let node = column.firstChild; node !== null; node = node.nextSibling) {
					out.push(node)
				}
			}
		}
		return out
	}

	const toPoint = (node: Node | null, offset: number) => {
		if (node === null || !root.contains(node)) {
			return null
		}
		if (
			node === root ||
			(isElement(node) &&
				(node.dataset.columns !== undefined || node.dataset.column !== undefined) &&
				node.dataset.block === undefined)
		) {
			// between blocks (or columns): the block there, at its start, or the last one at its end
			const end = offset >= node.childNodes.length
			let child: Node | undefined = node.childNodes[Math.min(offset, node.childNodes.length - 1)]
			while (
				child !== undefined &&
				isElement(child) &&
				child.dataset.block === undefined &&
				(child.dataset.column !== undefined || child.dataset.columns !== undefined)
			) {
				child = (end ? child.lastChild : child.firstChild) ?? undefined
			}
			const id = child !== undefined && isElement(child) ? child.dataset.block : undefined
			if (id === undefined) {
				return null
			}
			const block = byId.get(id)
			return { block: id, offset: end && block !== undefined ? contentLength(block.content) : 0 }
		}
		const blockEl = blockElementOf(node)
		const id = blockEl?.dataset.block
		const block = id === undefined ? undefined : byId.get(id)
		if (blockEl === null || id === undefined || block === undefined) {
			return null
		}
		if (!isTextBlock(block)) {
			return { block: id, offset: 0 }
		}
		const container = blockEl.querySelector<HTMLElement>("[data-text]")
		if (container === null) {
			return { block: id, offset: 0 }
		}
		if (container.contains(node)) {
			return { block: id, offset: offsetInContainer(container, node, offset) }
		}
		// in a marker, or beside the text: before it or after it
		const after =
			node === blockEl
				? offset > Array.prototype.indexOf.call(blockEl.childNodes, container)
				: precedes(container, node)
		return { block: id, offset: after ? contentLength(block.content) : 0 }
	}

	const read = (): Range | null => {
		const sel = document.getSelection()
		if (sel === null || sel.rangeCount === 0) {
			return null
		}
		// a table's cells keep their own caret (see "tables" below)
		if (cellOf(sel.anchorNode) !== null || cellOf(sel.focusNode) !== null) {
			return null
		}
		const anchor = toPoint(sel.anchorNode, sel.anchorOffset)
		const focus = toPoint(sel.focusNode, sel.focusOffset)
		return anchor === null || focus === null ? null : { anchor, focus }
	}

	const domPoint = (point: Range["anchor"]): readonly [Node, number] | null => {
		const entry = nodes.get(point.block)
		const block = byId.get(point.block)
		if (entry === undefined || block === undefined) {
			return null
		}
		if (!isTextBlock(block)) {
			const parent = entry.el.parentNode ?? root
			return [parent, Array.prototype.indexOf.call(parent.childNodes, entry.el)]
		}
		const container = containerOf(point.block)
		if (container === null) {
			return null
		}
		return domPointIn(container, Math.max(0, Math.min(point.offset, contentLength(block.content))))
	}

	const domRange = (range: Range) => {
		const { from, to } = ordered(doc, range)
		const a = domPoint(from)
		const b = domPoint(to)
		if (a === null || b === null) {
			return null
		}
		const r = document.createRange()
		r.setStart(a[0], a[1])
		r.setEnd(b[0], b[1])
		return r
	}

	const write = (range: Range) => {
		// the caret in a table goes to the cell it was last in, or its first
		const table = isCollapsed(range) ? byId.get(range.focus.block) : undefined
		if (table?.type === "table") {
			const at = lastCell?.block === table.id ? lastCell : { row: 0, column: 0 }
			focusCell(table.id, at.row, at.column)
			selection = range
			return
		}
		const sel = document.getSelection()
		const a = domPoint(range.anchor)
		const f = domPoint(range.focus)
		if (sel === null || a === null || f === null) {
			return
		}
		sel.setBaseAndExtent(a[0], a[1], f[0], f[1])
		selection = range
	}

	/** the blocks given a placeholder last time */
	let withPlaceholder = new Set<string>()
	const placeholders = () => {
		const only = doc.length === 1 ? doc[0] : undefined
		const empty =
			only !== undefined && only.type === "paragraph" && contentLength(only.content) === 0
		const caret =
			focused && selection !== null && isCollapsed(selection) ? selection.anchor.block : null
		// this runs whenever the caret moves: only empty blocks get a placeholder, so only they and the
		// ones that had one are looked at, never every block of a long page
		const wanted = new Map<string, string>()
		for (const [id] of nodes) {
			const block = byId.get(id)
			if (block === undefined || contentLength(block.content) !== 0) {
				continue
			}
			// a page's empty body is quiet until the caret is in it; a field's (a comment box) always says what goes there
			const text = empty
				? !args.handles || id === caret
					? args.emptyPlaceholder
					: undefined
				: block.type === "paragraph"
					? id === caret
						? args.placeholder
						: undefined
					: block.type === "image"
						? id === caret && block.image !== undefined
							? "Add a caption"
							: undefined
						: typePlaceholder[block.type]
			if (text !== undefined && text !== "") {
				wanted.set(id, text)
			}
		}
		for (const id of withPlaceholder) {
			if (wanted.has(id)) {
				continue
			}
			const container = containerOf(id)
			if (container !== null) {
				delete container.dataset.placeholder
			}
		}
		for (const [id, text] of wanted) {
			const container = containerOf(id)
			if (container !== null && container.dataset.placeholder !== text) {
				container.dataset.placeholder = text
			}
		}
		withPlaceholder = new Set(wanted.keys())
	}

	// when the key that makes the edit was pressed: a busy page handles keys late, and typing that
	// came in one run stays one undo step however long the page took to get to it. A key event
	// carries the time the key came in; the edit it causes carries only when the page got to it.
	let keyAt: number | null = null
	let pressedAt: number | null = null
	const record = (kind: string) => {
		const now = keyAt ?? performance.now()
		if (kind === lastKind && (kind === "typing" || kind === "deleting") && now - lastTime < 1200) {
			lastTime = now
			return
		}
		undo.push({ blocks: doc, selection })
		if (undo.length > 300) {
			undo.shift()
		}
		redo.length = 0
		pastedLink = null
		lastKind = kind
		lastTime = now
	}

	const emit = () => {
		const change = revision === undefined ? undefined : { session, revision, sequence: ++sequence }
		if (revision === undefined) {
			echoes.push(JSON.stringify(doc))
			if (echoes.length > 100) {
				echoes.shift()
			}
		}
		report({ _tag: "Edited", blocks: doc, selection, change })
	}

	const apply = (edit: Edit, kind: string, moveCaret = true) => {
		record(kind)
		doc = ensureLine(settleColumns(doc, edit.blocks))
		// a paste of thousands of blocks draws a chunk at a time, and the caret goes after them once all
		// are drawn: placing it at once would lay out every one in a single long task
		const fresh = kind === "paste" && undrawn === null ? newRun() : null
		const chunked = fresh !== null && fresh.to - fresh.from > MORE_BLOCKS
		if (chunked) {
			undrawn = { from: fresh.from + MORE_BLOCKS, to: fresh.to }
		}
		draw()
		const caret = { anchor: edit.caret, focus: edit.caret }
		if (moveCaret && !chunked) {
			write(caret)
		}
		// the page hears where the caret is going with the edit
		if (moveCaret && chunked) {
			selection = caret
		}
		pendingMarks = null
		emit()
		if (!chunked) {
			follow()
			if (moveCaret) {
				reveal()
			}
			return
		}
		// what sits beside the blocks follows them, once they're all there
		afterDrawn = () => {
			if (moveCaret) {
				write(caret)
			}
			follow()
			if (moveCaret) {
				reveal()
			}
		}
		drawLater()
	}

	/** Where the blocks not drawn yet start and end in the page: the run a paste added. */
	const newRun = () => {
		let from = -1
		let to = -1
		for (let i = 0; i < doc.length; i++) {
			const block = doc[i]
			if (block === undefined || nodes.has(block.id)) {
				continue
			}
			if (from === -1) {
				from = i
			}
			to = i + 1
		}
		return from === -1 ? null : { from, to }
	}

	/**
	 * Scrolls the caret into view, with room to spare, after the editor itself moved it: the browser
	 * does this for what it types, not for a caret placed by script (Enter, paste, undo).
	 */
	const reveal = () => {
		if (document.activeElement !== root) {
			return
		}
		const rect = caretRect(selection)
		if (rect === null) {
			return
		}
		const box = scroller()
		const area = box?.getBoundingClientRect()
		const top = Math.max(area?.top ?? 0, 0)
		const bottom = Math.min(area?.bottom ?? innerHeight, innerHeight)
		const room = Math.min(48, (bottom - top) / 4)
		const by =
			rect.bottom > bottom - room
				? rect.bottom - (bottom - room)
				: rect.top < top + room
					? rect.top - (top + room)
					: 0
		if (by === 0) {
			return
		}
		if (box === null) {
			scrollBy(0, by)
		} else {
			box.scrollTop += by
		}
	}

	/**
	 * Pictures become image blocks after `at` (or fill it, when it's an image block with no picture
	 * yet), and other files become file cards, in the order they came, each shown at once from a local
	 * preview; the app stores each and sends back its address. `images`: only pictures, for an image
	 * block's own picker.
	 */
	const addFiles = (files: ReadonlyArray<File>, at: string, images = false) => {
		const taken = images ? files.filter((file) => file.type.startsWith("image/")) : files
		if (taken.length === 0) {
			return false
		}
		let blocks = doc
		let after = at
		const added: Array<{ readonly block: string; readonly file: File; readonly preview: string }> =
			[]
		for (const file of taken) {
			const preview = URL.createObjectURL(file)
			if (file.type.startsWith("image/")) {
				const image = { src: preview, uploading: true }
				const target = blocks.find((b) => b.id === after)
				if (target?.type === "image" && target.image === undefined) {
					blocks = blocks.map((b) => (b.id === target.id ? { ...b, image } : b))
				} else {
					const edit = insertImage(blocks, after, image)
					blocks = edit.blocks
					after = edit.caret.block
				}
			} else {
				const edit = insertEmbed(blocks, after, fileEmbed(file, preview))
				blocks = edit.blocks
				// the card sits just before the line the caret goes to
				after = blocks[blocks.findIndex((b) => b.id === edit.caret.block) - 1]?.id ?? after
			}
			added.push({ block: after, file, preview })
		}
		// the caret goes on below the files, not into a caption
		apply(lineAfter(blocks, after), "paste")
		for (const { block, file, preview } of added) {
			report({
				_tag: "AddedFile",
				block,
				file: { name: file.name, size: file.size, type: file.type, preview },
			})
		}
		return true
	}

	/** Opens the system's picker; what is picked goes on the line `at`, or at the end if it went meanwhile. */
	const pickFor = (at: string, accept: string | null) => {
		const input = el("input")
		input.type = "file"
		input.multiple = true
		input.accept = accept ?? ""
		input.hidden = true
		// in the page, not only in memory: some browsers open no picker, or say nothing of it, otherwise
		document.body.append(input)
		const done = () => input.remove()
		input.addEventListener("cancel", done, { once: true })
		input.addEventListener(
			"change",
			() => {
				const line = byId.has(at) ? at : doc.at(-1)?.id
				if (line !== undefined) {
					addFiles(Array.from(input.files ?? []), line)
				}
				done()
			},
			{ once: true },
		)
		cleanup.push(done)
		input.click()
	}

	const restore = (from: Array<Snapshot>, to: Array<Snapshot>) => {
		const snapshot = from.pop()
		if (snapshot === undefined) {
			return
		}
		to.push({ blocks: doc, selection })
		const was = doc
		doc = snapshot.blocks
		const inCell = cellOf(document.activeElement) !== null ? lastCell : null
		draw()
		// the caret goes to the change, never to the top of the page
		const caret = caretAtChange(was, doc, snapshot.selection)
		if (caret !== null) {
			write(caret)
		}
		// undone in a table whose cell went: the caret stays in the table, in the nearest cell
		const table = inCell === null ? undefined : byId.get(inCell.block)
		if (inCell !== null && table?.type === "table" && cellOf(document.activeElement) === null) {
			const rows = tableRows(table)
			focusCell(
				inCell.block,
				Math.min(inCell.row, rows.length - 1),
				Math.min(inCell.column, (rows[0]?.length ?? 0) - 1),
				"end",
			)
		}
		lastKind = "history"
		emit()
		follow()
		reveal()
		// whole blocks chosen before belong to the page as it was; the handles go to the block now under the pointer
		clearBlocks()
		followPointer()
	}

	// ---- triggers (slash menu, mentions) ----

	const setTrigger = (next: Trigger | null) => {
		if (JSON.stringify(next) === JSON.stringify(trigger)) {
			return
		}
		trigger = next
		report({ _tag: "Triggered", trigger })
	}

	const followTrigger = () => {
		if (trigger === null) {
			return
		}
		const block = byId.get(trigger.block)
		const sel = selection
		if (
			block === undefined ||
			sel === null ||
			!isCollapsed(sel) ||
			sel.anchor.block !== trigger.block
		) {
			return setTrigger(null)
		}
		const text = offsetText(block.content)
		const caret = sel.anchor.offset
		// how a pasted address shows is asked while the caret is at its end; typing on keeps the link
		if (trigger.kind === "link") {
			return pageOnLine(block) === undefined || caret !== text.length ? setTrigger(null) : undefined
		}
		const mark = trigger.kind === "slash" ? "/" : trigger.kind === "mention" ? "@" : "["
		if (text[trigger.from] !== mark || caret <= trigger.from) {
			return setTrigger(null)
		}
		if (trigger.kind === "page" && text[trigger.from - 1] !== "[") {
			return setTrigger(null)
		}
		const query = text.slice(trigger.from + 1, caret)
		if (
			query.includes("\n") ||
			query.includes(MENTION_CHAR) ||
			query.length > 40 ||
			/^\s|\s{2}/u.test(query)
		) {
			return setTrigger(null)
		}
		setTrigger({ ...trigger, query })
	}

	const maybeOpen = (data: string) => {
		const sel = selection
		if (sel === null || !isCollapsed(sel)) {
			return
		}
		const block = byId.get(sel.anchor.block)
		if (block === undefined || block.type === "code" || !isTextBlock(block)) {
			return
		}
		const text = offsetText(block.content)
		const from = sel.anchor.offset - 1
		// `[[` opens the page menu: the first `[` follows a space or starts the line
		if (data === "[" && args.mentions && text[from - 1] === "[") {
			const before = text[from - 2]
			if (before === undefined || /\s/u.test(before)) {
				setTrigger({ kind: "page", block: block.id, from, query: "" })
			}
			return
		}
		const kind =
			data === "/" && args.slash ? "slash" : data === "@" && args.mentions ? "mention" : null
		if (kind === null) {
			return
		}
		const before = text[from - 1]
		if (before !== undefined && !/\s/u.test(before)) {
			return
		}
		setTrigger({ kind, block: block.id, from, query: "" })
	}

	// ---- floating parts ----

	const caretRect = (range: Range | null) => {
		if (range === null) {
			return null
		}
		const r = domRange(range)
		if (r === null) {
			return null
		}
		const rects = r.getClientRects()
		const box = Array.from(rects).at(-1) ?? r.getBoundingClientRect()
		if (box.width === 0 && box.height === 0) {
			const container = containerOf(range.focus.block)
			return container?.getBoundingClientRect() ?? null
		}
		return box
	}

	// a part above or below the text it's for, kept 8px inside the window; `stretch` spans the editor
	const position = (
		node: HTMLElement,
		rect: DOMRect,
		side: "above" | "below",
		stretch: boolean,
	) => {
		const box = root.getBoundingClientRect()
		const anchor = stretch
			? { x: box.left, y: rect.top, width: box.width, height: rect.height }
			: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
		const seen = seenNow()
		const viewport = { x: 0, y: seen.top, width: innerWidth, height: seen.bottom - seen.top }
		const at = Positioning.place({
			anchor,
			popup: { width: stretch ? box.width : node.offsetWidth, height: node.offsetHeight },
			arrow: null,
			boundary: viewport,
			anchorClip: viewport,
			rtl: false,
			options: Positioning.resolveOptions(
				{
					align: "start",
					sideOffset: side === "above" ? 8 : 6,
					collisionPadding: 8,
					collisionAvoidance: { side: "flip", align: "shift", fallbackAxisSide: "none" },
				},
				{ side: side === "above" ? "top" : "bottom" },
			),
		})
		node.style.setProperty("position", "fixed")
		node.style.setProperty("inset", "auto")
		node.style.setProperty("margin", "0")
		node.style.setProperty("top", `${Math.round(at.y)}px`)
		node.style.setProperty("left", `${Math.round(at.x)}px`)
		if (stretch) {
			node.style.setProperty("width", `${Math.round(box.width)}px`)
		}
	}

	const place = () => {
		const menu = openPart(args.menuId)
		if (menu !== null) {
			const rect = caretRect(selection)
			if (rect !== null) {
				menu.style.setProperty(varName(menuFit.room), `${menuRoom(rect, seenNow())}px`)
				position(menu, rect, "below", false)
			}
		}
		const toolbar = openPart(args.toolbarId)
		// the link form is placed by the words being linked, held while focus is in the form
		const words = args.linking === true ? (args.held ?? selection) : selection
		if (toolbar !== null && words !== null) {
			// a caret in a link gets the link's card below it; a selection gets the link form below it, and
			// the toolbar on the side `toolbarSide` says: below, unless the editor's own margin holds it
			// a press in the text hid it (see "pointerdown"): it shows again where it is placed, for a
			// selection or a link's card; a caret that is in no link is about to close it
			if (!isCollapsed(words) || args.linking === true || linkAt(doc, words.focus) !== undefined) {
				toolbar.style.removeProperty("visibility")
			}
			if (isCollapsed(words)) {
				const rect = caretRect(words)
				if (rect !== null) {
					position(toolbar, rect, "below", false)
				}
			} else {
				const range = domRange(words)
				const rect = range?.getBoundingClientRect()
				if (range !== null && range !== undefined && rect !== undefined) {
					const first = visibleBlocks()[0]
					const side =
						args.linking === true
							? "below"
							: toolbarSide({
									lines: Array.from(range.getClientRects()).filter((r) => r.height > 0),
									textTop: (first === undefined
										? root
										: (containerOf(first.block.id) ?? first.el)
									).getBoundingClientRect().top,
									editorTop: root.getBoundingClientRect().top,
									height: toolbar.offsetHeight,
									screenBottom: seenNow().bottom,
									screenTop: seenNow().top,
								})
					position(toolbar, rect, side, false)
				}
			}
		}
		const aside = openPart(args.asideId)
		const anchor = args.held ?? selection
		if (aside !== null && anchor !== null) {
			const r = domRange(anchor)
			const rects = r?.getClientRects()
			const last =
				(rects === undefined ? undefined : Array.from(rects).at(-1)) ?? r?.getBoundingClientRect()
			if (last !== undefined) {
				position(aside, last, "below", true)
			}
		}
	}

	const highlight = () => {
		const layer = document.getElementById(args.layerId)
		if (layer === null) {
			return
		}
		const range = args.held === null ? null : domRange(args.held)
		const held = range === null ? [] : Array.from(range.getClientRects()).filter((r) => r.width > 1)
		const marks = [
			...args.comments.flatMap((c) =>
				commentRects(c.range).map((rect) => ({
					rect,
					look: classOf(styles.comment, c.active && styles.commentActive),
				})),
			),
			...held.map((rect) => ({ rect, look: classOf(styles.held) })),
			...(args.found ?? []).flatMap((place) =>
				commentRects(place.range).map((rect) => ({
					rect,
					look: classOf(styles.found, place.current && styles.foundCurrent),
				})),
			),
			...(args.carets ?? []).flatMap((caret) => {
				const at = domRange({
					anchor: caret.range.focus,
					focus: caret.range.focus,
				})?.getBoundingClientRect()
				return [
					...commentRects(caret.range).map((rect) => ({
						rect,
						look: classOf(styles.caretWash),
						paint: caret.color,
					})),
					// a bar two pixels wide where they are; nothing when that place is not on the page
					...(at === undefined || at.height === 0
						? []
						: [
								{
									rect: new DOMRect(at.left - 1, at.top, 2, at.height),
									look: classOf(styles.caretBar),
									paint: caret.color,
									name: caret.name,
								},
							]),
				]
			}),
		] as ReadonlyArray<{
			readonly rect: DOMRect
			readonly look: string
			readonly paint?: string
			readonly name?: string
		}>
		const origin = layer.getBoundingClientRect()
		while (layer.childElementCount > marks.length) {
			layer.lastElementChild?.remove()
		}
		marks.forEach(({ rect, look, paint, name }, i) => {
			const had = layer.children.item(i)
			let mark = isHtmlElement(had) ? had : undefined
			if (mark === undefined) {
				mark = el("div")
				layer.append(mark)
			}
			if (mark.className !== look) {
				mark.className = look
			}
			if (paint === undefined) {
				mark.style.removeProperty("background-color")
			} else {
				mark.style.setProperty("background-color", paint)
			}
			if (name === undefined) {
				delete mark.dataset.name
			} else {
				mark.dataset.name = name
			}
			mark.style.setProperty("top", `${rect.top - origin.top}px`)
			mark.style.setProperty("left", `${rect.left - origin.left}px`)
			mark.style.setProperty("width", `${rect.width}px`)
			mark.style.setProperty("height", `${rect.height}px`)
		})
	}

	const follow = () => {
		followTrigger()
		placeholders()
		place()
		highlight()
		relayout()
	}

	// ---- reading what the browser typed ----

	const readAll = (): ReadonlyArray<Block> => {
		const out: Array<Block> = []
		const used = new Set<string>()
		let loose: Array<Inline> = []
		let looseColumn: number | undefined
		const flushLoose = () => {
			if (loose.length > 0) {
				out.push({
					id: newBlockId(),
					type: "paragraph",
					content: loose,
					...(looseColumn === undefined ? {} : { column: looseColumn }),
				})
			}
			loose = []
		}
		// a row of columns holds its blocks one column after another
		const children = Array.from(root.childNodes).flatMap(
			(child): ReadonlyArray<readonly [ChildNode, number | undefined]> =>
				isElement(child) && child.dataset.columns !== undefined
					? Array.from(child.childNodes).flatMap((column) => {
							const at = isElement(column) ? Number(column.dataset.column) : Number.NaN
							return Array.from(
								column.childNodes,
								(node) => [node, Number.isNaN(at) ? undefined : at] as const,
							)
						})
					: [[child, undefined] as const],
		)
		for (const [child, column] of children) {
			if (column !== looseColumn) {
				flushLoose()
			}
			looseColumn = column
			if (isText(child)) {
				if (child.data !== "") {
					loose.push({ text: child.data })
				}
				continue
			}
			if (!isElement(child)) {
				continue
			}
			const id = child.dataset.block
			const known = id === undefined ? undefined : byId.get(id)
			if (known === undefined) {
				const span = el("span")
				span.append(...Array.from(child.childNodes).map((n) => n.cloneNode(true)))
				loose.push(...readInline(span))
				continue
			}
			flushLoose()
			const fresh = used.has(known.id) ? newBlockId() : known.id
			used.add(fresh)
			if (!isTextBlock(known)) {
				out.push({ ...known, id: fresh })
				continue
			}
			adopt(child)
			const container = child.querySelector<HTMLElement>("[data-text]")
			out.push({ ...known, id: fresh, content: container === null ? [] : readInline(container) })
		}
		flushLoose()
		return out
	}

	const sync = (inputType: string, data: string | null) => {
		const before = doc
		const placed = blockChildren()
		const drawn = new Set<Node>()
		for (const entry of nodes.values()) {
			drawn.add(entry.el)
		}
		const structural =
			placed.length !== nodes.size ||
			placed.some((child) => !drawn.has(child)) ||
			Array.from(root.childNodes).some(
				(child) =>
					isElement(child) &&
					child.dataset.columns !== undefined &&
					!Array.from(rows.values()).includes(child),
			)
		if (structural) {
			doc = ensureLine(readAll())
		} else {
			const sel = document.getSelection()
			const touched = new Set<string>()
			for (const node of [sel?.anchorNode, sel?.focusNode]) {
				const blockEl = node === null || node === undefined ? null : blockElementOf(node)
				if (blockEl?.dataset.block !== undefined) {
					touched.add(blockEl.dataset.block)
				}
			}
			if (touched.size === 0) {
				doc = ensureLine(readAll())
			} else {
				doc = doc.map((block) => {
					if (!touched.has(block.id) || !isTextBlock(block)) {
						return block
					}
					const blockEl = nodes.get(block.id)?.el
					if (blockEl === undefined) {
						return block
					}
					adopt(blockEl)
					const container = containerOf(block.id)
					if (container === null) {
						return block
					}
					const next = { ...block, content: readInline(container) }
					readsIn(blockEl, next)
					return next
				})
			}
		}
		selection = read()
		// redraw what the browser wrote in its own way (stray elements, a lost break)
		const stale = doc.some((block, i) => {
			const entry = nodes.get(block.id)
			if (entry === undefined || block === before[i]) {
				return entry === undefined
			}
			const fresh = drawBlock(block, i === 0, numbering(doc).get(block.id), false, [], args.words)
			const now = entry.el.querySelector("[data-text]")
			return now === null || fresh.querySelector("[data-text]")?.innerHTML !== now.innerHTML
		})
		if (structural || stale) {
			const keep = selection
			draw()
			if (keep !== null) {
				write(keep)
			}
		} else {
			byId = new Map(doc.map((b) => [b.id, b]))
			// the browser drew these edits itself: note what each element now shows, so an undo back to
			// the earlier text draws it again
			const numbers = numbering(doc)
			const hidden = hiddenBlocks(doc)
			const headings = headingsOf(doc)
			doc.forEach((block, index) => {
				const entry = nodes.get(block.id)
				if (entry !== undefined && block !== before[index]) {
					nodes.set(block.id, { ...entry, key: drawnKey(block, index, numbers, hidden, headings) })
				}
			})
			// a heading typed into changes the table of contents, which the browser didn't draw
			const tocStale = doc.some(
				(block, index) =>
					block.type === "toc" &&
					nodes.get(block.id)?.key !== drawnKey(block, index, numbers, hidden, headings),
			)
			if (tocStale) {
				draw()
			}
		}
		// Markdown shortcuts
		const caret = selection !== null && isCollapsed(selection) ? selection.anchor : null
		if (inputType === "insertText" && data !== null && caret !== null) {
			const blockEdit =
				data === " " || data === "`" || data === "-"
					? blockShortcut(
							doc,
							caret,
							undefined,
							args.blockTypes === undefined ? undefined : new Set(args.blockTypes),
						)
					: null
			const inlineEdit =
				blockEdit === null && "*_~`$) ".includes(data) ? inlineShortcut(doc, caret) : null
			const shortcut = blockEdit ?? inlineEdit
			if (shortcut !== null) {
				// undo goes back to the text as typed
				undo.push({ blocks: doc, selection })
				const ruled =
					blockEdit !== null &&
					opensRule(blockEdit.blocks, { anchor: blockEdit.caret, focus: blockEdit.caret })
				lastKind = ruled ? "rule" : "shortcut"
				doc = ensureLine(shortcut.blocks)
				draw()
				write({ anchor: shortcut.caret, focus: shortcut.caret })
				// text typed after `**bold**` isn't bold
				pendingMarks = inlineEdit === null ? null : []
				emit()
				follow()
				return
			}
			maybeOpen(data)
		}
		emit()
		follow()
	}

	// ---- commands on the model ----

	const markRange = (mark: Mark) => {
		// the selection as it is now: Cmd+B pressed straight after selecting comes before the frame
		// that reads the new selection, and would mark the old one (as Cmd+K already knows)
		syncSelection()
		const sel = selection ?? read()
		if (sel === null) {
			return
		}
		if (isCollapsed(sel)) {
			const block = byId.get(sel.anchor.block)
			const current =
				pendingMarks ?? (block === undefined ? [] : marksAt(block.content, sel.anchor.offset))
			pendingMarks = current.includes(mark) ? current.filter((m) => m !== mark) : [...current, mark]
			return
		}
		record("format")
		doc = toggleMark(doc, sel, mark)
		draw()
		write(sel)
		emit()
		follow()
	}

	const turnInto = (type: BlockType) => {
		const sel = selection ?? read()
		if (sel === null) {
			return
		}
		record("format")
		doc = setTypes(doc, idsIn(doc, sel), type)
		draw()
		write(sel)
		emit()
		follow()
	}

	// ---- tables ----
	// A table block's cells are each a small editable line of their own, inside the block's
	// non-editable frame. The page's own handlers don't see what happens in them: one listener here,
	// ahead of the rest, takes Tab, Enter and the arrows across cells, reads a cell back after each
	// edit, and adds rows and columns.

	/** The cell the caret was last in, where it goes back to. */
	let lastCell: { readonly block: string; readonly row: number; readonly column: number } | null =
		null
	const placeOf = (cell: HTMLElement) => {
		const id = blockElementOf(cell)?.dataset.block
		return id === undefined
			? null
			: { block: id, row: Number(cell.dataset.row), column: Number(cell.dataset.column) }
	}
	const cellEl = (block: string, row: number, column: number) =>
		nodes
			.get(block)
			?.el.querySelector<HTMLElement>(`[data-cell][data-row="${row}"][data-column="${column}"]`) ??
		null
	/** Where the caret is in a cell, to put it back after the table is drawn again. */
	const cellCaret = () => {
		const sel = document.getSelection()
		const cell = cellOf(sel?.focusNode ?? null)
		const place = cell === null ? null : placeOf(cell)
		if (sel === null || cell === null || place === null || sel.focusNode === null) {
			return null
		}
		return { ...place, cell, offset: offsetInContainer(cell, sel.focusNode, sel.focusOffset) }
	}
	/** Puts the caret in a cell: at `offset`, or at its start (`"end"`: its end). */
	const focusCell = (block: string, row: number, column: number, offset: number | "end" = 0) => {
		const cell = cellEl(block, row, column)
		if (cell === null) {
			return
		}
		cell.focus({ preventScroll: true })
		const length = unitsOf(cell).reduce((sum, unit) => sum + unit.length, 0)
		const [node, at] = domPointIn(cell, offset === "end" ? length : Math.min(offset, length))
		document.getSelection()?.setBaseAndExtent(node, at, node, at)
		lastCell = { block, row, column }
		cell.scrollIntoView({ block: "nearest", inline: "nearest" })
	}
	/** After an edit inside a cell: the table's element stays as it is, and is known to show the block. */
	const keepTable = (id: string) => {
		byId = new Map(doc.map((b) => [b.id, b]))
		const index = doc.findIndex((b) => b.id === id)
		const entry = nodes.get(id)
		const block = doc[index]
		if (entry !== undefined && block !== undefined) {
			nodes.set(id, {
				el: entry.el,
				key: drawnKey(block, index, numbering(doc), hiddenBlocks(doc), headingsOf(doc)),
			})
		}
	}
	const editCell = (cell: HTMLElement) => {
		const at = placeOf(cell)
		const block = at === null ? undefined : byId.get(at.block)
		if (at === null || block?.type !== "table") {
			return
		}
		const content = readInline(cell)
		if (JSON.stringify(tableRows(block)[at.row]?.[at.column] ?? []) === JSON.stringify(content)) {
			return
		}
		record("typing")
		doc = setCell(doc, at.block, at.row, at.column, content)
		keepTable(at.block)
		emit()
	}
	/** A change to the table's shape: drawn again, with the caret in `row`, `column`. */
	const reshape = (
		blocks: ReadonlyArray<Block>,
		id: string,
		row: number,
		column: number,
		offset: number | "end" = 0,
	) => {
		if (blocks === doc) {
			return
		}
		record("format")
		doc = blocks
		draw()
		focusCell(id, row, column, offset)
		emit()
		follow()
	}
	/** Out of a table, to the line above or below; past the page's end, a new line. */
	const leaveTable = (id: string, up: boolean) => {
		const index = doc.findIndex((b) => b.id === id)
		const next = doc[index + (up ? -1 : 1)]
		root.focus({ preventScroll: true })
		lastCell = null
		if (next === undefined) {
			if (up) {
				return
			}
			return writeAtEnd()
		}
		const offset = up && isTextBlock(next) ? contentLength(next.content) : 0
		write({ anchor: { block: next.id, offset }, focus: { block: next.id, offset } })
		reveal()
	}
	const cellKey = (event: KeyboardEvent, cell: HTMLElement, block: Block) => {
		const at = placeOf(cell)
		if (at === null || event.isComposing) {
			return
		}
		const mod = isMac() ? event.metaKey : event.ctrlKey
		const rows = tableRows(block)
		const width = rows[0]?.length ?? 0
		const key = event.key
		if (
			mod &&
			!event.altKey &&
			(key.toLowerCase() === "z" || (key.toLowerCase() === "y" && !isMac()))
		) {
			event.preventDefault()
			editCell(cell)
			return key.toLowerCase() === "y" || event.shiftKey ? restore(redo, undo) : restore(undo, redo)
		}
		if (key === "Tab" && !mod && !event.altKey) {
			// Tab goes cell by cell, and past the last cell makes a row; Shift+Tab goes back
			event.preventDefault()
			const index = at.row * width + at.column + (event.shiftKey ? -1 : 1)
			if (index < 0) {
				return
			}
			if (index >= rows.length * width) {
				return reshape(addTableRow(doc, block.id), block.id, rows.length, 0)
			}
			return focusCell(block.id, Math.floor(index / width), index % width, "end")
		}
		if (key === "Enter" && !event.shiftKey && !mod && !event.altKey) {
			// Enter goes to the cell below, and from the last row makes one; Shift+Enter breaks the line
			event.preventDefault()
			if (at.row + 1 < rows.length) {
				return focusCell(block.id, at.row + 1, at.column, "end")
			}
			return reshape(addTableRow(doc, block.id), block.id, rows.length, at.column)
		}
		if ((key === "ArrowUp" || key === "ArrowDown") && !event.shiftKey && !mod && !event.altKey) {
			const up = key === "ArrowUp"
			if (!onEdgeLine(cell, up)) {
				return
			}
			event.preventDefault()
			const row = at.row + (up ? -1 : 1)
			if (row >= 0 && row < rows.length) {
				return focusCell(block.id, row, at.column, up ? "end" : 0)
			}
			return leaveTable(block.id, up)
		}
		if ((key === "ArrowLeft" || key === "ArrowRight") && !event.shiftKey && !mod && !event.altKey) {
			// from a cell's edge to the next cell's
			const sel = document.getSelection()
			if (sel === null || !sel.isCollapsed || sel.focusNode === null) {
				return
			}
			const offset = offsetInContainer(cell, sel.focusNode, sel.focusOffset)
			const length = unitsOf(cell).reduce((sum, unit) => sum + unit.length, 0)
			// the cell's own direction: a right-to-left cell reads Left as onward
			const back =
				inlineKey(key, {
					direction: getComputedStyle(cell).direction === "rtl" ? "rtl" : "ltr",
				}) === "ArrowLeft"
			if (back ? offset > 0 : offset < length) {
				return
			}
			const index = at.row * width + at.column + (back ? -1 : 1)
			if (index < 0 || index >= rows.length * width) {
				return
			}
			event.preventDefault()
			return focusCell(block.id, Math.floor(index / width), index % width, back ? "end" : 0)
		}
		if (
			key === "Backspace" &&
			!mod &&
			!event.altKey &&
			rows.length > 1 &&
			rows[at.row]?.every((c) => plainText(c) === "") === true
		) {
			// Backspace in a row with nothing written takes the row away, as on an empty line
			event.preventDefault()
			return reshape(
				removeTableRow(doc, block.id, at.row),
				block.id,
				Math.max(0, at.row - 1),
				at.column,
			)
		}
		if (mod && key === "/" && !event.altKey && args.handles) {
			event.preventDefault()
			editCell(cell)
			return cellMenu(block.id)
		}
		if (key === "Escape") {
			// Escape chooses the table as a whole block
			event.preventDefault()
			editCell(cell)
			root.focus({ preventScroll: true })
			document.getSelection()?.removeAllRanges()
			if (args.handles) {
				selectBlocks([block.id], block.id)
			}
		}
	}
	const cellMenuLayer = () =>
		args.cellMenuId === undefined ? null : document.getElementById(args.cellMenuId)
	/** The ⋯ at the written-in cell's top end; hidden while no cell has focus. */
	const placeCellMenu = (cell: HTMLElement | null) => {
		const layer = cellMenuLayer()
		const td = cell?.parentElement ?? null
		if (layer === null) {
			return
		}
		if (td === null) {
			return layer.removeAttribute("data-visible")
		}
		const box = td.getBoundingClientRect()
		const origin = wrap.getBoundingClientRect()
		layer.style.setProperty("top", `${Math.round(box.top - origin.top + 4)}px`)
		layer.style.setProperty("left", `${Math.round(box.right - origin.left - 4)}px`)
		layer.setAttribute("data-visible", "")
	}
	/** Where the caret was in the cell when its menu took focus: it goes back there when the menu closes. */
	let menuFrom: ReturnType<typeof cellCaret> = null
	/** Opens the menu of the cell written in last, on its first item. */
	const cellMenu = (id: string) => {
		if (lastCell?.block !== id) {
			lastCell = { block: id, row: 0, column: 0 }
			report({ _tag: "FocusedCell", ...lastCell })
		}
		menuFrom = cellCaret()
		placeCellMenu(cellEl(id, lastCell.row, lastCell.column))
		// the button comes with the cell's report: wait for it, then press it and go to the first item
		let frames = 0
		const land = () => {
			const layer = cellMenuLayer()
			const trigger = layer?.querySelector<HTMLElement>("button") ?? null
			const item = layer?.querySelector<HTMLElement>('[role="menu"] [role^="menuitem"]') ?? null
			if (item !== null) {
				return item.focus()
			}
			if (trigger !== null && !trigger.hasAttribute("data-popup-open")) {
				trigger.focus({ preventScroll: true })
				trigger.click()
			}
			if (frames++ < 30) {
				requestAnimationFrame(land)
			}
		}
		land()
	}
	/** Focus that leaves the cell's menu without a pick goes back to the cell. */
	const cellMenuEvent = (event: Event) => {
		const layer = cellMenuLayer()
		if (layer === null || !isNode(event.target) || !layer.contains(event.target)) {
			return
		}
		if (event.type === "mousedown") {
			// the cell keeps its caret until the menu opens
			menuFrom = cellCaret()
			return
		}
		if (event.type === "keydown" && isKeyEvent(event) && event.key === "Escape") {
			const from = menuFrom
			requestAnimationFrame(() => {
				if (from !== null && layer.contains(document.activeElement)) {
					focusCell(from.block, from.row, from.column, from.offset)
				}
			})
			return
		}
		if (event.type === "focusout") {
			const next = nodeOf(relatedOf(event))
			if (next === null || (!layer.contains(next) && cellOf(next) === null)) {
				placeCellMenu(null)
			}
		}
	}
	const tableEvent = (event: Event) => {
		const target = nodeOf(event.target)
		const blockEl = target === null ? null : blockElementOf(target)
		const id = blockEl?.dataset.block
		const block = id === undefined ? undefined : byId.get(id)
		if (id === undefined || block?.type !== "table") {
			return
		}
		const cell = cellOf(target)
		if (event.type === "mousedown" || event.type === "click") {
			const action =
				target !== null && isElement(target) ? target.closest<HTMLElement>("[data-action]") : null
			if (action === null || action === undefined) {
				if (event.type === "mousedown") {
					clearBlocks()
				}
				return
			}
			// a press on + leaves the caret where it is
			event.preventDefault()
			if (event.type !== "click") {
				return
			}
			const rows = tableRows(block)
			const from = lastCell?.block === id ? lastCell : { row: 0, column: 0 }
			if (action.dataset.action === "add-row") {
				reshape(addTableRow(doc, id), id, rows.length, from.column)
			} else if (action.dataset.action === "add-column") {
				reshape(addTableColumn(doc, id), id, from.row, rows[0]?.length ?? 0)
			}
			return
		}
		if (cell === null) {
			return
		}
		switch (event.type) {
			case "focusin": {
				const at = placeOf(cell)
				if (at !== null) {
					lastCell = at
					report({ _tag: "FocusedCell", ...at })
				}
				placeCellMenu(cell)
				const caret = { block: id, offset: 0 }
				if (selection === null || selection.focus.block !== id || !isCollapsed(selection)) {
					selection = { anchor: caret, focus: caret }
					report({ _tag: "Selected", selection })
				}
				clearBlocks()
				return
			}
			case "focusout": {
				const next = nodeOf(relatedOf(event))
				if (cellOf(next) === null && cellMenuLayer()?.contains(next) !== true) {
					placeCellMenu(null)
				}
				return
			}
			case "input":
				return editCell(cell)
			case "keydown":
				return isKeyEvent(event) ? cellKey(event, cell, block) : undefined
			case "paste": {
				const text = isClipboardEvent(event)
					? event.clipboardData?.getData("text/plain")
					: undefined
				event.preventDefault()
				if (!text) {
					return
				}
				// a spreadsheet's cells spread from this one, and the table grows to hold them
				const cells = tsvRows(text)
				const at = placeOf(cell)
				if (cells !== null && at !== null) {
					editCell(cell)
					const last = cells.length - 1
					return reshape(
						pasteCells(doc, at.block, at.row, at.column, cells),
						at.block,
						at.row + last,
						at.column + (cells[last]?.length ?? 0) - 1,
						"end",
					)
				}
				// otherwise a cell takes text: its lines run together
				document.execCommand("insertText", false, text.replaceAll(/\s*\r?\n\s*/gu, " "))
				return
			}
			case "drop":
			case "dragstart":
				event.preventDefault()
				return
		}
	}
	for (const type of [
		"beforeinput",
		"input",
		"keydown",
		"keyup",
		"paste",
		"copy",
		"cut",
		"drop",
		"dragstart",
		"compositionstart",
		"compositionend",
		"mousedown",
		"click",
		"focusin",
		"focusout",
	] as const) {
		on(
			root,
			type,
			(event) => {
				if (!inTable(event)) {
					return
				}
				const key = isKeyEvent(event) ? event : null
				if (stopsAtTable(type, key, key !== null && (isMac() ? key.metaKey : key.ctrlKey))) {
					event.stopPropagation()
				}
				tableEvent(event)
			},
			{ capture: true },
		)
	}

	for (const type of ["mousedown", "keydown", "focusout"] as const) {
		on(document, type, cellMenuEvent, { capture: true })
	}

	// ---- events ----

	on(root, "beforeinput", (event) => {
		keyAt = pressedAt ?? event.timeStamp
		pressedAt = null
		try {
			beforeInput(event)
		} finally {
			keyAt = null
		}
	})
	const beforeInput = (event: InputEvent) => {
		// nothing is chosen and there is no caret: nothing to write into
		if (resting.length > 0) {
			event.preventDefault()
			return
		}
		if (event.isComposing || composing) {
			return
		}
		if (picking !== null) {
			// held until the menu's edit lands (see `picking`)
			event.preventDefault()
			if (event.inputType === "insertText" && event.data !== null) {
				picking.typed += event.data
			}
			return
		}
		const sel = read()
		if (sel === null) {
			return
		}
		selection = sel
		const collapsed = isCollapsed(sel)
		const multi = sel.anchor.block !== sel.focus.block
		const startBlock = byId.get(ordered(doc, sel).from.block)
		const onCard = startBlock !== undefined && !isTextBlock(startBlock)
		const type = event.inputType
		const cancel = () => event.preventDefault()
		switch (type) {
			case "insertParagraph":
				cancel()
				// the Enter after a rule's dashes ends the rule; the one after that is the line's
				if (lastKind === "rule" && opensRule(doc, sel)) {
					lastKind = "shortcut"
					return
				}
				return apply(pressEnter(doc, sel), "split")
			case "insertLineBreak":
				cancel()
				return apply(insertText(doc, sel, "\n"), "typing")
			case "historyUndo":
				cancel()
				return restore(undo, redo)
			case "historyRedo":
				cancel()
				return restore(redo, undo)
			case "formatBold":
				cancel()
				return markRange("bold")
			case "formatItalic":
				cancel()
				return markRange("italic")
			case "formatUnderline":
				cancel()
				return markRange("underline")
			case "formatStrikeThrough":
				cancel()
				return markRange("strike")
			case "insertFromPaste":
			case "insertFromPasteAsQuotation":
			case "insertFromDrop":
			case "insertFromYank":
			case "insertLink":
				// handled in paste and drop; never let markup in
				cancel()
				return
			default:
				break
		}
		if (type.startsWith("format")) {
			cancel()
			return
		}
		if (type.startsWith("delete")) {
			const backward = type.includes("Backward")
			if (onCard) {
				cancel()
				return apply(backspaceAtStart(doc, startBlock.id), "deleting")
			}
			if (multi) {
				cancel()
				return apply(deleteRange(doc, sel), "range")
			}
			if (collapsed) {
				const block = byId.get(sel.anchor.block)
				if (block !== undefined && backward && sel.anchor.offset === 0) {
					cancel()
					const card =
						block.type === "paragraph" && indentOf(block) === 0
							? cardBefore(doc, block.id)
							: undefined
					if (card !== undefined && args.handles) {
						// a database or an embed above is chosen first (a second Backspace takes it away);
						// an empty line before it goes
						if (contentLength(block.content) === 0) {
							apply(
								{
									blocks: doc.filter((b) => b.id !== block.id),
									caret: { block: card.id, offset: 0 },
								},
								"join",
								false,
							)
						}
						document.getSelection()?.removeAllRanges()
						return selectBlocks([card.id], card.id)
					}
					if (backIntoTitle(block)) {
						return
					}
					return apply(backspaceAtStart(doc, block.id), "join")
				}
				if (block !== undefined && !backward && sel.anchor.offset >= contentLength(block.content)) {
					cancel()
					return apply(deleteAtEnd(doc, block.id), "join")
				}
			}
			record("deleting")
			return
		}
		if (type === "insertText" || type === "insertReplacementText") {
			const data = event.data ?? event.dataTransfer?.getData("text/plain") ?? ""
			if (onCard) {
				cancel()
				const opened = pressEnter(doc, {
					anchor: { block: startBlock.id, offset: 0 },
					focus: { block: startBlock.id, offset: 0 },
				})
				return apply(
					insertText(opened.blocks, { anchor: opened.caret, focus: opened.caret }, data),
					"typing",
				)
			}
			if (multi || (pendingMarks !== null && collapsed)) {
				cancel()
				const marks = pendingMarks ?? []
				const edit = insertText(doc, sel, data, marks)
				// the caret now sits at the end of the run just typed, so typing goes on natively
				pendingMarks = null
				record("typing")
				doc = ensureLine(edit.blocks)
				draw()
				write({ anchor: edit.caret, focus: edit.caret })
				emit()
				follow()
				return
			}
			// picking a mention put a space after it, so the space typed out of habit isn't doubled
			if (data === " " && collapsed && afterMentionSpace(doc, sel.anchor)) {
				cancel()
				return
			}
			record("typing")
			return
		}
		record("typing")
	}

	on(root, "input", (event) => {
		if (composing || event.isComposing) {
			return
		}
		sync(event.inputType, event.data)
	})

	on(root, "compositionstart", () => {
		composing = true
		record("typing")
	})
	on(root, "compositionend", () => {
		composing = false
		const latest = pendingArgs
		const replacement = pendingReplacement
		pendingArgs = null
		pendingReplacement = null
		if (replacement === null) {
			sync("insertCompositionText", null)
		} else {
			update(replacement, true)
		}
		if (latest !== null && latest !== replacement) {
			update(latest)
		}
	})

	/** Keys after a second Escape, with nothing chosen and no caret. True when the key was handled. */
	const restingKey = (event: KeyboardEvent, mod: boolean): boolean => {
		const key = event.key
		const was = resting.filter((id) => byId.has(id))
		// Tab leaves; undo and redo work; a modifier alone waits for its key
		if (
			key === "Tab" ||
			key === "Shift" ||
			key === "Alt" ||
			key === "Meta" ||
			key === "Control" ||
			(mod && (key === "z" || key === "Z" || key === "y"))
		) {
			return false
		}
		// handled by leaving it alone: the page's and the browser's keys work here too
		if (goesToPage(event, mod, RESTING_KEYS)) {
			return true
		}
		event.preventDefault()
		if (was.length === 0) {
			resting = []
			return true
		}
		if ((key === "ArrowUp" || key === "ArrowDown") && !mod) {
			selectBlocks(was, was[0] ?? null, was.at(-1))
		} else if (mod && key.toLowerCase() === "a" && !event.altKey && !event.shiftKey) {
			// with no text to take first, Mod+A takes every block
			const visible = visibleBlocks().map((v) => v.block.id)
			selectBlocks(visible, visible[0] ?? null, visible.at(-1) ?? null)
		} else if (key === "Enter" && !mod) {
			const lastId = was.at(-1)
			const last = lastId === undefined ? undefined : byId.get(lastId)
			if (last !== undefined) {
				resting = []
				const at = { block: last.id, offset: isTextBlock(last) ? contentLength(last.content) : 0 }
				write({ anchor: at, focus: at })
			}
		}
		return true
	}

	/** Keys while whole blocks are chosen. True when the key was handled. */
	const blockKey = (event: KeyboardEvent, mod: boolean): boolean => {
		const key = event.key
		const chosen = blockSel
		const visible = visibleBlocks().map((v) => v.block.id)
		const stop = () => {
			event.preventDefault()
			return true
		}
		if (key === "Escape") {
			resting = chosen
			clearBlocks()
			tabOut = true
			report({ _tag: "PressedShortcut", shortcut: "escape" })
			return stop()
		}
		if (key === "Tab" && !mod && !event.altKey) {
			// a block nests with everything under it
			rearrange(indentBlocks(doc, withChildren(doc, chosen), event.shiftKey ? -1 : 1), "indent")
			markSelected()
			return stop()
		}
		tabOut = false
		if ((event.altKey || mod) && event.shiftKey && (key === "ArrowUp" || key === "ArrowDown")) {
			const was = placesBefore()
			rearrange(moveBlocks(doc, chosen, key === "ArrowUp" ? -1 : 1), "move")
			slideFrom(was)
			return stop()
		}
		if ((key === "ArrowUp" || key === "ArrowDown") && !mod && !event.altKey) {
			const from = blockFocus ?? chosen[0] ?? null
			const at = from === null ? -1 : visible.indexOf(from)
			const next =
				visible[Math.max(0, Math.min(visible.length - 1, at + (key === "ArrowUp" ? -1 : 1)))]
			if (next === undefined) {
				return stop()
			}
			if (event.shiftKey && blockAnchor !== null) {
				selectBlocks(blocksBetween(blockAnchor, next), blockAnchor, next)
			} else {
				selectBlocks([next], next)
			}
			return stop()
		}
		if (key === "Enter" && !mod) {
			const last = chosen.at(-1)
			clearBlocks()
			if (last !== undefined) {
				caretAtEnd(last)
			}
			return stop()
		}
		if (key === "Backspace" || key === "Delete") {
			const span = withChildren(doc, chosen)
			const index = doc.findIndex((b) => b.id === span[0])
			const next = deleteBlocks(doc, chosen)
			const land = next[Math.max(0, index - 1)]
			clearBlocks()
			rearrange(next, "delete")
			if (land !== undefined) {
				caretAtEnd(land.id)
			}
			return stop()
		}
		if (mod && key.toLowerCase() === "d") {
			const copy = duplicateBlocks(doc, chosen)
			rearrange(copy.blocks, "duplicate")
			const top = topmostOf(copy.blocks, copy.ids)
			selectBlocks(top, top[0] ?? null, top.at(-1) ?? null)
			return stop()
		}
		if (mod && event.shiftKey && key.toLowerCase() === "m") {
			report({ _tag: "PressedShortcut", shortcut: "comment" })
			return stop()
		}
		if (mod && key === "/") {
			const first = blockFocus ?? chosen[0]
			if (first !== undefined) {
				openBlockMenu(first)
			}
			return stop()
		}
		if (mod && key.toLowerCase() === "a") {
			selectBlocks(visible, visible[0] ?? null, visible.at(-1) ?? null)
			return stop()
		}
		if (mod && (key.toLowerCase() === "c" || key.toLowerCase() === "x")) {
			const part = chosenBlocks(doc, chosen)
			const cut = key.toLowerCase() === "x"
			const formats = formatsOf(part)
			// the three forms a copy of words has, so they paste into another doc as they were; a cut
			// takes them out only once the clipboard has them
			void takeToClipboard(document, navigator.clipboard, formats, BLOCKS_MIME).then((took) => {
				if (!took) {
					report({ _tag: "RefusedCopy", cut })
					return
				}
				if (cut) {
					clearBlocks()
					rearrange(deleteBlocks(doc, chosen), "cut")
				}
			})
			return stop()
		}
		// a shortcut with any modifier (Meta+/ off a Mac, Ctrl+/ on one) isn't typing
		if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
			// typing goes back to the text, at the end of the last chosen block
			const last = chosen.at(-1)
			clearBlocks()
			if (last !== undefined) {
				caretAtEnd(last)
			}
			return false
		}
		if (key.startsWith("Arrow") || key === "Shift" || key === "Home" || key === "End") {
			return stop()
		}
		return false
	}

	/** The page's title, when the caret may go between it and the text. */
	const titleField = () =>
		args.pageTitle === undefined
			? null
			: document.querySelector<HTMLTextAreaElement>(
					`textarea[data-page-title="${CSS.escape(args.pageTitle)}"]`,
				)

	/** Puts the caret at the end of the page's title; false when there is none. */
	const toTitle = () => {
		const title = titleField()
		if (title === null) {
			return false
		}
		title.focus()
		title.setSelectionRange(title.value.length, title.value.length)
		return true
	}

	/**
	 * Backspace at the start of the page's first line of text: the caret goes up to the title's end. An
	 * empty line goes away; words stay where they are, as the title is not this editor's to write.
	 */
	const backIntoTitle = (block: Block) => {
		if (
			block.id !== doc[0]?.id ||
			block.type !== "paragraph" ||
			indentOf(block) > 0 ||
			block.column !== undefined ||
			titleField() === null
		) {
			return false
		}
		const next = doc[1]
		if (contentLength(block.content) === 0 && next !== undefined) {
			apply({ blocks: doc.slice(1), caret: { block: next.id, offset: 0 } }, "join", false)
		}
		return toTitle()
	}

	/** Puts the caret at the start of the text, coming from the title. */
	const intoText = () => {
		const first = doc[0]
		if (first === undefined) {
			return
		}
		root.focus({ preventScroll: true })
		const start = { block: first.id, offset: 0 }
		write({ anchor: start, focus: start })
		reveal()
	}

	/**
	 * The title's keys: Enter begins a line at the top of the text. The title keeps all its words, those
	 * after the caret too: an undo here could not put them back in it. ArrowDown on its last line and
	 * ArrowRight at its end go to the start of the text.
	 */
	on(document, "keydown", (event) => {
		const title = titleField()
		if (title === null || event.target !== title || event.defaultPrevented || event.isComposing) {
			return
		}
		if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) {
			return
		}
		const { selectionStart: from, selectionEnd: to, value } = title
		const atEnd = from === to && to === value.length
		if (event.key === "ArrowDown" || event.key === "ArrowRight") {
			const oneLine =
				title.clientHeight < Number.parseFloat(getComputedStyle(title).lineHeight) * 1.9
			if (!atEnd && !(event.key === "ArrowDown" && oneLine)) {
				return
			}
			event.preventDefault()
			return intoText()
		}
		if (event.key !== "Enter") {
			return
		}
		// a title has one line, whatever comes of the press
		event.preventDefault()
		if (!root.isContentEditable) {
			return
		}
		const first = doc[0]
		if (first?.type === "paragraph" && contentLength(first.content) === 0) {
			return intoText()
		}
		const line: Block = { id: newBlockId(), type: "paragraph", content: [] }
		root.focus({ preventScroll: true })
		apply({ blocks: [line, ...doc], caret: { block: line.id, offset: 0 } }, "structure")
	})

	/** ArrowUp on the first line of the first block, or ArrowLeft at its start: up into the page's title, caret at its end. */
	const upIntoTitle = (event: KeyboardEvent) => {
		if (
			args.pageTitle === undefined ||
			(event.key !== "ArrowUp" && event.key !== "ArrowLeft") ||
			event.shiftKey ||
			event.altKey ||
			event.metaKey ||
			event.ctrlKey
		) {
			return false
		}
		const sel = read()
		const first = doc[0]
		if (
			sel === null ||
			!isCollapsed(sel) ||
			first === undefined ||
			sel.focus.block !== first.id ||
			blockSel.length > 0
		) {
			return false
		}
		if (event.key === "ArrowLeft") {
			if (sel.focus.offset > 0 || !toTitle()) {
				return false
			}
			event.preventDefault()
			return true
		}
		const caret = caretRect(sel)
		const box = (containerOf(first.id) ?? nodes.get(first.id)?.el)?.getBoundingClientRect()
		// the caret is on the block's first line when it sits within one line of the block's top
		if (caret === null || box === undefined || caret.top - box.top > caret.height * 0.75) {
			return false
		}
		if (!toTitle()) {
			return false
		}
		event.preventDefault()
		return true
	}

	/** Puts the caret on the line an edit leads to, which is no edit when the line was there. */
	const writeOn = (edit: Edit) => {
		root.focus({ preventScroll: true })
		if (edit.blocks === doc) {
			write({ anchor: edit.caret, focus: edit.caret })
			follow()
			reveal()
		} else {
			apply(edit, "structure")
		}
	}

	/** Puts the caret on an empty line after everything, adding one when the page ends in something else. */
	const writeAtEnd = () => writeOn(lineAtEnd(doc))

	/**
	 * ArrowDown on the last line of the last block, when that block is code, a list item, a heading or
	 * anything but a plain line: down onto a new line after it, so a page never ends where the caret can't leave.
	 */
	/** The place in a text block nearest `x` on its first or last line. */
	const placeAtX = (id: string, x: number, line: "first" | "last"): Range["anchor"] | null => {
		const container = containerOf(id)
		const block = byId.get(id)
		if (container === null || block === undefined) {
			return null
		}
		const box = container.getBoundingClientRect()
		const fallback = { block: id, offset: line === "first" ? 0 : contentLength(block.content) }
		if (box.height === 0) {
			return fallback
		}
		const y = line === "first" ? box.top + 4 : box.bottom - 4
		const at = document.caretRangeFromPoint?.(Math.min(Math.max(x, box.left + 1), box.right - 1), y)
		if (at === null || at === undefined || !container.contains(at.startContainer)) {
			return fallback
		}
		const point = toPoint(at.startContainer, at.startOffset)
		return point?.block === id ? point : fallback
	}

	/**
	 * Columns read down: ArrowDown on the last line of a column goes below the columns, and ArrowUp
	 * on the first line below them goes into the last line of the column nearest the caret.
	 */
	const acrossColumns = (event: KeyboardEvent) => {
		if (
			(event.key !== "ArrowDown" && event.key !== "ArrowUp") ||
			event.shiftKey ||
			event.altKey ||
			event.metaKey ||
			event.ctrlKey ||
			blockSel.length > 0
		) {
			return false
		}
		const sel = read()
		if (sel === null || !isCollapsed(sel)) {
			return false
		}
		const up = event.key === "ArrowUp"
		const index = doc.findIndex((b) => b.id === sel.focus.block)
		const runs = columnRuns(doc)
		const shown = (i: number) => {
			const block = doc[i]
			return block !== undefined && (nodes.get(block.id)?.el.offsetParent ?? null) !== null
		}
		const caret = caretRect(sel)
		const box = (
			containerOf(sel.focus.block) ?? nodes.get(sel.focus.block)?.el
		)?.getBoundingClientRect()
		if (caret === null || box === undefined) {
			return false
		}
		const go = (id: string, line: "first" | "last") => {
			const target = byId.get(id)
			if (target === undefined) {
				return false
			}
			event.preventDefault()
			if (target.type === "table") {
				focusCell(id, line === "first" ? 0 : tableRows(target).length - 1, 0)
				return true
			}
			const point = isTextBlock(target) ? placeAtX(id, caret.left, line) : { block: id, offset: 0 }
			if (point === null) {
				return false
			}
			write({ anchor: point, focus: point })
			reveal()
			return true
		}
		if (!up) {
			const run = runs.find((r) => index >= r.start && index < r.end)
			if (run === undefined || box.bottom - caret.bottom > caret.height * 0.75) {
				return false
			}
			// the last block shown in its column
			const column = run.columns.find((c) => c.includes(index))
			if (column === undefined || column.filter(shown).at(-1) !== index) {
				return false
			}
			const below = doc[run.end]
			if (below !== undefined) {
				return go(below.id, "first")
			}
			event.preventDefault()
			writeAtEnd()
			return true
		}
		const run = runs.find((r) => r.end === index)
		if (
			run === undefined ||
			doc[index]?.column !== undefined ||
			caret.top - box.top > caret.height * 0.75
		) {
			return false
		}
		// the column whose span is nearest the caret
		const spans = run.columns.flatMap((column) => {
			const last = column.filter(shown).at(-1)
			const lastBlock = last === undefined ? undefined : doc[last]
			const el = lastBlock === undefined ? undefined : nodes.get(lastBlock.id)?.el.parentElement
			if (last === undefined || el === undefined || el === null) {
				return []
			}
			const r = el.getBoundingClientRect()
			return [
				{
					last,
					gap:
						caret.left < r.left
							? r.left - caret.left
							: caret.left > r.right
								? caret.left - r.right
								: 0,
				},
			]
		})
		const nearest = spans.sort((a, b) => a.gap - b.gap)[0]
		const target = nearest === undefined ? undefined : doc[nearest.last]
		return target === undefined ? false : go(target.id, "last")
	}

	/** ArrowDown on a block's last line into the table below it, ArrowUp on its first line into the table above. */
	const intoTable = (event: KeyboardEvent) => {
		if (
			(event.key !== "ArrowDown" && event.key !== "ArrowUp") ||
			event.shiftKey ||
			event.altKey ||
			event.metaKey ||
			event.ctrlKey ||
			blockSel.length > 0
		) {
			return false
		}
		const sel = read()
		if (sel === null || !isCollapsed(sel)) {
			return false
		}
		const up = event.key === "ArrowUp"
		const index = doc.findIndex((b) => b.id === sel.focus.block)
		const table = doc[index + (up ? -1 : 1)]
		const here = doc[index]
		if (here === undefined || table?.type !== "table" || table.column !== here.column) {
			return false
		}
		const caret = caretRect(sel)
		const box = (
			containerOf(sel.focus.block) ?? nodes.get(sel.focus.block)?.el
		)?.getBoundingClientRect()
		if (caret === null || box === undefined) {
			return false
		}
		if (
			up
				? caret.top - box.top > caret.height * 0.75
				: box.bottom - caret.bottom > caret.height * 0.75
		) {
			return false
		}
		event.preventDefault()
		const rows = tableRows(table)
		focusCell(table.id, up ? rows.length - 1 : 0, 0)
		return true
	}

	const downPastEnd = (event: KeyboardEvent) => {
		if (
			event.key !== "ArrowDown" ||
			event.shiftKey ||
			event.altKey ||
			event.metaKey ||
			event.ctrlKey ||
			blockSel.length > 0
		) {
			return false
		}
		const sel = read()
		const last = doc.at(-1)
		if (sel === null || !isCollapsed(sel) || last === undefined || sel.focus.block !== last.id) {
			return false
		}
		if (last.type === "paragraph" && (last.indent ?? 0) === 0 && last.column === undefined) {
			return false
		}
		const caret = caretRect(sel)
		const box = (containerOf(last.id) ?? nodes.get(last.id)?.el)?.getBoundingClientRect()
		// the caret is on the block's last line when it sits within one line of the text's bottom
		if (caret === null || box === undefined || box.bottom - caret.bottom > caret.height * 0.75) {
			return false
		}
		event.preventDefault()
		writeAtEnd()
		return true
	}

	// an edit with no key of its own (a paste from the menu, a drop) takes its own time
	on(root, "keyup", () => {
		pressedAt = null
	})
	on(root, "keydown", (event) => {
		// a table's keys were its own, in the capture phase
		if (inTable(event)) {
			return
		}
		pressedAt = event.timeStamp
		if (event.isComposing || composing) {
			return
		}
		// a button inside the page (a button block's) takes its own Enter and Space
		if (
			isTag(event.target, "button") &&
			event.target !== root &&
			(event.key === "Enter" || event.key === " ")
		) {
			return
		}
		if (upIntoTitle(event)) {
			return
		}
		if (intoTable(event)) {
			return
		}
		if (acrossColumns(event)) {
			return
		}
		if (downPastEnd(event)) {
			return
		}
		const mod = isMac() ? event.metaKey : event.ctrlKey
		const key = event.key
		if (blockSel.length > 0 && blockKey(event, mod)) {
			return
		}
		if (resting.length > 0 && restingKey(event, mod)) {
			return
		}
		// The menu's keys go to the menu whenever there is a trigger the component hasn't caught up with
		// yet: on a slow machine Enter can arrive before the menu is drawn, and the component, which
		// has every earlier report in order, picks what the person typed for (or makes the new line).
		if (picking !== null && key === "Tab" && !mod && !event.altKey) {
			// a Tab pressed while the pick lands goes where the pick put the caret (a table's next cell)
			event.preventDefault()
			picking.typed += event.shiftKey ? BACK_TAB : "\t"
			return
		}
		const menuShown =
			trigger !== null &&
			(args.menuOpen || JSON.stringify(args.trigger) !== JSON.stringify(trigger))
		if (
			menuShown &&
			!mod &&
			(key === "ArrowDown" ||
				key === "ArrowUp" ||
				key === "Enter" ||
				key === "Tab" ||
				key === "Escape")
		) {
			event.preventDefault()
			if (key === "Escape") {
				setTrigger(null)
			}
			// if the component never answers (nothing to pick), what was typed still lands
			if ((key === "Enter" || key === "Tab") && picking === null) {
				picking = { typed: "", timer: setTimeout(flushPicked, 600) }
			}
			report({ _tag: "PressedMenuKey", key, blocks: doc })
			return
		}
		if (args.handles && !mod && event.key.length === 1 && blockSel.length === 0) {
			// the gutter steps aside while the person types
			if (!gutterBusy()) {
				showGutter(false)
			}
		}
		if (key === "Escape") {
			report({ _tag: "PressedShortcut", shortcut: "escape" })
			// with handles, Escape chooses the blocks the caret is in, as whole blocks (where Tab nests
			// them, and a second Escape lets the next Tab leave); without, the next Tab leaves at once
			const sel = read() ?? selection
			tabOut = !args.handles || sel === null
			if (args.handles && sel !== null) {
				const ids = idsIn(doc, sel)
				const first = ids[0] ?? null
				selectBlocks(ids, first, ids.at(-1) ?? first)
				document.getSelection()?.removeAllRanges()
			}
			return
		}
		// Mod+Shift (or Alt+Shift) with Up or Down moves the blocks the caret is in, past their neighbour
		if (
			args.handles &&
			event.altKey !== mod &&
			event.shiftKey &&
			(key === "ArrowUp" || key === "ArrowDown")
		) {
			event.preventDefault()
			const sel = selection ?? read()
			if (sel === null) {
				return
			}
			const was = placesBefore()
			rearrange(moveBlocks(doc, idsIn(doc, sel), key === "ArrowUp" ? -1 : 1), "move")
			slideFrom(was)
			return
		}
		if (mod && event.shiftKey && !event.altKey && key.toLowerCase() === "m") {
			event.preventDefault()
			report({ _tag: "PressedShortcut", shortcut: "comment" })
			return
		}
		if (args.handles && mod && key === "/" && !event.altKey) {
			event.preventDefault()
			const sel = selection ?? read()
			if (sel !== null) {
				const ids = idsIn(doc, sel)
				selectBlocks(ids, ids[0] ?? null, ids.at(-1) ?? null)
				openBlockMenu(sel.focus.block)
			}
			return
		}
		if (key === "Tab" && !mod && !event.altKey) {
			if (tabOut) {
				tabOut = false
				return
			}
			event.preventDefault()
			const sel = selection ?? read()
			if (sel === null) {
				return
			}
			const block = byId.get(sel.anchor.block)
			if (block?.type === "code" && !event.shiftKey) {
				return apply(insertText(doc, sel, "  "), "typing")
			}
			record("indent")
			doc = indentBlocks(doc, withChildren(doc, idsIn(doc, sel)), event.shiftKey ? -1 : 1)
			draw()
			write(sel)
			emit()
			follow()
			return
		}
		tabOut = false
		if (event.altKey && key === "F10") {
			event.preventDefault()
			report({ _tag: "PressedShortcut", shortcut: "toolbar" })
			return
		}
		if (!mod) {
			return
		}
		const lower = key.toLowerCase()
		if (args.handles && lower === "a" && !event.shiftKey && !event.altKey) {
			// Mod+A takes the block's text first, then every block
			const sel = read()
			const block = sel === null ? undefined : byId.get(sel.focus.block)
			if (sel === null || block === undefined) {
				return
			}
			event.preventDefault()
			const length = isTextBlock(block) ? contentLength(block.content) : 0
			const whole =
				sel.anchor.block === block.id &&
				Math.min(sel.anchor.offset, sel.focus.offset) === 0 &&
				Math.max(sel.anchor.offset, sel.focus.offset) === length
			if (length > 0 && (sel.anchor.block !== sel.focus.block || !whole)) {
				write({
					anchor: { block: block.id, offset: 0 },
					focus: { block: block.id, offset: length },
				})
				syncSelection()
				return
			}
			const visible = visibleBlocks().map((v) => v.block.id)
			document.getSelection()?.removeAllRanges()
			selectBlocks(visible, visible[0] ?? null, visible.at(-1) ?? null)
			return
		}
		if (args.handles && lower === "d" && !event.shiftKey && !event.altKey) {
			// Mod+D puts a copy of the blocks the caret is in under them; the caret stays
			event.preventDefault()
			const sel = read() ?? selection
			if (sel !== null) {
				rearrange(duplicateBlocks(doc, idsIn(doc, sel)).blocks, "duplicate")
			}
			return
		}
		const keyed = event.altKey ? typeByDigit.get(event.code) : undefined
		// a block this editor can't hold (a toggle in a doc kept as markdown) is no key's to make
		const digit =
			keyed !== undefined && (args.blockTypes === undefined || args.blockTypes.includes(keyed))
				? keyed
				: undefined
		if (digit !== undefined) {
			event.preventDefault()
			return turnInto(digit)
		}
		if (event.altKey) {
			return
		}
		// Mod+Shift+E turns the selected text into an equation
		if (event.shiftKey && lower === "e") {
			const sel = selection ?? read()
			if (sel === null || isCollapsed(sel)) {
				return
			}
			event.preventDefault()
			const edit = toInlineMath(doc, sel, newBlockId())
			if (edit !== null) {
				apply(edit, "format")
			}
			return
		}
		const mark = markKey(event, isMac())
		if (mark !== undefined) {
			event.preventDefault()
			return markRange(mark)
		}
		// Mod+K links a selection or edits the link at the caret. Then the editor claims the key with
		// preventDefault, and the page's global shortcuts (a command menu) skip a claimed key; anywhere
		// else Mod+K is the page's. (Stopping propagation here would also stop the runtime's own events.)
		const linking = lower === LINK_KEY && !event.shiftKey ? read() : null
		if (linking !== null && (!isCollapsed(linking) || linkAt(doc, linking.focus) !== undefined)) {
			event.preventDefault()
			syncSelection()
			report({ _tag: "PressedShortcut", shortcut: "link" })
			return
		}
		if (lower === "z") {
			event.preventDefault()
			return event.shiftKey ? restore(redo, undo) : restore(undo, redo)
		}
		if (lower === "y" && !isMac()) {
			event.preventDefault()
			return restore(redo, undo)
		}
		if (key === "Enter") {
			const sel = selection ?? read()
			const block = sel === null ? undefined : byId.get(sel.anchor.block)
			// out of a code block, where Enter is a line of code
			if (block?.type === "code") {
				event.preventDefault()
				return writeOn(lineAfter(doc, block.id))
			}
			if (block !== undefined && (block.type === "todo" || folds(block))) {
				event.preventDefault()
				const change =
					block.type === "todo"
						? { checked: block.checked !== true }
						: { collapsed: block.collapsed !== true }
				record("format")
				doc = updateBlock(doc, block.id, change)
				draw()
				if (sel !== null) {
					write(sel)
				}
				emit()
				follow()
			}
		}
	})

	// A press in the text, outside the selection toolbar, hides the toolbar before the press lands:
	// a double-click's second press reaches the word under where it was. It shows again once placed.
	on(
		root,
		"pointerdown",
		() => {
			const toolbar = openPart(args.toolbarId)
			if (toolbar !== null) {
				toolbar.style.setProperty("visibility", "hidden")
			}
		},
		{ capture: true },
	)

	on(root, "mousedown", (event) => {
		resting = []
		if (!args.handles || event.button !== 0) {
			return
		}
		if (blockSel.length > 0 && event.shiftKey) {
			// Shift+click adds the blocks up to the one clicked; with Mod (Alt off a Mac), it adds or drops just that one
			const target = nodeOf(event.target)
			const blockEl = target === null ? null : blockElementOf(target)
			const id = blockEl?.dataset.block
			if (id !== undefined && (isMac() ? event.metaKey : event.altKey)) {
				event.preventDefault()
				const ids = visibleBlocks().map((v) => v.block.id)
				const next = blockSel.includes(id)
					? blockSel.filter((b) => b !== id)
					: ids.filter((b) => b === id || blockSel.includes(b))
				if (next.length === 0) {
					clearBlocks()
				} else {
					selectBlocks(next, blockAnchor ?? next[0] ?? null, id)
				}
			} else if (id !== undefined && blockAnchor !== null) {
				event.preventDefault()
				selectBlocks(blocksBetween(blockAnchor, id), blockAnchor, id)
			}
			return
		}
		clearBlocks()
	})

	on(root, "change", (event) => {
		const input = isTag(event.target, "input") ? event.target : null
		if (input?.dataset.action === "image-file") {
			const id = blockElementOf(input)?.dataset.block
			if (id !== undefined) {
				addFiles(Array.from(input.files ?? []), id, true)
			}
			input.value = ""
			return
		}
		const select = isTag(event.target, "select") ? event.target : null
		if (select?.dataset.action !== "language") {
			return
		}
		const id = blockElementOf(select)?.dataset.block
		if (id === undefined || !byId.has(id)) {
			return
		}
		const language = select.value === "" ? undefined : select.value
		apply(
			{ blocks: updateBlock(doc, id, { language }), caret: { block: id, offset: 0 } },
			"format",
			false,
		)
	})

	// a line picked with a triple-click ends in its own words: what is typed over it, and a Backspace,
	// leave the next line alone. A double-click past a line's end picks no more than that end: a caret
	on(root, "mouseup", (event) => {
		if (event.detail < 2 || inTable(event)) {
			return
		}
		const picked = read()
		if (picked === null) {
			return
		}
		const line = endingInWords(doc, picked)
		if (line === picked) {
			return
		}
		// said here: what is written is the selection already, so reading it again finds nothing new to say
		write(line)
		pendingMarks = null
		report({ _tag: "Selected", selection: line })
		follow()
	})

	on(root, "click", (event) => {
		pressedCard = false
		const target = elementOf(event.target)
		if (target === null) {
			return
		}
		const comment = args.comments.find((c) =>
			commentRects(c.range).some(
				(r) =>
					event.clientX >= r.left &&
					event.clientX <= r.right &&
					event.clientY >= r.top &&
					event.clientY <= r.bottom,
			),
		)
		if (
			comment !== undefined &&
			target.closest("[data-mention], a[href], [data-action]") === null
		) {
			report({ _tag: "OpenedComment", comment: comment.id })
		}
		const action = target.closest<HTMLElement>("[data-action]")
		// the language list answers in `change`
		if (action?.dataset.action === "language") {
			return
		}
		if (
			(action?.dataset.action === "press-button" || action?.dataset.action === "edit-button") &&
			root.contains(action)
		) {
			event.preventDefault()
			const id = blockElementOf(action)?.dataset.block
			if (id !== undefined) {
				report({
					_tag: action.dataset.action === "press-button" ? "PressedButton" : "OpenedButton",
					block: id,
				})
			}
			return
		}
		if (action?.dataset.action === "embed-action" && root.contains(action)) {
			event.preventDefault()
			// a finger's press asks for no keyboard
			pressedCard = (event as Partial<PointerEvent>).pointerType !== "touch"
			const id = blockElementOf(action)?.dataset.block
			if (id !== undefined && action.dataset.id !== undefined) {
				report({ _tag: "PressedEmbedAction", block: id, action: action.dataset.id })
			}
			return
		}
		if (
			(action?.dataset.action === "cancel-upload" || action?.dataset.action === "retry-upload") &&
			root.contains(action)
		) {
			event.preventDefault()
			const id = blockElementOf(action)?.dataset.block
			if (id === undefined || !byId.has(id)) {
				return
			}
			if (action.dataset.action === "retry-upload") {
				return report({ _tag: "RetriedUpload", block: id })
			}
			// the file goes from the page; the caret goes where it was
			const index = doc.findIndex((b) => b.id === id)
			const blocks = deleteBlocks(doc, [id])
			const near = blocks[Math.min(index, blocks.length - 1)]
			if (near === undefined) {
				return
			}
			apply(
				{ blocks, caret: { block: near.id, offset: 0 } },
				"delete",
				document.activeElement === root,
			)
			return report({ _tag: "CanceledUpload", block: id })
		}
		if (action?.dataset.action === "toc" && root.contains(action)) {
			// a heading in the table of contents: scroll to it and put the caret at its start
			event.preventDefault()
			const target = action.dataset.target
			const heading = target === undefined ? undefined : nodes.get(target)
			if (target === undefined || heading === undefined) {
				return
			}
			heading.el.scrollIntoView({
				block: "start",
				behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
			})
			root.focus({ preventScroll: true })
			write({
				anchor: { block: target, offset: 0 },
				focus: { block: target, offset: 0 },
			})
			return
		}
		if (action !== null && root.contains(action)) {
			const id = blockElementOf(action)?.dataset.block
			const block = id === undefined ? undefined : byId.get(id)
			if (block === undefined) {
				return
			}
			if (action.dataset.action === "toggle") {
				event.preventDefault()
			}
			const change =
				action.dataset.action === "check"
					? { checked: isTag(action, "input") && action.checked }
					: { collapsed: block.collapsed !== true }
			return apply(
				{ blocks: updateBlock(doc, block.id, change), caret: { block: block.id, offset: 0 } },
				"format",
				false,
			)
		}
		const mention = target.closest<HTMLElement>("[data-mention]")
		if (mention !== null && root.contains(mention)) {
			event.preventDefault()
			const label = mention.dataset.label ?? ""
			const href = mention.getAttribute("href")
			report({
				_tag: "OpenedMention",
				mention: mentionRef(
					mention.dataset.mention ?? "",
					mention.dataset.id ?? "",
					label,
					href,
					mention.dataset.icon,
				),
			})
			return
		}
		const link = target.closest<HTMLAnchorElement>("a[href]")
		if (link !== null && root.contains(link)) {
			event.preventDefault()
			const mod = isMac() ? event.metaKey : event.ctrlKey
			// a card opens on click; a link in text opens with Mod+click (a click puts the caret there)
			if (mod || link.dataset.embed !== undefined) {
				report({ _tag: "OpenedLink", href: link.getAttribute("href") ?? "" })
			}
		}
	})

	on(root, "paste", (event) => {
		const data = event.clipboardData
		const sel = read()
		if (data === null || sel === null) {
			return
		}
		event.preventDefault()
		// a picture (a screenshot, a copied image file) becomes an image block, and any other file a file's card
		if (addFiles(Array.from(data.files), sel.focus.block)) {
			return
		}
		const block = byId.get(sel.anchor.block)
		const text = data.getData("text/plain")
		if (block?.type === "code") {
			return apply(insertText(doc, sel, text), "paste")
		}
		let fragment: ReadonlyArray<Block> | null = null
		const own = data.getData(BLOCKS_MIME)
		if (own !== "") {
			try {
				fragment = decodeBlocks(JSON.parse(own))
			} catch {
				fragment = null
			}
		}
		const html = data.getData("text/html")
		if (fragment === null && html !== "") {
			// an inert document: nothing in it runs or loads
			const parsed = new DOMParser().parseFromString(html, "text/html")
			fragment = fromHtml(parsed.body)
		}
		if (fragment === null || fragment.length === 0) {
			fragment = text === "" ? [] : fromText(text)
		}
		if (fragment.length === 0) {
			return
		}
		// a web address pasted over selected text links it
		const url = text.trim()
		if (
			!isCollapsed(sel) &&
			sel.anchor.block === sel.focus.block &&
			/^https?:\/\/\S+$/u.test(url)
		) {
			return apply({ blocks: setLink(doc, sel, url), caret: sel.focus }, "format")
		}
		// a web address pasted on its own lands as a link to it
		const only = fragment.length === 1 ? fragment[0] : undefined
		const words = only === undefined ? "" : plainText(only.content)
		const isAddress = /^https?:\/\/\S+$/u.test(url) && words.trim() === url
		if (only !== undefined && isAddress) {
			const at = words.indexOf(url)
			const around = [
				{ text: words.slice(0, at) },
				{ text: url, href: url },
				{ text: words.slice(at + url.length) },
			]
			fragment = [{ ...only, content: around.filter((part) => part.text !== "") }]
		}
		apply(replaceRange(doc, sel, fragment), "paste")
		pastedLink = isAddress ? (selection?.focus.block ?? null) : null
		if (args.linkChoices !== true || selection === null) {
			return
		}
		const line = byId.get(selection.focus.block)
		const page = pageOnLine(line)
		// the app's own pages are never shown in a frame of it
		if (line !== undefined && page === url && new URL(page).origin !== location.origin) {
			setTrigger({ kind: "link", block: line.id, from: 0, query: page })
		}
	})

	const copy = (event: ClipboardEvent, cut: boolean) => {
		const sel = read()
		if (sel === null || isCollapsed(sel) || event.clipboardData === null) {
			return
		}
		event.preventDefault()
		const part = blocksIn(doc, sel)
		event.clipboardData.setData(
			"text/plain",
			part.length === 1 ? textIn(doc, sel) : toMarkdown(part),
		)
		// other apps (mail, other documents) take the formatting from HTML
		event.clipboardData.setData("text/html", toHtml(part))
		event.clipboardData.setData(BLOCKS_MIME, JSON.stringify(part))
		if (cut) {
			apply(deleteRange(doc, sel), "cut")
		}
	}
	on(root, "copy", (event) => copy(event, false))
	on(root, "cut", (event) => copy(event, true))
	on(root, "dragstart", (event) => event.preventDefault())
	// files dragged in from outside may land here
	on(root, "dragover", (event) => {
		if (event.dataTransfer?.types.includes("Files") === true) {
			event.preventDefault()
		}
	})
	on(root, "drop", (event) => {
		event.preventDefault()
		const files = Array.from(event.dataTransfer?.files ?? [])
		if (files.length > 0) {
			const over = nodeOf(event.target)
			const target =
				(over === null ? null : blockElementOf(over))?.dataset.block ??
				read()?.focus.block ??
				doc.at(-1)?.id
			if (target !== undefined) {
				addFiles(files, target)
			}
			return
		}
		const text = event.dataTransfer?.getData("text/plain") ?? ""
		const sel = read()
		if (text === "" || sel === null) {
			return
		}
		apply(replaceRange(doc, sel, fromText(text)), "paste")
	})

	// ---- the gutter: hover, drag, and the handle's menu ----

	// The gutter belongs to the block level with the pointer, across the editor's whole width and its
	// margins: the text, the gutter on the left and the margin on the right all count, so the way from
	// the text to "+" or the handle never passes anywhere that hides them. Out of that band, they fade
	// a moment later, so a quick pass out and back doesn't flicker.
	let hideTimer: ReturnType<typeof setTimeout> | undefined
	const cancelHide = () => {
		if (hideTimer !== undefined) {
			clearTimeout(hideTimer)
		}
		hideTimer = undefined
	}
	const hideSoon = () => {
		if (hideTimer !== undefined) {
			return
		}
		hideTimer = setTimeout(() => {
			hideTimer = undefined
			if (drag === null && blockSel.length === 0 && !gutterBusy()) {
				showGutter(false)
			}
		}, 150)
	}
	cleanup.push(cancelHide)
	/** Whether (`x`, `y`) is in the band the gutter answers to: the editor's rows, from its left gutter to past its right edge. */
	const inBand = (x: number, y: number) => {
		const page = root.getBoundingClientRect()
		if (page.width === 0 && page.height === 0) {
			return false
		}
		const g = gutter()?.getBoundingClientRect()
		const left = Math.min(page.left - 72, g === undefined || g.width === 0 ? Infinity : g.left - 16)
		return x >= left && x <= page.right + 48 && y >= page.top - 4 && y <= page.bottom + 4
	}
	/** Where the pointer was last seen, so the gutter can find its block when the blocks move under a still pointer. */
	let pointerAt: { readonly x: number; readonly y: number } | null = null
	/** Puts the gutter beside the block now under the pointer: after a drop, an undo or a redo moves the blocks under it. */
	const followPointer = () => {
		if (!args.handles || drag !== null || pointerAt === null || !inBand(pointerAt.x, pointerAt.y)) {
			return placeGutter()
		}
		const id = blockAt(pointerAt.y, pointerAt.x)
		if (id === null) {
			placeGutter()
		} else {
			setHovered(id)
		}
	}
	on(document, "pointermove", (event) => {
		if (event.pointerType !== "touch") {
			pointerAt = { x: event.clientX, y: event.clientY }
		}
		if (!args.handles || drag !== null || marquee !== null || event.pointerType === "touch") {
			return
		}
		// while its menu is open the gutter stays put; focus left on the handle doesn't pin it
		if ((gutter()?.querySelector("[data-popup-open]") ?? null) !== null) {
			return
		}
		if (!inBand(event.clientX, event.clientY)) {
			return hideSoon()
		}
		cancelHide()
		// on the gutter itself, it stays with its block
		const target = nodeOf(event.target)
		const g = gutter()
		if (g !== null && target !== null && g.contains(target) && g.hasAttribute("data-visible")) {
			return
		}
		const id = blockAt(event.clientY, event.clientX)
		if (id === null) {
			return
		}
		setHovered(id)
		showGutter(true)
	})
	// typing puts the gutter away; the next move of the pointer brings it back
	on(root, "keydown", (event) => {
		if (inTable(event)) {
			return
		}
		if (
			!args.handles ||
			event.metaKey ||
			event.ctrlKey ||
			event.key === "Shift" ||
			event.key === "Alt" ||
			event.key === "Escape"
		) {
			return
		}
		if (drag !== null || blockSel.length > 0 || gutterBusy()) {
			return
		}
		cancelHide()
		showGutter(false)
	})
	// on a touch screen there's no hover: a tap in a block puts the gutter beside it
	on(root, "pointerup", (event) => {
		if (!args.handles || drag !== null || event.pointerType !== "touch") {
			return
		}
		const id = blockAt(event.clientY, event.clientX)
		if (id === null) {
			return
		}
		setHovered(id)
		showGutter(true)
	})
	on(document.documentElement, "pointerleave", (event) => {
		if (event.pointerType !== "touch") {
			hideSoon()
		}
	})

	const dropLine = () => document.getElementById(args.dropId)
	/** How far one level of nesting moves a block, in pixels. */
	const indentStep = () => 1.625 * (Number.parseFloat(getComputedStyle(root).fontSize) || 16)
	/**
	 * Where a drag at (`x`, `y`) lands: before a block (or at the end, `null`), in the column under
	 * the pointer (`null` outside columns), at a depth, with where to draw the line. Dragging right
	 * nests under the block above (into a toggle or a list); dragging left steps out. Undefined:
	 * where it is now.
	 */
	const dropAt = (
		x: number,
		y: number,
		ids: ReadonlyArray<string>,
		start: { readonly x: number; readonly base: number },
	): Drop | undefined => {
		const step = indentStep()
		/** the slot before `before`, measured from the element `node` the line is drawn along */
		const slot = (
			before: string | null,
			column: number | null,
			node: HTMLElement,
			lineY: number,
			right: number,
		): Drop | undefined => {
			const below = before === null ? undefined : byId.get(before)
			const range = dropDepths(doc, ids, before)
			// the slot takes the depth of the block below it; how far the pointer has moved across
			// since the pickup, past where this text starts, nests it deeper or steps it out
			const base = baseLeft(node)
			// a whole step across, not half of one, so a hand that drifts while dragging doesn't nest
			const across = x - start.x - (base - start.base)
			const shift = Math.sign(across) * Math.floor(Math.abs(across) / step)
			const level = Math.max(
				range.min,
				Math.min(range.max, (below === undefined ? 0 : indentOf(below)) + shift),
			)
			const left = base + level * step
			const next = moveBlocksTo(doc, ids, before, column, level)
			if (next === doc) {
				return undefined
			}
			return {
				before,
				column,
				depth: level,
				line: { y: lineY, left, width: Math.max(24, right - left) },
			}
		}
		const visible = visibleBlocks()
		/** A drop on a top-level block's left or right edge: a column beside it. */
		const edge = (block: Block, r: DOMRect): Drop | undefined => {
			if (y < r.top || y > r.bottom || indentOf(block) > 0 || ids.includes(block.id)) {
				return undefined
			}
			// the right edge is the block's last stretch and just past it; the left, the margin past its +
			// (nearer, a move across nests). Between two columns, the left one's right edge serves.
			const side =
				x >= r.right - 48 && x <= r.right + 24
					? "right"
					: (block.column ?? 0) === 0 && x <= r.left - 48 && x >= r.left - 160
						? "left"
						: null
			if (side === null || dropBeside(doc, ids, block.id, side) === doc) {
				return undefined
			}
			return {
				before: null,
				column: null,
				depth: 0,
				beside: { target: block.id, side },
				line: {
					y: r.top,
					left: side === "right" ? r.right + 4 : r.left - 7,
					width: 3,
					height: r.height,
				},
			}
		}
		for (const [k, { block, el: node }] of visible.entries()) {
			const r = node.getBoundingClientRect()
			const beside = edge(block, r)
			if (beside !== undefined) {
				return beside
			}
			// over the blocks being moved, the drop is where they are: only a change of depth moves them
			if (block.column === undefined) {
				if (y < r.top + r.height / 2) {
					return slot(block.id, null, node, r.top - 1, r.right)
				}
				continue
			}
			// a block in a column takes drops only under its own column
			const column = node.parentElement
			const box = column?.getBoundingClientRect()
			if (column === null || box === undefined || x < box.left || x > box.right) {
				continue
			}
			if (y < r.top + r.height / 2) {
				return slot(block.id, block.column, node, r.top - 1, r.right)
			}
			// below the column's last block, still beside the others: the end of this column
			const last = visible[k + 1]?.el.parentElement !== column
			const row = column.parentElement?.getBoundingClientRect()
			if (last && row !== undefined && y < row.bottom) {
				const after = doc[doc.findIndex((b) => b.id === block.id) + 1]
				return slot(after?.id ?? null, block.column, node, r.bottom + 1, r.right)
			}
		}
		const tail = visible.at(-1)
		if (tail === undefined) {
			return undefined
		}
		const end = tail.el.getBoundingClientRect()
		return slot(null, null, tail.el, end.bottom + 1, end.right)
	}
	const scroller = () => {
		let at: HTMLElement | null = root.parentElement
		while (at !== null) {
			const overflow = getComputedStyle(at).overflowY
			if ((overflow === "auto" || overflow === "scroll") && at.scrollHeight > at.clientHeight) {
				return at
			}
			at = at.parentElement
		}
		return null
	}
	/** How fast the page scrolls with the pointer at `y`: faster the nearer it is to an edge. */
	const edgeSpeed = (y: number) => {
		const box = scroller()
		const top = box === null ? 0 : Math.max(0, box.getBoundingClientRect().top)
		const bottom =
			box === null ? innerHeight : Math.min(innerHeight, box.getBoundingClientRect().bottom)
		const edge = Math.min(64, (bottom - top) / 4)
		if (y < top + edge) {
			return -Math.ceil(18 * Math.min(1, (top + edge - y) / edge))
		}
		if (y > bottom - edge) {
			return Math.ceil(18 * Math.min(1, (y - (bottom - edge)) / edge))
		}
		return 0
	}
	/** While the pointer rests near an edge during a drag, the page keeps scrolling. */
	let scrollFrame = 0
	const keepScrolling = (
		pointer: () => { readonly x: number; readonly y: number } | null,
		moved: () => void,
	) => {
		if (scrollFrame !== 0) {
			return
		}
		const tick = () => {
			scrollFrame = 0
			const at = pointer()
			if (at === null) {
				return
			}
			const speed = edgeSpeed(at.y)
			if (speed === 0) {
				return
			}
			const box = scroller() ?? document.scrollingElement
			const before = box?.scrollTop ?? 0
			box?.scrollBy({ top: speed })
			if ((box?.scrollTop ?? 0) !== before) {
				moved()
			}
			scrollFrame = requestAnimationFrame(tick)
		}
		scrollFrame = requestAnimationFrame(tick)
	}
	const stopScrolling = () => {
		if (scrollFrame !== 0) {
			cancelAnimationFrame(scrollFrame)
		}
		scrollFrame = 0
	}

	/** A lifted copy of the blocks a drag carries, which follows the pointer. */
	let ghost: HTMLElement | null = null
	const liftGhost = (ids: ReadonlyArray<string>) => {
		const first = nodes.get(ids[0] ?? "")?.el
		if (first === undefined) {
			return
		}
		const box = el("div", classOf(styles.ghost))
		box.setAttribute("aria-hidden", "true")
		// placed by its transform, from the wrap's left edge in either reading direction
		box.style.setProperty("left", "0px")
		box.style.setProperty("width", `${first.getBoundingClientRect().width}px`)
		box.style.setProperty("font-size", getComputedStyle(root).fontSize)
		let shown = 0
		for (const id of ids) {
			const node = nodes.get(id)?.el
			if (node === undefined || node.offsetParent === null || shown >= 4) {
				continue
			}
			const copy = node.cloneNode(true)
			if (!isHtmlElement(copy)) {
				continue
			}
			delete copy.dataset.dragging
			delete copy.dataset.selected
			copy.removeAttribute("id")
			for (const part of Array.from(copy.querySelectorAll("[id]"))) {
				part.removeAttribute("id")
			}
			for (const part of Array.from(copy.querySelectorAll("[contenteditable]"))) {
				part.removeAttribute("contenteditable")
			}
			box.append(copy)
			shown++
		}
		if (ids.length > 1) {
			const count = el("span", classOf(styles.ghostCount))
			count.textContent = String(ids.length)
			box.append(count)
		}
		wrap.append(box)
		ghost = box
	}
	const moveGhost = (x: number, y: number, grab: { readonly x: number; readonly y: number }) => {
		if (ghost === null) {
			return
		}
		const origin = wrap.getBoundingClientRect()
		ghost.style.setProperty(
			"transform",
			`translate3d(${Math.round(x - origin.left - grab.x)}px, ${Math.round(y - origin.top - grab.y)}px, 0)`,
		)
	}
	const dropGhost = () => {
		ghost?.remove()
		ghost = null
	}

	/** Blocks that changed place slide from where they were, so a move reads as one. */
	const placesBefore = () =>
		new Map(
			visibleBlocks().flatMap(({ block, el: node }) => {
				const r = node.getBoundingClientRect()
				return nearView(r) ? [[block.id, r] as const] : []
			}),
		)
	// slides still running: putting the editor away stops them, so none moves the handles of a page
	// shown after it (another editor can hold the same ids)
	const slides = new Set<Animation>()
	cleanup.push(() => {
		for (const slide of slides) {
			slide.cancel()
		}
	})
	const slideFrom = (was: ReadonlyMap<string, DOMRect>) => {
		if (reduced()) {
			return followPointer()
		}
		let slide: Animation | undefined
		// every place is read before any slide starts: a slide started between two reads makes the
		// next read lay out the whole page again, once per block
		const moves = visibleBlocks().flatMap(({ block, el: node }) => {
			const old = was.get(block.id)
			if (old === undefined) {
				return []
			}
			const now = node.getBoundingClientRect()
			const dx = old.left - now.left
			const dy = old.top - now.top
			return Math.abs(dx) < 1 && Math.abs(dy) < 1 ? [] : [{ node, dx, dy }]
		})
		for (const { node, dx, dy } of moves) {
			const moving = node.animate(
				[{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
				{ duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
			)
			slides.add(moving)
			void moving.finished.then(
				() => slides.delete(moving),
				() => slides.delete(moving),
			)
			slide = moving
		}
		// the gutter was measured mid-slide: once the blocks come to rest it goes beside the one under the pointer
		if (slide === undefined) {
			followPointer()
		} else {
			void slide.finished.then(followPointer, () => undefined)
		}
	}

	const endDrag = () => {
		if (drag !== null) {
			for (const id of drag.ids) {
				const node = nodes.get(id)?.el
				if (node !== undefined) {
					delete node.dataset.dragging
				}
			}
		}
		drag = null
		stopScrolling()
		dropGhost()
		const line = dropLine()
		if (line !== null) {
			line.style.setProperty("display", "none")
			delete line.dataset.shown
		}
		document.documentElement.style.removeProperty("cursor")
	}

	/** Shows the drop line where the drag lands now. */
	const placeDrop = () => {
		if (drag === null || drag.at === null) {
			return
		}
		const drop = dropAt(drag.at.x, drag.at.y, drag.ids, { x: drag.x, base: drag.base })
		drag.before = drop
		const line = dropLine()
		if (line === null) {
			return
		}
		if (drop === undefined || drop.line === null) {
			line.style.setProperty("display", "none")
			delete line.dataset.shown
			return
		}
		const origin = wrap.getBoundingClientRect()
		// a line that turns (across to down an edge) jumps rather than glides
		const vertical = drop.line.height !== undefined
		const first =
			line.dataset.shown === undefined || (line.dataset.vertical !== undefined) !== vertical
		if (vertical) {
			line.dataset.vertical = ""
		} else {
			delete line.dataset.vertical
		}
		line.style.setProperty("display", "block")
		line.style.setProperty("top", "0px")
		line.style.setProperty("left", "0px")
		// the line glides from slot to slot; where it first appears, it just appears
		line.style.setProperty(
			"transition",
			first || reduced()
				? "none"
				: "transform 90ms cubic-bezier(0.23, 1, 0.32, 1), width 90ms cubic-bezier(0.23, 1, 0.32, 1)",
		)
		line.style.setProperty(
			"transform",
			`translate3d(${Math.round(drop.line.left - origin.left)}px, ${Math.round(drop.line.y - origin.top - 1)}px, 0)`,
		)
		line.style.setProperty("width", `${Math.round(drop.line.width)}px`)
		// across between blocks, or down a block's edge
		line.style.setProperty(
			"height",
			drop.line.height === undefined ? "" : `${Math.round(drop.line.height)}px`,
		)
		line.dataset.shown = ""
	}

	on(
		document,
		"mousedown",
		(event) => {
			// a press on the handle keeps the caret and the text where they are, and doesn't open the menu
			// yet: a press may become a drag, so the menu opens as the press lifts without one
			const target = elementOf(event.target)
			const g = gutter()
			// the handle itself, not the block menu that opens inside it
			const handle =
				(target?.closest?.("[data-menu-popup]") ?? null) === null
					? (target?.closest?.("[data-block-handle]") ?? null)
					: null
			if (handle !== null && g !== null && g.contains(handle) && event.button === 0) {
				event.preventDefault()
				event.stopPropagation()
			}
		},
		{ capture: true },
	)
	on(
		document,
		"pointerdown",
		(event) => {
			const target = elementOf(event.target)
			const g = gutter()
			// the handle itself, not the block menu that opens inside it
			const handle =
				(target?.closest?.("[data-menu-popup]") ?? null) === null
					? (target?.closest?.("[data-block-handle]") ?? null)
					: null
			if (
				handle === null ||
				g === null ||
				!g.contains(handle) ||
				event.button !== 0 ||
				hovered === null ||
				!event.isPrimary
			) {
				return
			}
			// the handle drags on a press; its menu opens on a click without a drag
			const ids = blockSel.includes(hovered) ? blockSel : [hovered]
			const node = nodes.get(hovered)?.el
			const box = node?.getBoundingClientRect()
			drag = {
				x: event.clientX,
				y: event.clientY,
				ids: withChildren(doc, ids),
				shift: event.shiftKey,
				active: false,
				before: undefined,
				pointer: event.pointerId,
				base: node === undefined ? event.clientX : baseLeft(node),
				at: null,
				grab: {
					x: box === undefined ? 12 : Math.max(0, Math.min(40, event.clientX - box.left)),
					y: box === undefined ? 12 : Math.max(0, Math.min(24, event.clientY - box.top)),
				},
			}
		},
		{ capture: true },
	)
	on(document, "pointermove", (event) => {
		if (drag === null || event.pointerId !== drag.pointer) {
			return
		}
		if (!drag.active) {
			if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) {
				return
			}
			drag.active = true
			for (const id of drag.ids) {
				const node = nodes.get(id)?.el
				if (node !== undefined) {
					node.dataset.dragging = ""
				}
			}
			document.documentElement.style.setProperty("cursor", "grabbing")
			document.getSelection()?.removeAllRanges()
			showGutter(false)
			liftGhost(drag.ids)
		}
		event.preventDefault()
		drag.at = { x: event.clientX, y: event.clientY }
		moveGhost(event.clientX, event.clientY, drag.grab)
		placeDrop()
		// near an edge, the page scrolls, and keeps scrolling while the pointer rests there
		keepScrolling(() => drag?.at ?? null, placeDrop)
	})
	const finishDrag = (event: PointerEvent) => {
		if (drag === null || event.pointerId !== drag.pointer) {
			return
		}
		const { active, before, ids, shift } = drag
		endDrag()
		const id = hovered
		if (!active) {
			if (id === null || event.type === "pointercancel") {
				return
			}
			if (shift && blockSel.length > 0 && blockAnchor !== null) {
				selectBlocks(blocksBetween(blockAnchor, id), blockAnchor, id)
				return
			}
			if (!blockSel.includes(id)) {
				selectBlocks([id], id)
			}
			openBlockMenu(id)
			return
		}
		event.preventDefault()
		if (before === undefined || event.type === "pointercancel") {
			return
		}
		const was = placesBefore()
		rearrange(
			before.beside === undefined
				? moveBlocksTo(doc, ids, before.before, before.column, before.depth)
				: dropBeside(doc, ids, before.beside.target, before.beside.side),
			"move",
		)
		// what moved stays chosen, so the next key (a move, a delete, Escape) acts on it
		const moved = ids.filter((x) => byId.has(x))
		if (moved.length > 0) {
			root.focus({ preventScroll: true })
			document.getSelection()?.removeAllRanges()
			selectBlocks(moved, moved[0] ?? null, moved.at(-1) ?? null)
		}
		// the handles, though, go to whatever block came to rest under the pointer
		slideFrom(was)
	}
	on(document, "pointerup", finishDrag)
	on(document, "pointercancel", finishDrag)
	// the press on the handle opened its menu as it lifted: the click that follows doesn't toggle it shut
	on(
		document,
		"click",
		(event) => {
			const target = elementOf(event.target)
			const g = gutter()
			// the handle itself, not the block menu that opens inside it
			const handle =
				(target?.closest?.("[data-menu-popup]") ?? null) === null
					? (target?.closest?.("[data-block-handle]") ?? null)
					: null
			if (handle !== null && g !== null && g.contains(handle) && event.detail > 0) {
				event.preventDefault()
				event.stopPropagation()
			}
		},
		{ capture: true },
	)
	on(document, "keydown", (event) => {
		if (drag !== null && event.key === "Escape" && !event.defaultPrevented) {
			endDrag()
		}
	})
	// Escape out of the block menu leaves its blocks chosen, with the keys back in the editor
	on(
		document,
		"keydown",
		(event) => {
			const target = elementOf(event.target)
			if (
				event.key !== "Escape" ||
				blockSel.length === 0 ||
				(target?.closest?.("[data-menu-popup]") ?? null) === null ||
				!(gutter()?.contains(target) ?? false)
			) {
				return
			}
			requestAnimationFrame(() => {
				if (document.activeElement !== blockMenuTrigger() || blockSel.length === 0) {
					return
				}
				root.focus({ preventScroll: true })
				document.getSelection()?.removeAllRanges()
			})
		},
		{ capture: true },
	)

	// ---- choosing blocks with a rectangle dragged from the margin ----

	let marquee: {
		readonly x: number
		readonly y: number
		readonly scrollY: number
		readonly pointer: number
		box: HTMLElement | null
		at: { x: number; y: number } | null
	} | null = null
	const scrollTopOf = () => (scroller() ?? document.scrollingElement)?.scrollTop ?? 0
	const interactive =
		"button, a, input, textarea, select, label, [role=button], [role=link], [role=menu], [role=menuitem], [role=dialog], [role=tab], [role=option], [role=textbox], [role=slider], [contenteditable='true'], [data-database-for], [data-comment-bubble]"
	const drawMarquee = () => {
		if (marquee === null || marquee.at === null) {
			return
		}
		const origin = wrap.getBoundingClientRect()
		// where it started, carried along as the page scrolls
		const startY = marquee.y - (scrollTopOf() - marquee.scrollY)
		const top = Math.min(startY, marquee.at.y)
		const bottom = Math.max(startY, marquee.at.y)
		const left = Math.min(marquee.x, marquee.at.x)
		const right = Math.max(marquee.x, marquee.at.x)
		if (marquee.box === null) {
			marquee.box = el("div", classOf(styles.marquee))
			marquee.box.setAttribute("aria-hidden", "true")
			marquee.box.style.setProperty("left", "0px")
			wrap.append(marquee.box)
		}
		marquee.box.style.setProperty(
			"transform",
			`translate3d(${Math.round(left - origin.left)}px, ${Math.round(top - origin.top)}px, 0)`,
		)
		marquee.box.style.setProperty("width", `${Math.round(right - left)}px`)
		marquee.box.style.setProperty("height", `${Math.round(bottom - top)}px`)
		// every block the rectangle's rows cross, the way a column of text is chosen
		const chosen = visibleBlocks()
			.filter(({ el: node }) => {
				const r = node.getBoundingClientRect()
				return r.bottom > top && r.top < bottom
			})
			.map((v) => v.block.id)
		if (chosen.join() !== blockSel.join()) {
			if (chosen.length === 0) {
				clearBlocks()
			} else {
				blockSel = chosen
				blockAnchor = chosen[0] ?? null
				blockFocus = chosen.at(-1) ?? null
				markSelected()
				report({ _tag: "SelectedBlocks", blocks: chosen })
			}
		}
	}
	on(document, "pointerdown", (event) => {
		if (
			!args.handles ||
			event.button !== 0 ||
			event.pointerType === "touch" ||
			!event.isPrimary ||
			drag !== null
		) {
			return
		}
		const target = elementOf(event.target)
		if (
			target === null ||
			target.closest?.(interactive) !== null ||
			gutter()?.contains(target) === true
		) {
			return
		}
		const page = root.getBoundingClientRect()
		const area = scroller()?.getBoundingClientRect() ?? { left: 0, right: innerWidth }
		// beside the text, in the page's margin (not as far as a panel beside it), within the rows the document spans
		const inMargin =
			(event.clientX < page.left && event.clientX > page.left - 200) ||
			(event.clientX > page.right && event.clientX < page.right + 200)
		if (
			!inMargin ||
			event.clientX < area.left ||
			event.clientX > area.right ||
			event.clientY < page.top - 24 ||
			event.clientY > page.bottom + 48
		) {
			return
		}
		marquee = {
			x: event.clientX,
			y: event.clientY,
			scrollY: scrollTopOf(),
			pointer: event.pointerId,
			box: null,
			at: null,
		}
	})
	on(document, "pointermove", (event) => {
		if (marquee === null || event.pointerId !== marquee.pointer) {
			return
		}
		if (
			marquee.at === null &&
			Math.hypot(event.clientX - marquee.x, event.clientY - marquee.y) < 4
		) {
			return
		}
		event.preventDefault()
		if (marquee.at === null) {
			document.getSelection()?.removeAllRanges()
			root.focus({ preventScroll: true })
			showGutter(false)
		}
		marquee.at = { x: event.clientX, y: event.clientY }
		drawMarquee()
		keepScrolling(() => marquee?.at ?? null, drawMarquee)
	})
	const endMarquee = (event: PointerEvent) => {
		if (marquee === null || event.pointerId !== marquee.pointer) {
			return
		}
		const dragged = marquee.at !== null
		marquee.box?.remove()
		marquee = null
		stopScrolling()
		if (!dragged) {
			return
		}
		document.getSelection()?.removeAllRanges()
		const focus = blockFocus
		if (focus !== null) {
			setHovered(focus)
			showGutter(true)
		}
	}
	on(document, "pointerup", endMarquee)
	on(document, "pointercancel", endMarquee)
	// the text doesn't get chosen as well while the rectangle is drawn
	on(document, "selectstart", (event) => {
		if (marquee !== null || (drag !== null && drag.active)) {
			event.preventDefault()
		}
	})
	on(document, "mousedown", (event) => {
		// a press on the page below the last block writes after it, on a new line when it needs one
		const under = nodeOf(event.target)
		if (
			event.button === 0 &&
			under !== null &&
			root.isContentEditable &&
			(under === root || (isElement(under) && under.contains(root)))
		) {
			const page = root.getBoundingClientRect()
			// below every column's foot, too
			const foot = Math.max(
				...visibleBlocks().map(({ el: node }) => node.getBoundingClientRect().bottom),
			)
			if (event.clientY > foot && event.clientX >= page.left && event.clientX <= page.right) {
				event.preventDefault()
				writeAtEnd()
				return
			}
		}
	})
	on(document, "mousedown", (event) => {
		// a press outside the editor and its parts lets go of the chosen blocks
		const target = nodeOf(event.target)
		if (blockSel.length > 0 && target !== null && !wrap.contains(target)) {
			clearBlocks()
		}
	})

	on(root, "focus", () => {
		focused = true
		placeholders()
	})
	on(root, "blur", () => {
		focused = false
		resting = []
		pendingMarks = null
		placeholders()
	})

	// The selection is read once a frame after it changes. A shortcut that acts on it (Mod+K) can come
	// sooner than that frame, so it flushes the pending read first.
	const syncSelection = () => {
		if (frame === 0) {
			return
		}
		cancelAnimationFrame(frame)
		frame = 0
		readSelection()
	}
	const readSelection = () => {
		const sel = read()
		if (sel === null) {
			return
		}
		// keep the caret inside a block's text, not beside it
		const anchor = document.getSelection()?.anchorNode ?? null
		if (isCollapsed(sel) && anchor !== null && root.contains(anchor)) {
			const container = containerOf(sel.anchor.block)
			const block = byId.get(sel.anchor.block)
			if (
				container !== null &&
				block !== undefined &&
				isTextBlock(block) &&
				!container.contains(anchor)
			) {
				write(sel)
			}
		}
		if (JSON.stringify(sel) === JSON.stringify(selection) && focused) {
			return
		}
		if (JSON.stringify(sel) !== JSON.stringify(selection)) {
			pendingMarks = null
		}
		selection = sel
		report({ _tag: "Selected", selection: sel })
		follow()
	}
	on(document, "selectionchange", () => {
		// a caret put in the text (by a click, a tap or a script) ends the rest after a second Escape
		const selection = document.getSelection()
		const range =
			resting.length > 0 && selection !== null && selection.rangeCount > 0
				? selection.getRangeAt(0)
				: null
		if (range !== null && root.contains(range.startContainer)) {
			resting = []
		}
		if (frame !== 0) {
			return
		}
		frame = requestAnimationFrame(() => {
			frame = 0
			readSelection()
		})
	})
	// a part is placed as it opens (the host shows popovers after the Mount hears its args)
	on(
		document,
		"toggle",
		(event) => {
			const id = elementOf(event.target)?.id
			if (
				event.newState === "open" &&
				(id === args.menuId || id === args.toolbarId || id === args.asideId)
			) {
				place()
			}
		},
		{ capture: true },
	)
	const replace = () => {
		place()
		highlight()
	}
	on(window, "scroll", replace, { capture: true, passive: true })
	// the person scrolling: the page is drawn whole first
	on(window, "wheel", () => {}, { capture: true, passive: true })
	on(window, "touchmove", () => {}, { capture: true, passive: true })
	on(window, "resize", replace, { passive: true })
	// a phone's keyboard coming up or going
	if (window.visualViewport !== null) {
		on(window.visualViewport, "resize", replace, { passive: true })
		on(window.visualViewport, "scroll", replace, { passive: true })
	}

	// ---- the component's args ----

	const documentChange = (next: EditorArgs, json: string): Arrival | undefined => {
		if (revision === undefined) {
			return json === lastArgsJson ? undefined : echoes.includes(json) ? "echo" : "replace"
		}
		const state = next.sync
		if (state === undefined) {
			return undefined
		}
		const token = state.acknowledged
		if (state.revision > revision) {
			return token === undefined ? "replace" : undefined
		}
		return token?.session === session &&
			token.revision === revision &&
			token.sequence === sequence &&
			sequence > 0
			? "acknowledge"
			: undefined
	}

	// the place the find bar was last on: its key
	let lastCurrentFound: string | null = null
	const update = (next: EditorArgs, discardComposition = false) => {
		const incomingRevision = next.sync?.revision
		if (revision !== undefined && incomingRevision !== undefined && incomingRevision < revision) {
			return
		}
		args = next
		const json = JSON.stringify(next.blocks)
		const change = documentChange(next, json)
		if (
			(change !== undefined && change !== "echo") ||
			(next.select !== null && next.select.nonce !== lastNonce)
		) {
			drawRest()
		}
		if (composing) {
			pendingArgs = next
			if (revision === undefined && json === JSON.stringify(doc)) {
				lastArgsJson = json
				pendingReplacement = null
			} else if (
				change === "replace" &&
				(incomingRevision ?? 0) >= (pendingReplacement?.sync?.revision ?? 0)
			) {
				pendingReplacement = next
			}
			return
		}
		if (change === "echo") {
			lastArgsJson = json
			echoes.splice(0, echoes.indexOf(json) + 1)
		} else if (change !== undefined) {
			const arrival =
				change === "replace" ? arrivalOf(doc, next, { own: lastOwn, placed: lastPlaced }) : change
			if (arrival === "picked") {
				lastOwn = next.own?.number ?? lastOwn
			}
			if (next.placed !== undefined) {
				lastPlaced = Math.max(lastPlaced, next.placed)
			}
			lastArgsJson = json
			echoes.length = 0
			if (revision !== undefined && incomingRevision !== undefined && change === "replace") {
				revision = incomingRevision
			}
			const changed = json !== JSON.stringify(doc)
			if (changed || discardComposition) {
				// a stored picture takes its preview's place everywhere, undo and redo too, so going back
				// never shows the preview again; that swap alone isn't a step to undo
				const stored = storedPictures(doc, next.blocks)
				if (stored.size > 0) {
					for (const stack of [undo, redo]) {
						stack.splice(
							0,
							stack.length,
							...stack.map((snapshot) => ({
								...snapshot,
								blocks: swapPictures(snapshot.blocks, stored),
							})),
						)
					}
				}
				// a save's echo, saying what the editor says, is no step to undo: one history across saves.
				// Someone else's words arriving clear undo and redo: see historyOnArrival
				const wordsChanged =
					changed &&
					// the page keeps its own addresses as paths: one pasted whole comes back short
					!sameWords(doc, next.blocks, location.origin) &&
					(stored.size === 0 || JSON.stringify(swapPictures(doc, stored)) !== json)
				// a menu can change what words do not say (a color): a step of the reader's all the same
				if (stepOnArrival(arrival, arrival === "picked" ? changed : wordsChanged) === "Push") {
					undo.push({ blocks: doc, selection })
					if (undo.length > 300) {
						undo.shift()
					}
					redo.length = 0
					lastKind = "place"
				}
				if (historyOnArrival(arrival, wordsChanged) === "Clear") {
					undo.length = 0
					redo.length = 0
					lastKind = ""
				}
				const keep = focused ? read() : null
				const was = doc
				if (changed) {
					doc = ensureLine(next.blocks)
				}
				if (discardComposition) {
					nodes.clear()
				}
				draw()
				if (
					keep !== null &&
					keep.anchor.block !== "" &&
					byId.has(keep.anchor.block) &&
					byId.has(keep.focus.block)
				) {
					const line = byId.get(keep.anchor.block)
					const at = doc.findIndex((block) => block.id === line?.id)
					// pasted on the last line and drawn as a card, there is nowhere under it to write on
					if (
						line === undefined ||
						line.id !== pastedLink ||
						isTextBlock(line) ||
						doc.slice(at + 1).some(isTextBlock)
					) {
						write(caretBeside(keep))
					} else {
						// of one step with the paste: one Cmd+Z takes out both
						const under = lineAfter(doc, line.id)
						pastedLink = null
						doc = under.blocks
						draw()
						write({ anchor: under.caret, focus: under.caret })
						emit()
					}
				} else if (keep !== null) {
					// the caret's block went: it goes to the change, not to the top of the page
					const caret = caretAtChange(was, doc, null)
					if (caret !== null) {
						write(caret)
					}
				}
				// a view shown as its text by a button that went with it: the caret goes to that text
				const opened = doc.find(
					(block) =>
						block.type === "code" &&
						was.some(
							(before) =>
								before.id === block.id &&
								before.type === "database" &&
								JSON.stringify(asWritten(before).content) === JSON.stringify(block.content),
						),
				)
				if (
					opened !== undefined &&
					(document.activeElement === null || document.activeElement === document.body)
				) {
					caretAtEnd(opened.id)
				}
				if (pressedCard && arrival === "own") {
					pressedCard = false
					// the pressed button went with its card: the text has the keys now, so Cmd+Z takes the press back
					if (document.activeElement === null || document.activeElement === document.body) {
						const caret = caretAtChange(was, doc, null)
						root.focus({ preventScroll: true })
						if (caret !== null) {
							write(caret)
						}
					}
				}
			}
		}
		if (next.select !== null && next.select.nonce !== lastNonce) {
			lastNonce = next.select.nonce
			clearBlocks()
			root.focus({ preventScroll: true })
			if (next.select.cell !== undefined) {
				lastCell = { block: next.select.range.focus.block, ...next.select.cell }
			}
			write(next.select.range)
			// the link was kept as it is: nothing in its line changed to close the menu by
			if (trigger?.kind === "link" && next.trigger === null) {
				setTrigger(null)
			}
			// a line added by + at the foot of the view comes into it
			nodes.get(next.select.range.focus.block)?.el.scrollIntoView({ block: "nearest" })
			report({ _tag: "Selected", selection: next.select.range })
			flushPicked()
			if (next.select.slash === true) {
				const at = next.select.range.focus
				setTrigger({ kind: "slash", block: at.block, from: Math.max(0, at.offset - 1), query: "" })
			}
		}
		if (next.pickFiles !== null && next.pickFiles.nonce !== lastPick) {
			lastPick = next.pickFiles.nonce
			pickFor(next.pickFiles.block, next.pickFiles.accept)
		}
		paintUploads()
		// chosen blocks that are gone are no longer chosen
		if (blockSel.some((id) => !byId.has(id))) {
			const kept = blockSel.filter((id) => byId.has(id))
			if (kept.length === 0) {
				clearBlocks()
			} else {
				selectBlocks(kept, kept[0] ?? null, kept.at(-1) ?? null)
			}
		}
		watchLayer()
		// the find bar's places are in blocks drawn: the rest of a long page is drawn for them
		if ((next.found?.length ?? 0) > 0) {
			drawRest()
		}
		follow()
		// the match the bar is on comes into view, once for each time it moves
		const current = next.found?.find((place) => place.current)?.range
		const currentKey =
			current === undefined
				? null
				: `${current.anchor.block}:${current.anchor.offset}:${current.focus.offset}`
		if (currentKey !== lastCurrentFound) {
			lastCurrentFound = currentKey
			const spot = current === undefined ? null : domRange(current)
			const start = spot?.startContainer
			;(start !== undefined && isElement(start) ? start : start?.parentElement)?.scrollIntoView({
				block: "center",
			})
		}
		// the menu's active option stays in view as the arrow keys move it
		if (next.menuOpen) {
			requestAnimationFrame(() => {
				const active = root.getAttribute("aria-activedescendant")
				const option = active === null ? null : document.getElementById(active)
				option?.scrollIntoView({ block: "nearest" })
			})
		}
	}

	// What was pressed and typed in the page's first copy before this editor was live: the moment the
	// editor shows (the render after "Live", before the next key is handled), the caret goes where it
	// was and the held typing is written
	const shows = new MutationObserver(() => takeEarly())
	const takeEarly = () => {
		if (root.offsetParent === null) {
			return
		}
		shows.disconnect()
		shown = true
		for (const [id, { el: node }] of nodes) {
			node.id = blockElementId(id)
		}
		const page: EarlyGlobal = globalThis
		const early = page.__editorEarlyInput
		if (early === undefined || early.taken || early.editor !== root.dataset.editor) {
			return
		}
		early.taken = true
		drawRest()
		const edit = replayEarly(doc, early)
		if (edit === null) {
			return
		}
		root.focus({ preventScroll: true })
		if (early.edits.length > 0) {
			record("typing")
			doc = ensureLine(settleColumns(doc, edit.blocks))
			draw()
			emit()
		}
		write({ anchor: edit.caret, focus: edit.caret })
		follow()
		reveal()
	}

	if (doc.length > FIRST_BLOCKS) {
		// the rest after the first blocks have been painted
		undrawn = { from: FIRST_BLOCKS, to: doc.length }
		requestAnimationFrame(drawLater)
	}
	draw()
	watchLayer()
	report({ _tag: "Live" })
	shows.observe(root, { attributes: true, attributeFilter: ["class", "style"] })
	return {
		update,
		destroy: () => {
			undrawn = null
			afterDrawn = null
			clearTimeout(restTimer)
			for (const undoListener of cleanup) {
				undoListener()
			}
			if (frame !== 0) {
				cancelAnimationFrame(frame)
			}
			if (layoutFrame !== 0) {
				cancelAnimationFrame(layoutFrame)
			}
			shows.disconnect()
			endDrag()
			args = { ...args, held: null }
			highlight()
		},
	}
}

/**
 * Attaches the editor to its contenteditable root. Reports each edit, selection change, trigger
 * (a typed `/` or `@`) and the keys a menu needs, for as long as the element lives.
 */
export const AttachEditor = /* @__PURE__ */ Mount.makeStream(
	"Editor.Attach",
	{ args: EditorArgs },
	(root: HTMLElement, initial, changes) =>
		Stream.callback<EditorReport>(
			Effect.fnUntraced(function* (queue) {
				const session = yield* Effect.acquireRelease(
					Effect.sync(() => createSession(root, initial, (r) => Queue.offerUnsafe(queue, r))),
					(s) => Effect.sync(() => s.destroy()),
				)
				yield* Stream.runForEach(changes, (args) => Effect.sync(() => session.update(args))).pipe(
					Effect.forkScoped,
				)
			}),
		),
)
