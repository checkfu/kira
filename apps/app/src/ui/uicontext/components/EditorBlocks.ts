import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { touchArea } from "./touch.stylex.ts"
import { FencedText } from "./CodeText.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	family,
} from "./tokens.stylex.ts"
import {
	columnRuns,
	headingsOf,
	indentOf,
	isListLike,
	folds,
	numbering,
	imageSrc,
	isMath,
	isPerson,
	mediaSrc,
	frameSrc,
	plainText,
	safeHref,
	tableRows,
} from "./Blocks.ts"
import type { Block, Inline, Mark, MentionRef } from "./Blocks.ts"
import { parseTex } from "./Tex.ts"
import type { Tex } from "./Tex.ts"
import { editor } from "./editor.stylex.ts"
import { iconStroke } from "./IconStroke.ts"
import { labels } from "./Locale.ts"
import { editorBlocksLabels } from "./locale/en/editorBlocks.ts"

const { t } = labels(editorBlocksLabels)

// How Editor's blocks look, shared by the static copy (server, tests, read-only) and the live
// editor's Mount, so the page doesn't shift when the editor takes over. `BlocksView` is also the
// read-only renderer apps use for a comment or a description someone can't edit.

/** a pointer that hovers: without one, what hovering would show is always there */
const hovers = "@media (hover: hover) and (pointer: fine)"

export const blockStyles = stylex.create({
	doc: {
		color: color.fg,
		fontSize: editor.body,
		lineHeight: editor.lineHeight,
		overflowWrap: "anywhere",
		caretColor: color.fg,
		outline: { default: "none", ":focus": "2px solid transparent" },
		display: "flex",
		flexDirection: "column",
		gap: editor.gap,
	},
	compact: { fontSize: editor.bodyCompact },
	block: {
		position: "relative",
		margin: 0,
		paddingBlock: "3px",
		paddingInline: 0,
		minHeight: "1.5em",
		whiteSpace: "pre-wrap",
		fontWeight: weight.regular,
		fontSize: "1em",
		borderRadius: corner.tag,
		// a block chosen with Escape or its handle, and the blocks a drag carries
		backgroundColor: { default: null, ":is([data-selected])": tint.infoSoft },
		opacity: { default: null, ":is([data-dragging])": 0.35 },
		// choosing shows at once, as a text selection does: Mod+A on a long page would start a fade per block
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	text: {
		position: "relative",
		display: "block",
		minHeight: "1.5em",
		outline: { default: "none", ":focus": "2px solid transparent" },
		"::before": {
			content: "attr(data-placeholder)",
			// one line inside the block: a long hint on a phone ends in "…" rather than running off the page
			position: "absolute",
			insetInlineStart: 0,
			insetInlineEnd: 0,
			overflow: "hidden",
			textOverflow: "ellipsis",
			color: color.faint,
			pointerEvents: "none",
			whiteSpace: "nowrap",
		},
	},
	h1: {
		fontSize: editor.h1,
		fontWeight: weight.semibold,
		lineHeight: leading.title,
		marginTop: "0.9em",
		letterSpacing: tracking.display,
	},
	h2: {
		fontSize: editor.h2,
		fontWeight: weight.semibold,
		lineHeight: leading.label,
		marginTop: "0.8em",
		letterSpacing: tracking.title,
	},
	h3: {
		fontSize: editor.h3,
		fontWeight: weight.semibold,
		lineHeight: leading.label,
		marginTop: "0.6em",
		letterSpacing: tracking.title,
	},
	first: { marginTop: 0 },
	// a synced block's line down its side: it reaches into the gaps, so a run of blocks reads as one
	synced: {
		position: "relative",
		"::after": {
			content: '""',
			position: "absolute",
			insetInlineStart: `calc(-1 * ${space.sm})`,
			insetBlock: `calc(-0.5 * ${editor.gap})`,
			width: 2,
			borderRadius: corner.pill,
			backgroundColor: color.warning,
			opacity: 0.6,
			pointerEvents: "none",
		},
	},
	listItem: { paddingInlineStart: editor.marker },
	// the ul or ol around a run of list blocks in the read-only view: lays its items out as the page does
	listGroup: {
		display: "flex",
		flexDirection: "column",
		gap: editor.gap,
		margin: 0,
		padding: 0,
		listStyleType: "none",
	},
	list: {
		"::before": {
			position: "absolute",
			insetInlineStart: 0,
			width: editor.marker,
			textAlign: "center",
			color: color.fg,
		},
	},
	bullet0: { "::before": { content: '"•"', transform: "scale(1.4)" } },
	bullet1: { "::before": { content: '"◦"', transform: "scale(1.4)" } },
	bullet2: { "::before": { content: '"▪"', transform: "scale(0.9)" } },
	iconBullet: { "::before": { content: '""' } },
	number: { "::before": { content: 'attr(data-number) "."', fontVariantNumeric: "tabular-nums" } },
	marker: {
		position: "absolute",
		top: "3px",
		insetInlineStart: 0,
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		width: editor.marker,
		height: "1.5em",
		userSelect: "none",
	},
	// a to-do's marker is the label of its check box: on a touch screen it takes taps 44px around
	checkMarker: {
		cursor: "pointer",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	check: {
		width: "1.05em",
		height: "1.05em",
		margin: 0,
		accentColor: color.accent,
		cursor: "pointer",
	},
	// a box only drawn, not to press (a read-only page's)
	checkDrawn: { cursor: "default" },
	done: {
		color: color.faint,
		textDecorationLine: "line-through",
		textDecorationColor: color.lineStrong,
	},
	toggleButton: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: "1.25em",
		height: "1.25em",
		padding: 0,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontSize: "0.75em",
		cursor: "pointer",
		rotate: { default: "0deg", ":dir(rtl)": "180deg" },
		transitionProperty: "rotate, background-color",
		transitionDuration: `${motion.move}, ${motion.fast}`,
		transitionTimingFunction: `${motion.easeOut}, ${motion.ease}`,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	toggleOpen: { rotate: "90deg" },
	// a heading inside its disclosure's summary: the summary carries its size and spacing
	foldHeading: {
		display: "inline",
		margin: 0,
		fontSize: "inherit",
		fontWeight: "inherit",
		lineHeight: "inherit",
	},
	toggleGroup: { display: "block" },
	toggleSummary: {
		listStyleType: "none",
		// a finger gets a whole row
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		cursor: "pointer",
		borderRadius: `calc(${corner.control} - 2px)`,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		"::-webkit-details-marker": { display: "none" },
	},
	// the arrow turns down while its disclosure is open
	toggleArrow: {
		transitionProperty: "rotate",
		transitionDuration: motion.move,
		transitionTimingFunction: motion.easeOut,
		rotate: { default: null, ":is(details[open] > summary > span > span)": "90deg" },
	},
	quote: {
		paddingInlineStart: "0.9em",
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.lineStrong,
		color: color.muted,
		marginBlock: space.xs,
	},
	callout: {
		display: "flex",
		gap: "0.6em",
		paddingBlock: space.lg,
		paddingInline: space.xl,
		borderRadius: `calc(${corner.popover} - 4px)`,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		marginBlock: space.xs,
	},
	calloutIcon: { flexShrink: 0, userSelect: "none", lineHeight: leading.body },
	calloutText: { flexGrow: 1, minWidth: 0 },
	code: {
		marginBlock: space.xs,
		paddingBlockStart: 32,
		paddingBlockEnd: space.xl,
		paddingInline: space.xl,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		fontSize: "0.85em",
		lineHeight: leading.prose,
		tabSize: 2,
		overflowX: "auto",
		whiteSpace: "pre",
	},
	codeLabel: {
		position: "absolute",
		top: space.md,
		insetInlineStart: space.xl,
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		color: color.faint,
		userSelect: "none",
	},
	// the live editor's language list: reads as the label until hovered or focused
	codeLanguage: {
		appearance: "none",
		marginBlock: `calc(-1 * ${space.xxs})`,
		marginInline: `calc(-1 * ${space.sm})`,
		paddingBlock: space.xxs,
		paddingInline: space.sm,
		minBlockSize: { default: 0, "@media (pointer: coarse)": density.control },
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
			":focus-visible": color.hover,
		},
		color: {
			default: color.faint,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
			":focus-visible": color.fg,
		},
		fontFamily: "inherit",
		fontSize: "inherit",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	divider: { minHeight: 0, paddingBlock: "10px", cursor: "default" },
	/** a run of blocks side by side: one row of columns, stacked on a narrow screen */
	columns: {
		display: "flex",
		flexDirection: { default: "row", "@media (max-width: 639px)": "column" },
		alignItems: "flex-start",
		// wide enough for a column's + and handle to sit in the gap beside it, clear of the text
		gap: { default: `calc(2 * ${density.control})`, "@media (max-width: 639px)": 0 },
		minWidth: 0,
	},
	column: {
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: 0,
		minWidth: 0,
		width: { default: null, "@media (max-width: 639px)": "100%" },
	},
	tocBlock: { cursor: "default", paddingBlock: space.xxs },
	// a table: with a mouse, its + rows and columns show over the page on hover and take no room; a
	// touch screen keeps room below for the row's +. Read-only too, so nothing moves when the editor goes live
	tableBlock: {
		cursor: "default",
		paddingBlockStart: space.xs,
		paddingBlockEnd: { default: "28px", "@media (hover: hover) and (pointer: fine)": space.xs },
		whiteSpace: "normal",
	},
	tableFrame: { position: "relative", width: "fit-content", maxWidth: "100%" },
	tableScroll: { overflowX: "auto", maxWidth: "100%" },
	table: { borderCollapse: "collapse", fontSize: "0.95em", lineHeight: leading.body },
	cell: {
		minWidth: 120,
		maxWidth: 320,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		verticalAlign: "top",
		textAlign: "start",
		fontWeight: weight.regular,
		// the cell being written in
		boxShadow: { default: null, ":focus-within": `inset 0 0 0 ${stroke.focus} ${color.focusRing}` },
	},
	headCell: { backgroundColor: color.raised, fontWeight: weight.semibold },
	cellText: {
		minHeight: "1.5em",
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		outline: "none",
		cursor: "text",
	},
	// the + below and beside a table: quiet until the table is under the pointer
	tableAdd: {
		position: "absolute",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.base,
		lineHeight: leading.solid,
		cursor: "pointer",
		userSelect: "none",
		opacity: {
			default: 1,
			"@media (hover: hover) and (pointer: fine)": {
				default: 0,
				[stylex.when.ancestor(":hover")]: 1,
				":focus-visible": 1,
			},
		},
		// hidden, it lies over the line below without catching its clicks
		pointerEvents: {
			default: null,
			"@media (hover: hover) and (pointer: fine)": {
				default: "none",
				[stylex.when.ancestor(":hover")]: "auto",
				":focus-visible": "auto",
			},
		},
		zIndex: 1,
		transitionProperty: "opacity, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	tableAddRow: {
		insetInline: 0,
		top: "calc(100% + 2px)",
		height: `calc(${density.control} - 8px)`,
	},
	tableAddColumn: {
		insetBlock: 0,
		insetInlineStart: "calc(100% + 2px)",
		width: `calc(${density.control} - 8px)`,
	},
	// a button block: a quiet button with its label, and a smaller one beside it that edits its steps
	buttonBlock: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		cursor: "default",
		paddingBlock: space.xxs,
	},
	buttonFace: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minHeight: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.md,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		lineHeight: leading.label,
		cursor: "pointer",
		userSelect: "none",
		boxShadow: elevation.raised,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		transform: { default: null, ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	buttonEdit: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	rule: {
		height: 1,
		margin: 0,
		borderWidth: 0,
		backgroundColor: color.line,
	},
	embed: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		marginBlock: space.xs,
		paddingBlock: space.md,
		paddingInline: space.lg,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		boxShadow: elevation.card,
		color: color.fg,
		textDecoration: "none",
		fontSize: "0.9em",
		cursor: "pointer",
		whiteSpace: "normal",
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	// a page in the text: its outline and its name, as tall as a line, the whole row one link
	embedLine: {
		gap: space.xs,
		marginBlock: 0,
		marginInline: `calc(-1 * ${space.xs})`,
		paddingBlock: space.xs,
		paddingInline: space.xs,
		borderWidth: 0,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		boxShadow: "none",
		fontSize: "1em",
	},
	embedLineTitle: {
		textDecoration: "underline",
		textDecorationColor: color.line,
		textUnderlineOffset: "0.2em",
		whiteSpace: "nowrap",
	},
	// a card with actions: they hang under it, so the block is what they are placed against
	embedActing: { position: "relative" },
	// a card's actions: over the line below, shown while the card is under the pointer or holds focus,
	// so they take no room and move nothing. Where there is no pointer to hover with they are always
	// there, so they have a row of their own under the card: over the next line they would hide it
	embedActions: {
		position: { default: "static", [hovers]: "absolute" },
		insetInlineStart: 0,
		insetBlockStart: "100%",
		zIndex: 1,
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		marginBlockStart: { default: space.xxs, [hovers]: `calc(-1 * ${space.xs})` },
		padding: { default: 0, [hovers]: space.xs },
		borderRadius: corner.control,
		borderWidth: { default: 0, [hovers]: stroke.hairline },
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "transparent", [hovers]: color.panel },
		boxShadow: { default: "none", [hovers]: elevation.card },
		userSelect: "none",
		opacity: {
			default: 1,
			[hovers]: { default: 0, [stylex.when.ancestor(":hover")]: 1, ":focus-within": 1 },
		},
		pointerEvents: {
			default: null,
			[hovers]: {
				default: "none",
				[stylex.when.ancestor(":hover")]: "auto",
				":focus-within": "auto",
			},
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	embedKind: {
		flexShrink: 0,
		display: "inline-flex",
		alignItems: "center",
		height: 20,
		paddingInline: space.sm,
		borderRadius: corner.pill,
		backgroundColor: color.selected,
		color: color.muted,
		fontSize: font.xs,
		fontWeight: weight.medium,
		textTransform: "capitalize",
	},
	embedTitle: { fontWeight: weight.medium, overflow: "hidden", textOverflow: "ellipsis" },
	/** under a file's card while it uploads: a bar, how far it got, and Cancel; Retry and Remove once it stops */
	uploadRow: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		marginBlockEnd: space.xs,
		paddingInline: space.lg,
		minHeight: density.control,
		fontSize: font.xs,
		userSelect: "none",
	},
	uploadTrack: {
		flexGrow: 1,
		minWidth: 48,
		height: 4,
		overflow: "hidden",
		borderRadius: corner.pill,
		backgroundColor: color.selected,
		display: { default: null, ":is([data-failed] *)": "none" },
	},
	uploadFill: {
		display: "block",
		height: "100%",
		backgroundColor: color.accent,
		transform: "scaleX(0)",
		transformOrigin: "left",
		transitionProperty: "transform",
		transitionDuration: motion.move,
		transitionTimingFunction: motion.easeOut,
	},
	uploadStatus: {
		flexShrink: 0,
		color: { default: color.muted, ":is([data-failed] *)": color.danger },
		fontVariantNumeric: "tabular-nums",
		flexGrow: { default: null, ":is([data-failed] *)": 1 },
	},
	uploadButton: {
		flexShrink: 0,
		paddingBlock: 0,
		paddingInline: space.sm,
		height: {
			default: `calc(${density.control} - 6px)`,
			"@media (pointer: coarse)": density.control,
		},
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		fontSize: font.xs,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	/** a table of contents: one link per heading, indented by level */
	toc: { display: "flex", flexDirection: "column", paddingBlock: space.xxs },
	tocEmpty: { color: color.muted, fontSize: "0.9em", paddingBlock: space.xs },
	tocLink: {
		display: "block",
		minHeight: `calc(${density.control} - 8px)`,
		paddingBlock: space.xxs,
		paddingInline: space.xs,
		borderRadius: corner.control,
		color: color.muted,
		fontSize: "0.9em",
		lineHeight: leading.body,
		textDecoration: "underline",
		textDecorationColor: {
			default: color.line,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "currentColor" },
		},
		textUnderlineOffset: "3px",
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	tocLevel2: { paddingInlineStart: "calc(1.25em + 4px)" },
	tocLevel3: { paddingInlineStart: "calc(2.5em + 4px)" },
	/** a video, a recording or a PDF shown in the page above its card */
	media: {
		display: "block",
		width: "100%",
		maxHeight: 480,
		marginBlockStart: space.xs,
		borderRadius: corner.control,
		backgroundColor: color.panel,
	},
	mediaPdf: {
		height: 520,
		maxHeight: "none",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
	},
	/** a web page in a frame: 16:9, like a video */
	mediaFrame: { aspectRatio: "16 / 9", height: "auto", maxHeight: "none", borderWidth: 0 },
	// typeset math, laid out with plain elements (no font or script to load)
	math: {
		display: "block",
		overflowX: "auto",
		paddingBlock: space.sm,
		textAlign: "center",
		fontFamily: "'STIX Two Math', 'Cambria Math', 'Latin Modern Math', 'Times New Roman', serif",
		fontSize: "1.2em",
		lineHeight: leading.body,
		whiteSpace: "nowrap",
	},
	/** an equation inside a line of text */
	mathInline: {
		display: "inline-block",
		fontFamily: "'STIX Two Math', 'Cambria Math', 'Latin Modern Math', 'Times New Roman', serif",
		fontSize: "1.05em",
		lineHeight: leading.title,
		whiteSpace: "nowrap",
		verticalAlign: "baseline",
		paddingInline: "0.15em",
		borderRadius: corner.tag,
		cursor: "pointer",
		backgroundColor: {
			default: null,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	mathSource: {
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.muted,
		whiteSpace: "pre-wrap",
	},
	mathVar: { fontStyle: "italic" },
	mathBold: { fontWeight: weight.bold },
	mathBin: { paddingInline: "0.22em" },
	mathRel: { paddingInline: "0.28em" },
	mathPunct: { paddingInlineEnd: "0.17em" },
	mathBig: {
		fontSize: "1.45em",
		lineHeight: leading.solid,
		verticalAlign: "-0.1em",
		paddingInline: "0.08em",
	},
	mathFrac: {
		display: "inline-flex",
		flexDirection: "column",
		verticalAlign: "middle",
		textAlign: "center",
		paddingInline: "0.12em",
	},
	mathNum: {
		paddingInline: "0.15em",
		borderBlockEndWidth: "1px",
		borderBlockEndStyle: "solid",
		borderBlockEndColor: "currentColor",
		lineHeight: leading.label,
	},
	mathDen: { paddingInline: "0.15em", lineHeight: leading.label },
	mathRoot: { display: "inline-flex", alignItems: "stretch" },
	mathRootIndex: { fontSize: "0.65em", alignSelf: "flex-start", marginInlineEnd: "-0.2em" },
	mathRootBody: {
		borderBlockStartWidth: "1px",
		borderBlockStartStyle: "solid",
		borderBlockStartColor: "currentColor",
		paddingInlineStart: "0.1em",
		paddingInlineEnd: "0.05em",
	},
	mathScript: { fontSize: "0.7em", lineHeight: 0 },
	mathLimits: {
		display: "inline-flex",
		flexDirection: "column",
		alignItems: "center",
		verticalAlign: "middle",
		lineHeight: leading.solid,
		paddingInline: "0.1em",
	},
	mathLimit: { fontSize: "0.7em", lineHeight: leading.label },
	mathMatrix: {
		display: "inline-grid",
		verticalAlign: "middle",
		columnGap: "0.9em",
		rowGap: "0.2em",
		paddingInline: "0.2em",
	},
	mathCell: { textAlign: "center" },
	mathOver: {
		display: "inline-flex",
		flexDirection: "column",
		alignItems: "center",
		verticalAlign: "baseline",
		lineHeight: leading.solid,
	},
	embedDetail: { color: color.faint, fontSize: font.sm, marginInlineStart: "auto", flexShrink: 0 },
	hidden: { display: "none" },
	// block colors: the text, or a callout's background
	gray: { color: color.neutral },
	red: { color: color.danger },
	orange: { color: color.warning },
	yellow: { color: color.caution },
	green: { color: color.success },
	blue: { color: color.info },
	indigo: { color: color.done },
	purple: { color: color.agent },
	// text with a color behind it: the color wraps with each line
	highlighted: {
		borderRadius: `calc(${corner.tag} / 2)`,
		boxDecorationBreak: "clone",
		WebkitBoxDecorationBreak: "clone",
		paddingInline: 1,
		marginInline: -1,
	},
	// inline marks
	bold: { fontWeight: weight.semibold },
	italic: { fontStyle: "italic" },
	underline: { textDecorationLine: "underline" },
	strike: { textDecorationLine: "line-through" },
	inlineCode: {
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		fontSize: "0.85em",
		paddingInline: "0.3em",
		paddingBlock: "0.1em",
		borderRadius: corner.tag,
		backgroundColor: color.selected,
		color: color.fg,
	},
	link: {
		color: "inherit",
		textDecorationLine: "underline",
		textDecorationColor: tint.fgEdge,
		textUnderlineOffset: "0.18em",
		cursor: "pointer",
	},
	mention: {
		paddingInline: "0.15em",
		// a page linked on its own line is a whole target to a finger
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
		borderRadius: corner.tag,
		color: color.fg,
		fontWeight: weight.medium,
		textDecoration: "none",
		whiteSpace: "nowrap",
		cursor: "pointer",
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	// a person or an agent: a soft chip
	mentionPerson: {
		paddingInline: "0.4em",
		paddingBlock: "0.05em",
		marginInline: "0.05em",
		borderRadius: corner.pill,
		backgroundColor: {
			default: color.selected,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.lineStrong },
		},
		fontWeight: weight.medium,
	},
	mentionAgent: {
		color: color.agent,
		backgroundColor: {
			default: tint.agentSoft,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": tint.agentStrong },
		},
	},
	mentionAt: { color: color.faint, fontWeight: weight.regular },
	// a date or a reminder: plain words after an @, quieter than a person
	mentionTime: { color: color.muted, fontWeight: weight.regular },
	// a page or another object: a link with its icon
	mentionObject: {
		textDecorationLine: "underline",
		textDecorationColor: tint.fgEdge,
		textUnderlineOffset: "0.18em",
	},
	mentionIcon: {
		display: "inline-block",
		marginInlineEnd: "0.2em",
		fontSize: "0.95em",
		lineHeight: leading.solid,
		textDecorationLine: "none",
		verticalAlign: "-0.05em",
	},
	mentionAfter: {
		display: "inline-block",
		marginInlineStart: "0.25em",
		fontSize: "0.85em",
		lineHeight: leading.solid,
	},
	mentionGlyph: {
		width: "0.95em",
		height: "0.95em",
		marginInlineEnd: "0.2em",
		verticalAlign: "-0.12em",
		color: color.muted,
	},
	// a picture with its caption under it
	figure: { marginBlock: space.sm, marginInline: 0 },
	picture: {
		display: "block",
		maxInlineSize: "100%",
		blockSize: "auto",
		marginInline: "auto",
		borderRadius: corner.control,
		boxShadow: `0 0 0 ${stroke.hairline} ${color.line}`,
		backgroundColor: color.raised,
		userSelect: "none",
	},
	pictureFrame: { position: "relative", display: "block", cursor: "default" },
	uploading: { opacity: 0.55 },
	uploadingLabel: {
		position: "absolute",
		insetBlockStart: space.sm,
		insetInlineStart: space.sm,
		paddingBlock: space.xxs,
		paddingInline: space.sm,
		borderRadius: corner.pill,
		backgroundColor: color.overlay,
		boxShadow: `0 0 0 ${stroke.hairline} ${color.line}`,
		color: color.fg,
		fontSize: font.xs,
	},
	caption: {
		marginBlockStart: space.xs,
		fontSize: "0.875em",
		color: color.muted,
		textAlign: "center",
	},
	// an image block with no picture yet
	picturePick: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.md,
		paddingBlock: space.lg,
		paddingInline: space.lg,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		color: color.muted,
		fontSize: "0.9em",
		cursor: "default",
		userSelect: "none",
	},
	pickButton: {
		position: "relative",
		display: "inline-flex",
		alignItems: "center",
		minBlockSize: {
			default: `calc(${density.control} - 2px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.md,
		borderRadius: corner.control,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.controlLine}`,
		color: color.fg,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-within": `${stroke.focus} solid ${color.focusRing}` },
	},
	// the file input fills its label: invisible, but reachable by keyboard and screen readers
	pickInput: { position: "absolute", inset: 0, opacity: 0, cursor: "pointer", inlineSize: "100%" },
	// a database block: the app's view sits over this space (live), or a card names it (read-only)
	database: { minHeight: 120, paddingBlock: space.md, cursor: "default", whiteSpace: "normal" },
	databaseHeight: (height: number) => ({ minHeight: height, boxSizing: "border-box" }),
	databaseCard: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		paddingBlock: space.lg,
		paddingInline: space.lg,
		borderRadius: corner.control,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		color: color.muted,
		fontSize: "0.9em",
	},
	databaseTitle: { color: color.fg, fontWeight: weight.semibold },
})

// One level of nesting each, as a margin so a block's own padding (code, callout, quote) stays its
// own. Written out: StyleX compiles static objects only.
const nest = stylex.create({
	d0: { marginInlineStart: 0 },
	d1: { marginInlineStart: `calc(${editor.indent} * 1)` },
	d2: { marginInlineStart: `calc(${editor.indent} * 2)` },
	d3: { marginInlineStart: `calc(${editor.indent} * 3)` },
	d4: { marginInlineStart: `calc(${editor.indent} * 4)` },
	d5: { marginInlineStart: `calc(${editor.indent} * 5)` },
	d6: { marginInlineStart: `calc(${editor.indent} * 6)` },
})
const depthMargin = [nest.d0, nest.d1, nest.d2, nest.d3, nest.d4, nest.d5, nest.d6]
const bullets = [blockStyles.bullet0, blockStyles.bullet1, blockStyles.bullet2]

const depth = (block: Block) => Math.min(6, Math.max(0, indentOf(block)))

// a colored callout keeps its text and takes a tint of the color behind it
const tints = stylex.create({
	gray: {
		backgroundColor: `color-mix(in srgb, ${color.neutral} 10%, ${color.panel})`,
		boxShadow: "none",
	},
	red: {
		backgroundColor: `color-mix(in srgb, ${color.danger} 10%, ${color.panel})`,
		boxShadow: "none",
	},
	orange: {
		backgroundColor: `color-mix(in srgb, ${color.warning} 10%, ${color.panel})`,
		boxShadow: "none",
	},
	yellow: {
		backgroundColor: `color-mix(in srgb, ${color.caution} 12%, ${color.panel})`,
		boxShadow: "none",
	},
	green: {
		backgroundColor: `color-mix(in srgb, ${color.success} 10%, ${color.panel})`,
		boxShadow: "none",
	},
	blue: {
		backgroundColor: `color-mix(in srgb, ${color.info} 10%, ${color.panel})`,
		boxShadow: "none",
	},
	indigo: {
		backgroundColor: `color-mix(in srgb, ${color.done} 10%, ${color.panel})`,
		boxShadow: "none",
	},
	purple: {
		backgroundColor: `color-mix(in srgb, ${color.agent} 10%, ${color.panel})`,
		boxShadow: "none",
	},
})

const colorStyle = (block: Block): Style | false =>
	block.color !== undefined &&
	(block.type === "callout" ? tints[block.color] : blockStyles[block.color])

/** A bullet that is only a link to a page with an icon: the icon is its marker, so it draws no bullet. */
const iconItem = (block: Block) => {
	const parts = block.content.filter((i) => i.mention !== undefined || i.text.trim() !== "")
	return block.type === "bulleted" && parts.length === 1 && parts[0]?.mention?.icon !== undefined
}

/** Whether the block's marker is drawn by CSS (bullets, numbers) or is a control (check box, toggle). */
const hasMarker = (block: Block) => isListLike(block.type) || folds(block)

/** The styles of a block element, by its data. */
export const blockStyle = (block: Block, first: boolean, hidden: boolean): ReadonlyArray<Style> => {
	const d = depth(block)
	return [
		blockStyles.block,
		depthMargin[d],
		// a page link's icon is its marker: it starts where the block does, so its handles sit beside it
		hasMarker(block) && !iconItem(block) && blockStyles.listItem,
		block.type === "heading1" && blockStyles.h1,
		block.type === "heading2" && blockStyles.h2,
		block.type === "heading3" && blockStyles.h3,
		(block.type === "bulleted" || block.type === "numbered") && blockStyles.list,
		block.type === "bulleted" && (iconItem(block) ? blockStyles.iconBullet : bullets[d % 3]),
		block.type === "numbered" && blockStyles.number,
		block.type === "quote" && blockStyles.quote,
		block.type === "callout" && blockStyles.callout,
		block.type === "code" && blockStyles.code,
		block.type === "divider" && blockStyles.divider,
		block.type === "image" && blockStyles.figure,
		block.type === "database" && blockStyles.database,
		block.type === "toc" && blockStyles.tocBlock,
		block.type === "button" && blockStyles.buttonBlock,
		block.type === "table" && blockStyles.tableBlock,
		// its + show while the table is under the pointer
		block.type === "table" && stylex.defaultMarker(),
		// a card's actions show while the card is under the pointer
		block.type === "embed" && (block.embed?.actions?.length ?? 0) > 0 && blockStyles.embedActing,
		block.type === "embed" && (block.embed?.actions?.length ?? 0) > 0 && stylex.defaultMarker(),
		colorStyle(block),
		block.synced !== undefined && blockStyles.synced,
		first && blockStyles.first,
		hidden && blockStyles.hidden,
	]
}

/** A table of contents link's indent, by heading level. */
export const tocLevels: Record<1 | 2 | 3, Style | false> = {
	1: false,
	2: blockStyles.tocLevel2,
	3: blockStyles.tocLevel3,
}

/** The element id a heading is linked by. */
export const headingAnchor = (id: string) => `heading-${id}`

/**
 * The direction a block's text reads in, from its first letter: English in an Arabic page reads left
 * to right, Arabic in an English one right to left. Undefined for a line with no letters yet, which
 * follows the page, so an empty line in an Arabic app starts at the right.
 */
export const textDirection = (text: string): "ltr" | "rtl" | undefined => {
	const first = /\p{L}/u.exec(text)?.[0]
	if (first === undefined) {
		return undefined
	}
	return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u.test(first) ? "rtl" : "ltr"
}

export const markerStyle = (_block: Block): ReadonlyArray<Style> => [blockStyles.marker]

export const textStyle = (block: Block): ReadonlyArray<Style> => [
	blockStyles.text,
	block.type === "todo" && block.checked === true && blockStyles.done,
	block.type === "callout" && blockStyles.calloutText,
	block.type === "image" && blockStyles.caption,
]

// a color behind text, as a highlighter leaves it
const highlights = stylex.create({
	gray: { backgroundColor: `color-mix(in srgb, ${color.neutral} 22%, transparent)` },
	red: { backgroundColor: tint.dangerStrong },
	orange: { backgroundColor: tint.warningStrong },
	yellow: { backgroundColor: tint.cautionStrong },
	green: { backgroundColor: tint.successStrong },
	blue: { backgroundColor: tint.infoStrong },
	indigo: { backgroundColor: `color-mix(in srgb, ${color.done} 22%, transparent)` },
	purple: { backgroundColor: tint.agentStrong },
})

/** A run's text color and the color behind it, as styles. */
export const textColorStyle = (inline: Inline): ReadonlyArray<Style> => [
	inline.color !== undefined && blockStyles[inline.color],
	inline.highlight !== undefined && blockStyles.highlighted,
	inline.highlight !== undefined && highlights[inline.highlight],
]

export const markStyle: Record<Mark, Style> = {
	bold: blockStyles.bold,
	italic: blockStyles.italic,
	underline: blockStyles.underline,
	strike: blockStyles.strike,
	code: blockStyles.inlineCode,
}

/** The element each block type is. Headings start at h2: the page title is the h1. */
export const blockTag = (block: Block) => {
	switch (block.type) {
		case "heading1":
			return "h2"
		case "heading2":
			return "h3"
		case "heading3":
			return "h4"
		case "quote":
			return "blockquote"
		case "code":
			return "pre"
		case "paragraph":
			return "p"
		case "image":
			return "figure"
		default:
			return "div"
	}
}

export { isPerson }

/** A mention's look: people and agents as chips, pages and other objects as links. */
export const mentionStyle = (mention: MentionRef): ReadonlyArray<Style> => [
	blockStyles.mention,
	isPerson(mention) && blockStyles.mentionPerson,
	mention.kind === "agent" && blockStyles.mentionAgent,
	isTime(mention) && blockStyles.mentionTime,
]

/** A mention of a day or an instant: a date, or a reminder (see domain/DateWords.ts). */
export const isTime = (mention: MentionRef) =>
	mention.kind === "date" || mention.kind === "reminder"

/** An embed's card, or the line a page of the app is shown as. */
export const embedStyle = (embed: { readonly line?: boolean | undefined }) =>
	embed.line === true ? [blockStyles.embed, blockStyles.embedLine] : [blockStyles.embed]

/** The outline of a page, for a page mention without an icon of its own. */
export const PAGE_GLYPH = "M4.5 1.75h4.25l3 3v9.5h-7.25zM8.5 1.75v3.25h3.25M6.5 8.5h3.5M6.5 11h3.5"

const PageGlyph = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.3",
			"stroke-linejoin": "round",
			...sx(iconStroke.w130, blockStyles.mentionGlyph),
		})
		.children(h.path.attr("d", PAGE_GLYPH))

/**
 * What lays a formula out: one element (a `span`, `sup` or `sub`, with styles and, for a grid, its
 * columns) or a run of text. The static copy builds with the view builder and the Mount with the DOM;
 * the layout is the same.
 */
export interface TexKit<N> {
	readonly node: (
		tag: "span" | "sup" | "sub",
		styles: ReadonlyArray<Style>,
		children: ReadonlyArray<N>,
		grid?: string,
	) => N
	readonly text: (value: string) => N
}

const TEX_STYLES = {
	var: blockStyles.mathVar,
	bold: blockStyles.mathBold,
	bin: blockStyles.mathBin,
	rel: blockStyles.mathRel,
	punct: blockStyles.mathPunct,
	big: blockStyles.mathBig,
} as const

/** What a framed page may do: run, play and open in a window of its own, never reach the page around it. */
export const FRAME_SANDBOX =
	"allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"
export const FRAME_ALLOW = "fullscreen; picture-in-picture; encrypted-media; autoplay"

const EM = "\u2003"
const EN = "\u2002"
const THIN = "\u2009"

// a sum, product, union or intersection: in an equation of its own, its limits sit above and below
const LIMIT_OPERATORS = new Set(["\u2211", "\u220F", "\u2210", "\u22C3", "\u22C2"])

/**
 * Lays a formula out. `display` for an equation on its own line, where a sum's limits go above and
 * below it; in a line of text they sit beside it, as written.
 */
export const layTex = <N>(k: TexKit<N>, tex: Tex, display = false): N => {
	const go = (t: Tex): N => layTex(k, t)
	switch (tex._tag) {
		case "text": {
			const style =
				tex.style === "upright" || tex.style === "open" || tex.style === "close"
					? undefined
					: TEX_STYLES[tex.style]
			return k.node("span", style === undefined ? [] : [style], [k.text(tex.text)])
		}
		case "row":
			return k.node(
				"span",
				[],
				tex.children.map((child) => layTex(k, child, display)),
			)
		case "space":
			return k.text(
				tex.em >= 0.9
					? EM.repeat(Math.round(tex.em))
					: tex.em >= 0.25
						? EN
						: tex.em > 0
							? THIN
							: "",
			)
		case "frac":
			return k.node(
				"span",
				[blockStyles.mathFrac],
				[
					k.node("span", [blockStyles.mathNum], [go(tex.numerator)]),
					k.node("span", [blockStyles.mathDen], [go(tex.denominator)]),
				],
			)
		case "sqrt":
			return k.node(
				"span",
				[blockStyles.mathRoot],
				[
					...(tex.index === undefined
						? []
						: [k.node("span", [blockStyles.mathRootIndex], [go(tex.index)])]),
					k.node("span", [], [k.text("\u221A")]),
					k.node("span", [blockStyles.mathRootBody], [go(tex.body)]),
				],
			)
		case "script": {
			if (display && tex.base._tag === "text" && LIMIT_OPERATORS.has(tex.base.text)) {
				return k.node(
					"span",
					[blockStyles.mathLimits],
					[
						...(tex.sup === undefined
							? []
							: [k.node("span", [blockStyles.mathLimit], [go(tex.sup)])]),
						go(tex.base),
						...(tex.sub === undefined
							? []
							: [k.node("span", [blockStyles.mathLimit], [go(tex.sub)])]),
					],
				)
			}
			const marks = [
				...(tex.sup === undefined ? [] : [k.node("sup", [blockStyles.mathScript], [go(tex.sup)])]),
				...(tex.sub === undefined ? [] : [k.node("sub", [blockStyles.mathScript], [go(tex.sub)])]),
			]
			return k.node("span", [], [go(tex.base), ...marks])
		}
		case "over":
			return k.node(
				"span",
				[blockStyles.mathOver],
				[k.node("span", [], [k.text(tex.mark)]), go(tex.body)],
			)
		case "matrix": {
			const columns = Math.max(1, ...tex.rows.map((r) => r.length))
			const cells = tex.rows.flatMap((r) =>
				r.map((cell) => k.node("span", [blockStyles.mathCell], [go(cell)])),
			)
			return k.node(
				"span",
				[],
				[
					...(tex.open === "" ? [] : [k.text(tex.open)]),
					k.node("span", [blockStyles.mathMatrix], cells, `repeat(${String(columns)}, auto)`),
					...(tex.close === "" ? [] : [k.text(tex.close)]),
				],
			)
		}
	}
}

/** The class names of styles, for elements the Mount creates. */
export const classOf = (...styles: ReadonlyArray<Style>) => sx(...styles).class ?? ""

// ---------------------------------------------------------------------------
// The static copy
// ---------------------------------------------------------------------------

const inlineView = <M>(h: Html.H<M>, inline: Inline) => {
	if (inline.mention !== undefined && isMath(inline.mention)) {
		const m = inline.mention
		const tex = parseTex(m.label)
		const kit: TexKit<View.Input<M>> = {
			node: (tag, styles, children, grid) =>
				h[tag]
					.attrs({
						...sx(...styles),
						...(grid === undefined ? {} : { style: `grid-template-columns: ${grid}` }),
					})
					.children(...children),
			text: (value) => value,
		}
		return h.span
			.attrs({
				"data-mention": m.kind,
				"data-id": m.id,
				"data-label": m.label,
				role: "math",
				"aria-label": m.label,
				...sx(blockStyles.mathInline, tex === undefined && blockStyles.mathSource),
			})
			.children(tex === undefined ? m.label : layTex(kit, tex))
	}
	if (inline.mention !== undefined) {
		const m = inline.mention
		const inner =
			isPerson(m) || isTime(m)
				? [
						h.span.attrs(sx(blockStyles.mentionAt)).children("@"),
						m.label,
						m.kind === "reminder" &&
							h.span
								.attrs({ "aria-hidden": "true", ...sx(blockStyles.mentionAfter) })
								.children("⏰"),
					]
				: [
						m.icon !== undefined
							? h.span
									.attrs({ "aria-hidden": "true", ...sx(blockStyles.mentionIcon) })
									.children(m.icon)
							: PageGlyph(h),
						h.span.attrs(sx(blockStyles.mentionObject)).children(m.label),
					]
		const href = m.href === undefined ? undefined : safeHref(m.href)
		const look = sx(...mentionStyle(m))
		return href === undefined
			? h.span.attrs({ "data-mention": m.kind, ...look }).children(...inner)
			: h.a.attrs({ href, "data-mention": m.kind, ...look }).children(...inner)
	}
	const marks = inline.marks ?? []
	const text = inline.text.endsWith("\n") ? [inline.text, h.br] : [inline.text]
	// one element per run, as the live editor writes it: the tag for meaning, data-marks for all of them
	const tag = marks.includes("code")
		? h.code
		: marks.includes("bold")
			? h.strong
			: marks.includes("italic")
				? h.em
				: marks.length > 0
					? h.span
					: null
	const marked =
		tag === null
			? text
			: [
					tag
						.attrs({ "data-marks": marks.join(" "), ...sx(...marks.map((m) => markStyle[m])) })
						.children(...text),
				]
	// a color wraps the run, as the live editor writes it
	const run =
		inline.color === undefined && inline.highlight === undefined
			? marked
			: [
					h.span
						.attrs({
							"data-color": inline.color,
							"data-highlight": inline.highlight,
							...sx(...textColorStyle(inline)),
						})
						.children(...marked),
				]
	const href = inline.href === undefined ? undefined : safeHref(inline.href)
	if (href !== undefined) {
		return h.a.attrs({ href, rel: "noopener noreferrer", ...sx(blockStyles.link) }).children(...run)
	}
	const [only, ...more] = run
	return only !== undefined && more.length === 0 ? only : h.span.children(...run)
}

const contentView = <M>(h: Html.H<M>, block: Block) =>
	h.span
		.attrs(sx(...textStyle(block)))
		.children(...block.content.map((inline) => inlineView(h, inline)))

/** The languages a code block offers, as stored and as shown. */
export const codeLanguages: ReadonlyArray<readonly [string, string]> = [
	["", "Plain text"],
	["bash", "Shell"],
	["c", "C"],
	["cpp", "C++"],
	["csharp", "C#"],
	["css", "CSS"],
	["diff", "Diff"],
	["go", "Go"],
	["graphql", "GraphQL"],
	["html", "HTML"],
	["java", "Java"],
	["js", "JavaScript"],
	["json", "JSON"],
	["kotlin", "Kotlin"],
	["markdown", "Markdown"],
	["php", "PHP"],
	["python", "Python"],
	["ruby", "Ruby"],
	["rust", "Rust"],
	["sql", "SQL"],
	["swift", "Swift"],
	["ts", "TypeScript"],
	["yaml", "YAML"],
]

/** A language's name to show: "ts" is TypeScript. */
export const languageName = (language: string) =>
	codeLanguages.find(([value]) => value === language)?.[1] ?? language

/**
 * Blocks as plain elements: the editor's static copy before it goes live, and the read-only view of
 * a document. Links are real links; nothing is HTML from the content.
 */
export const BlocksView = <M>(
	h: Html.H<M>,
	options: {
		readonly blocks: ReadonlyArray<Block>
		readonly density?: "comfortable" | "compact"
		/** @deprecated Use `density`. */ readonly compact?: boolean
		readonly label?: string
		readonly style?: Style
		/** each database block's height, by block: the size its view will have */
		readonly databaseHeights?: Readonly<Record<string, number>>
		/** given, a to-do's box ticks: the `nth` to-do of the blocks (from 0); else it is drawn only */
		readonly ticks?: (nth: number, checked: boolean) => M
		/** its code in colour. A copy that stands in for the live editor leaves it out: that one has none */
		readonly coloured?: boolean
	},
) => {
	const numbers = numbering(options.blocks)
	const todos = options.blocks.filter((block) => block.type === "todo")
	const view = (block: Block, index: number) => {
		// a collapsed toggle's blocks sit in its closed disclosure, so nothing is hidden by style here
		const attrs = {
			"data-block": block.id,
			dir: textDirection(plainText(block.content)),
			...sx(...blockStyle(block, index === 0, false)),
		}
		switch (block.type) {
			case "divider":
				return h.div.attrs(attrs).children(h.hr.attrs(sx(blockStyles.rule)))
			case "button":
				// read-only, it shows what it is without doing anything
				return h.div
					.attrs(attrs)
					.children(
						h.span
							.attrs(sx(blockStyles.buttonFace))
							.children(plainText(block.content) || t(h, "editorBlocks.button")),
					)
			case "table": {
				const head = block.table?.header === true
				const rows = tableRows(block)
				const cell = (content: ReadonlyArray<Inline>, isHead: boolean, column: number) =>
					(isHead
						? h.th.attrs({ scope: "col", ...sx(blockStyles.cell, blockStyles.headCell) })
						: h.td.attrs(sx(blockStyles.cell))
					)
						.key(String(column))
						.children(
							h.div
								.attrs(sx(blockStyles.cellText))
								.children(...content.map((inline) => inlineView(h, inline))),
						)
				return h.div
					.attrs(attrs)
					.children(
						h.div
							.attrs(sx(blockStyles.tableFrame))
							.children(
								h.div
									.attrs(sx(blockStyles.tableScroll))
									.children(
										h.table
											.attrs(sx(blockStyles.table))
											.children(
												h.tbody.children(
													...rows.map((cells, row) =>
														h.tr
															.key(String(row))
															.children(
																...cells.map((content, column) =>
																	cell(content, head && row === 0, column),
																),
															),
													),
												),
											),
									),
							),
					)
			}
			case "toc": {
				const headings = headingsOf(options.blocks)
				return h.div.attrs(attrs).children(
					h.nav
						.attrs({ "aria-label": t(h, "editorBlocks.tableOfContents"), ...sx(blockStyles.toc) })
						.children(
							headings.length === 0 &&
								h.span
									.attrs(sx(blockStyles.tocEmpty))
									.children(t(h, "editorBlocks.addHeadingsToThe")),
							...headings.map((heading) =>
								h.a
									.attrs({
										href: `#${headingAnchor(heading.id)}`,
										...sx(blockStyles.tocLink, tocLevels[heading.level]),
									})
									.children(heading.text),
							),
						),
				)
			}
			case "image": {
				const picture = block.image
				const src = picture === undefined ? undefined : imageSrc(picture.src)
				if (picture === undefined || src === undefined) {
					return h.div.attrs(attrs)
				}
				const caption = plainText(block.content)
				return h.figure.attrs(attrs).children(
					h.img.attrs({
						src,
						alt: picture.alt ?? caption,
						loading: "lazy",
						width: picture.width === undefined ? undefined : String(picture.width),
						height: picture.height === undefined ? undefined : String(picture.height),
						...sx(blockStyles.picture),
					}),
					caption !== "" && h.figcaption.children(contentView(h, block)),
				)
			}
			case "embed": {
				const e = block.embed
				if (e === undefined) {
					return h.div.attrs(attrs)
				}
				if (e.media === "math") {
					// an equation: typeset from the TeX in `detail`; what the subset can't read shows as written
					const source = e.detail ?? ""
					const tex = parseTex(source)
					const kit: TexKit<View.Input<M>> = {
						node: (tag, styles, children, grid) =>
							h[tag]
								.attrs({
									...sx(...styles),
									...(grid === undefined ? {} : { style: `grid-template-columns: ${grid}` }),
								})
								.children(...children),
						text: (value) => value,
					}
					return h.div
						.attrs({ ...attrs, role: "math", "aria-label": source })
						.children(
							tex === undefined
								? h.code.attrs(sx(blockStyles.math, blockStyles.mathSource)).children(source)
								: h.div
										.attrs({ "aria-hidden": "true", ...sx(blockStyles.math) })
										.children(layTex(kit, tex, true)),
						)
				}
				// a file still uploading is only its card: its address is a preview on someone else's screen
				const href = e.href === undefined || e.uploading === true ? undefined : safeHref(e.href)
				const inner = [
					e.line === true ? PageGlyph(h) : h.span.attrs(sx(blockStyles.embedKind)).children(e.kind),
					h.span
						.attrs(sx(blockStyles.embedTitle, e.line === true && blockStyles.embedLineTitle))
						.children(e.title),
					e.detail !== undefined && h.span.attrs(sx(blockStyles.embedDetail)).children(e.detail),
				]
				const media =
					e.media === undefined || e.href === undefined || e.uploading === true
						? undefined
						: e.media === "frame"
							? frameSrc(e.src ?? e.href)
							: mediaSrc(e.src ?? e.href)
				const player =
					e.media === undefined || media === undefined
						? false
						: e.media === "frame"
							? h.iframe.attrs({
									src: media,
									title: e.title,
									loading: "lazy",
									sandbox: FRAME_SANDBOX,
									allow: FRAME_ALLOW,
									referrerpolicy: "strict-origin-when-cross-origin",
									allowfullscreen: "",
									...sx(blockStyles.media, blockStyles.mediaFrame),
								})
							: e.media === "pdf"
								? h.iframe.attrs({
										src: media,
										title: e.title,
										loading: "lazy",
										...sx(blockStyles.media, blockStyles.mediaPdf),
									})
								: e.media === "video"
									? h.video.attrs({
											src: media,
											controls: "",
											preload: "metadata",
											"aria-label": e.title,
											...sx(blockStyles.media),
										})
									: h.audio.attrs({
											src: media,
											controls: "",
											preload: "metadata",
											"aria-label": e.title,
											...sx(blockStyles.media),
										})
				return h.div.attrs(attrs).children(
					player,
					href === undefined
						? h.span.attrs(sx(...embedStyle(e))).children(...inner)
						: h.a.attrs({ href, ...sx(...embedStyle(e)) }).children(...inner),
					// the card's actions, in place before the editor is live: a press is the live editor's to hear
					e.actions !== undefined &&
						e.actions.length > 0 &&
						h.div
							.attrs({ role: "group", "aria-label": e.title, ...sx(blockStyles.embedActions) })
							.children(
								...e.actions.map((action) =>
									h.button
										.attrs({
											type: "button",
											"data-action": "embed-action",
											"data-id": action.id,
											...sx(blockStyles.uploadButton),
										})
										.children(action.label),
								),
							),
				)
			}
			case "database": {
				const e = block.embed
				const height = options.databaseHeights?.[block.id]
				return h.div
					.attrs(
						height === undefined
							? attrs
							: {
									...attrs,
									...sx(
										...blockStyle(block, index === 0, false),
										blockStyles.databaseHeight(height),
									),
								},
					)
					.children(
						h.div
							.attrs(sx(blockStyles.databaseCard))
							.children(
								h.span.attrs(sx(blockStyles.embedKind)).children(t(h, "editorBlocks.database")),
								h.span
									.attrs(sx(blockStyles.databaseTitle))
									.children(e?.title ?? t(h, "editorBlocks.untitledDatabase")),
							),
					)
			}
			case "todo": {
				const ticks = options.ticks
				const box = h.input
					.attrs({
						type: "checkbox",
						"aria-label": t(h, "editorBlocks.done"),
						...sx(blockStyles.check, ticks === undefined && blockStyles.checkDrawn),
					})
					.checked(block.checked === true)
				const marker = h.label.attrs(
					sx(...markerStyle(block), ticks !== undefined && blockStyles.checkMarker),
				)
				return h.div.attrs(attrs).children(
					// a press on the box is the box's: not the click of what holds the blocks (a
					// description opens its words on one)
					(ticks === undefined ? marker : marker.on("click", () => undefined)).children(
						ticks === undefined
							? box.disabled(true)
							: box.on("change", ({ checked }) => ticks(todos.indexOf(block), checked)),
					),
					contentView(h, block),
				)
			}
			case "toggle":
				return h.div.attrs(attrs).children(
					h.span.attrs(sx(...markerStyle(block))).children(
						h.span
							.attrs({
								"aria-hidden": "true",
								...sx(blockStyles.toggleButton, block.collapsed !== true && blockStyles.toggleOpen),
							})
							.children("▶"),
					),
					contentView(h, block),
				)
			case "callout":
				return h.div
					.attrs(attrs)
					.children(
						h.span.attrs({ "aria-hidden": "true", ...sx(blockStyles.calloutIcon) }).children("💡"),
						contentView(h, block),
					)
			case "code":
				return h.pre.attrs({ ...attrs, dir: "ltr", "data-language": block.language }).children(
					// as the live editor's list reads it, "Plain text" with none, so a page read only keeps its shape
					h.span
						.attrs({ "aria-hidden": "true", ...sx(blockStyles.codeLabel) })
						.children(languageName(block.language ?? "")),
					h.code
						.attrs(sx(...textStyle(block)))
						.children(
							...FencedText(
								h,
								plainText(block.content),
								options.coloured === true ? block.language : undefined,
							),
						),
				)
			case "bulleted":
				return h.li.attrs(attrs).children(contentView(h, block))
			case "numbered":
				return h.li
					.attrs({ ...attrs, "data-number": String(numbers.get(block.id) ?? 1) })
					.children(contentView(h, block))
			default: {
				const tag = blockTag(block)
				const el =
					tag === "h2"
						? h.h2
						: tag === "h3"
							? h.h3
							: tag === "h4"
								? h.h4
								: tag === "blockquote"
									? h.blockquote
									: tag === "p"
										? h.p
										: h.div
				// a heading has an anchor, so a table of contents links to it
				const anchor =
					tag === "h2" || tag === "h3" || tag === "h4" ? { id: headingAnchor(block.id) } : {}
				return el.attrs({ ...attrs, ...anchor }).children(contentView(h, block))
			}
		}
	}
	const blocks = options.blocks
	// a toggle is a disclosure with the blocks nested under it inside, so a reader opens and closes it
	// (by pointer, keyboard or screen reader) with nothing to run
	const toggle = (block: Block, index: number, inside: ReadonlyArray<View.Content<M>>) =>
		h.details
			.key(block.id)
			.attrs({ open: block.collapsed === true ? undefined : "", ...sx(blockStyles.toggleGroup) })
			.children(
				h.summary
					.attrs({
						"data-block": block.id,
						...sx(...blockStyle(block, index === 0, false), blockStyles.toggleSummary),
					})
					.children(
						h.span.attrs(sx(...markerStyle(block))).children(
							h.span
								.attrs({
									"aria-hidden": "true",
									...sx(blockStyles.toggleButton, blockStyles.toggleArrow),
								})
								.children("▶"),
						),
						// a heading that folds is still a heading, so a table of contents and a screen reader find it
						block.type === "toggle"
							? contentView(h, block)
							: (blockTag(block) === "h2" ? h.h2 : blockTag(block) === "h3" ? h.h3 : h.h4)
									.attrs({ id: headingAnchor(block.id), ...sx(blockStyles.foldHeading) })
									.children(contentView(h, block)),
					),
				...inside,
			)
	// a run of bulleted or numbered blocks is one list, its deeper items included: they keep their
	// indent and markers from the block styles, so the list adds no space and no marker of its own
	// a run of blocks in columns is a row of columns, each laid out like a page of its own
	const runs = new Map(columnRuns(blocks).map((run) => [run.start, run]))
	const place = (from: number, to: number, inColumn = false): Array<View.Content<M>> => {
		const out: Array<View.Content<M>> = []
		for (let index = from; index < to;) {
			const block = blocks[index]
			if (block === undefined) {
				break
			}
			const columns = inColumn ? undefined : runs.get(index)
			if (columns !== undefined && columns.end <= to) {
				out.push(
					h.div
						.key(`columns:${block.id}`)
						.attrs({ "data-columns": "", ...sx(blockStyles.columns) })
						.children(
							...columns.columns.map((indexes) => {
								const head = indexes[0] ?? index
								return h.div
									.attrs({
										"data-column": String(blocks[head]?.column ?? 0),
										...sx(blockStyles.column),
									})
									.children(...place(head, (indexes.at(-1) ?? head) + 1, true))
							}),
						),
				)
				index = columns.end
				continue
			}
			if (folds(block)) {
				let end = index + 1
				while (
					end < to &&
					indentOf(blocks[end] ?? block) > indentOf(block) &&
					blocks[end]?.column === block.column
				) {
					end += 1
				}
				out.push(toggle(block, index, place(index + 1, end)))
				index = end
				continue
			}
			if (block.type !== "bulleted" && block.type !== "numbered") {
				out.push(view(block, index))
				index += 1
				continue
			}
			const start = index
			while (
				index < to &&
				blocks[index]?.type === block.type &&
				blocks[index]?.column === block.column
			) {
				index += 1
			}
			const run = blocks.slice(start, index)
			const list = block.type === "numbered" ? h.ol : h.ul
			out.push(
				list.attrs(sx(blockStyles.listGroup)).children(...run.map((b, i) => view(b, start + i))),
			)
		}
		return out
	}
	const children = place(0, blocks.length)
	return h.div
		.attrs({
			role: options.label === undefined ? undefined : "group",
			"aria-label": options.label,
			...sx(
				blockStyles.doc,
				(options.density ?? (options.compact === true ? "compact" : "comfortable")) === "compact" &&
					blockStyles.compact,
				options.style,
			),
		})
		.children(...children)
}
