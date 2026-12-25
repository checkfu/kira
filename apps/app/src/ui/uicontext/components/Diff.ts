import { Component, Mount, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { contract } from "./agent/Agent.ts"
import { buttonStyle } from "./Button.ts"
import { CodeText } from "./CodeText.ts"
import { sx } from "./Sx.ts"
import { formatCount, formatNumber } from "./domain/Format.ts"
import { coloured, cut, Language, languageOfPath } from "./domain/Syntax.ts"
import type { Token } from "./domain/Syntax.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"

// K-DIFF: before and after, for text or code. Lines are compared with Myers' algorithm and the words
// inside a changed line with it again, so a one-word edit reads as one word. Removed text is a real
// `<del>`, added text an `<ins>`. Hunks (each change with a few lines around it) are keyed by where
// they start, and can be accepted or rejected one by one where the product has that: the decisions
// are the app's (controlled), and with `final` an agent's decision is consequential.
//
//   Diff(h, { key: "change", props: { id: "step-3", before, after, title: "Step 3: Filter" },
//     onEmit: { Decided: ..., DecidedAll: ... } })
//
// `InlineDiff(h, { before, after })` is the word-level view on its own, for prose (an AI rewrite).

// ---------------------------------------------------------------------------
// The algorithm
// ---------------------------------------------------------------------------

export type Op = "equal" | "insert" | "delete"
export interface Change<T> {
	readonly op: Op
	readonly value: T
}

/**
 * Myers' O(ND) diff over two token lists. The common start and end are matched first, so a small
 * edit in a long file costs only the edit; two sides with nothing in common are a replacement at
 * once. Past `limit` edits it gives up and replaces the rest whole.
 */
export const diff = <T>(
	a: ReadonlyArray<T>,
	b: ReadonlyArray<T>,
	limit = 4000,
): ReadonlyArray<Change<T>> => {
	let head = 0
	while (head < a.length && head < b.length && a[head] === b[head]) {
		head += 1
	}
	let tail = 0
	while (
		tail < a.length - head &&
		tail < b.length - head &&
		a[a.length - 1 - tail] === b[b.length - 1 - tail]
	) {
		tail += 1
	}
	const prefix = a.slice(0, head).map((value) => ({ op: "equal" as const, value }))
	const suffix = a.slice(a.length - tail).map((value) => ({ op: "equal" as const, value }))
	const middle = myers(a.slice(head, a.length - tail), b.slice(head, b.length - tail), limit)
	return prefix.length === 0 && suffix.length === 0 ? middle : [...prefix, ...middle, ...suffix]
}

const replaced = <T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>): ReadonlyArray<Change<T>> => [
	...a.map((value) => ({ op: "delete" as const, value })),
	...b.map((value) => ({ op: "insert" as const, value })),
]

const myers = <T>(
	a: ReadonlyArray<T>,
	b: ReadonlyArray<T>,
	limit: number,
): ReadonlyArray<Change<T>> => {
	const n = a.length
	const m = b.length
	if (n === 0 || m === 0) {
		return replaced(a, b)
	}
	// nothing in common: every token changed, and the search would only prove it slowly
	const seen = new Set(a)
	if (!b.some((token) => seen.has(token))) {
		return replaced(a, b)
	}
	const max = Math.min(n + m, limit)
	const offset = max + 1
	const v = new Int32Array(2 * max + 3)
	// each frontier keeps only the diagonals it can reach, -d-1 to d+1: memory grows with the edits, not the file
	const trace: Array<Int32Array> = []
	let last = -1
	for (let d = 0; d <= max && last < 0; d += 1) {
		trace.push(v.slice(offset - d - 1, offset + d + 2))
		for (let k = -d; k <= d; k += 2) {
			const below = v[offset + k - 1] ?? 0
			const above = v[offset + k + 1] ?? 0
			let x = k === -d || (k !== d && below < above) ? above : below + 1
			let y = x - k
			while (x < n && y < m && a[x] === b[y]) {
				x += 1
				y += 1
			}
			v[offset + k] = x
			if (x >= n && y >= m) {
				last = d
				break
			}
		}
	}
	if (last < 0) {
		return replaced(a, b)
	}
	// walk back through the saved frontiers
	const out: Array<Change<T>> = []
	let x = n
	let y = m
	for (let d = last; d >= 0; d -= 1) {
		const frontier = trace[d]
		if (frontier === undefined) {
			return replaced(a, b)
		}
		const at = (k: number) => frontier[k + d + 1] ?? 0
		const k = x - y
		const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
		const prevX = d === 0 ? 0 : at(prevK)
		const prevY = prevX - prevK
		const same = Math.max(0, Math.min(x - prevX, y - prevY))
		for (const value of a.slice(x - same, x).toReversed()) {
			out.push({ op: "equal", value })
		}
		x -= same
		y -= same
		if (d === 0) {
			break
		}
		if (x === prevX) {
			y -= 1
			for (const value of b.slice(y, y + 1)) {
				out.push({ op: "insert", value })
			}
		} else {
			x -= 1
			for (const value of a.slice(x, x + 1)) {
				out.push({ op: "delete", value })
			}
		}
	}
	const rest = Math.max(0, Math.min(x, y))
	for (const value of a.slice(x - rest, x).toReversed()) {
		out.push({ op: "equal", value })
	}
	return out.reverse()
}

/** Words, the spaces between them and punctuation, as separate tokens. */
export const words = (text: string): ReadonlyArray<string> =>
	text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []

/** A word-level diff of two strings, with neighbouring changes of one kind joined. */
export const diffWords = (before: string, after: string): ReadonlyArray<Change<string>> => {
	const out: Array<Change<string>> = []
	for (const change of diff(words(before), words(after))) {
		const last = out.at(-1)
		if (last !== undefined && last.op === change.op) {
			out[out.length - 1] = { op: last.op, value: last.value + change.value }
		} else {
			out.push(change)
		}
	}
	return out
}

const splitLines = (text: string): ReadonlyArray<string> => text.match(/[^\n]*\n|[^\n]+$/gu) ?? []

export interface DiffLine {
	readonly op: Op
	readonly text: string
	readonly terminator?: "" | "\n" | "\r\n"
	/** 1-based, in the before text (absent for an added line) */
	readonly before?: number
	/** 1-based, in the after text (absent for a removed line) */
	readonly after?: number
	/** for a changed line paired with its counterpart: the words that changed */
	readonly words?: ReadonlyArray<Change<string>>
}

export interface Hunk {
	/** stable while the texts are: `${beforeStart}-${afterStart}` */
	readonly key: string
	readonly beforeStart: number
	readonly afterStart: number
	readonly lines: ReadonlyArray<DiffLine>
	readonly added: number
	readonly removed: number
}

/** Pairs the removed and added lines of one change so their words can be compared. */
const pairWords = (lines: Array<DiffLine>) => {
	let i = 0
	while (i < lines.length) {
		if (lines[i]?.op !== "delete") {
			i += 1
			continue
		}
		let d = i
		while (d < lines.length && lines[d]?.op === "delete") {
			d += 1
		}
		let e = d
		while (e < lines.length && lines[e]?.op === "insert") {
			e += 1
		}
		const removed = d - i
		const added = e - d
		for (let j = 0; j < Math.min(removed, added); j += 1) {
			const old = lines[i + j]
			const fresh = lines[d + j]
			if (old === undefined || fresh === undefined) {
				continue
			}
			const changes = diffWords(old.text, fresh.text)
			const same = changes.filter((c) => c.op === "equal").reduce((s, c) => s + c.value.length, 0)
			// only when the lines are recognisably the same line
			if (same * 2 >= Math.min(old.text.length, fresh.text.length)) {
				lines[i + j] = { ...old, words: changes.filter((c) => c.op !== "insert") }
				lines[d + j] = { ...fresh, words: changes.filter((c) => c.op !== "delete") }
			}
		}
		i = e
	}
}

/** Every line, numbered, with word changes inside changed lines. */
export const diffLines = (before: string, after: string): ReadonlyArray<DiffLine> => {
	const lines: Array<DiffLine> = []
	let b = 0
	let a = 0
	for (const change of diff(splitLines(before), splitLines(after))) {
		const terminator = change.value.endsWith("\r\n")
			? "\r\n"
			: change.value.endsWith("\n")
				? "\n"
				: ""
		const text = change.value.slice(0, change.value.length - terminator.length)
		if (change.op === "equal") {
			b += 1
			a += 1
			lines.push({ op: "equal", text, terminator, before: b, after: a })
		} else if (change.op === "delete") {
			b += 1
			lines.push({ op: "delete", text, terminator, before: b })
		} else {
			a += 1
			lines.push({ op: "insert", text, terminator, after: a })
		}
	}
	pairWords(lines)
	return lines
}

/** Changes grouped with `context` unchanged lines around each; overlapping ones merge. */
export const hunks = (lines: ReadonlyArray<DiffLine>, context = 3): ReadonlyArray<Hunk> => {
	const out: Array<Hunk> = []
	let i = 0
	while (i < lines.length) {
		if (lines[i]?.op === "equal") {
			i += 1
			continue
		}
		const start = Math.max(0, i - context)
		let end = i
		// extend while another change is within reach
		while (end < lines.length) {
			let next = end
			while (next < lines.length && lines[next]?.op !== "equal") {
				next += 1
			}
			let gap = next
			while (gap < lines.length && lines[gap]?.op === "equal") {
				gap += 1
			}
			if (gap < lines.length && gap - next <= context * 2) {
				end = gap
			} else {
				end = Math.min(lines.length, next + context)
				break
			}
		}
		const body = lines.slice(start, end)
		const first = body[0]
		if (first === undefined) {
			break
		}
		const beforeStart =
			first.before ??
			(lines.slice(0, start).findLast((l) => l.before !== undefined)?.before ?? 0) + 1
		const afterStart =
			first.after ?? (lines.slice(0, start).findLast((l) => l.after !== undefined)?.after ?? 0) + 1
		out.push({
			key: `${beforeStart}-${afterStart}`,
			beforeStart,
			afterStart,
			lines: body,
			added: body.filter((l) => l.op === "insert").length,
			removed: body.filter((l) => l.op === "delete").length,
		})
		i = end
	}
	return out
}

export const Decision = Schema.Literals(["accepted", "rejected"])
export type Decision = typeof Decision.Type

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

// the diff's own width decides its density: side by side folds to one column when it can't fit
/** Below this width, side by side shows as one column. */
export const SPLIT_MIN = 600
const tiny = "@container diff (max-width: 420px)"
const coarse = "@media (pointer: coarse)"

const styles = stylex.create({
	frame: {
		containerName: "diff",
		containerType: "inline-size",
		display: "flex",
		flexDirection: "column",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		boxShadow: elevation.control,
		overflow: "clip",
		fontSize: font.sm,
		minWidth: 0,
	},
	head: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		columnGap: space.md,
		rowGap: space.xs,
		minHeight: 44,
		boxSizing: "border-box",
		paddingBlock: space.sm,
		paddingInline: { default: space.lg, [tiny]: space.md },
		backgroundColor: color.panel,
	},
	headRule: { borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: color.line },
	fold: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		width: { default: 24, [coarse]: 40 },
		height: { default: 24, [coarse]: 40 },
		marginInlineStart: { default: -4, [coarse]: -12 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chevron: {
		transitionProperty: "transform",
		transitionDuration: motion.move,
		transitionTimingFunction: motion.easeOut,
	},
	chevronFolded: { transform: { default: "rotate(-90deg)", ":dir(rtl)": "rotate(90deg)" } },
	title: {
		margin: 0,
		minWidth: 0,
		flexShrink: 1,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		direction: "rtl",
		textAlign: "start",
	},
	// keeps a path's start readable when the title is cut from the left
	titleText: { direction: "ltr", unicodeBidi: "isolate" },
	counts: {
		display: "inline-flex",
		gap: space.sm,
		flexShrink: 0,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		fontWeight: 500,
		fontVariantNumeric: "tabular-nums",
	},
	plus: { color: color.success },
	minus: { color: color.danger },
	stale: { color: color.danger, fontSize: font.xs, fontWeight: 500 },
	spacer: { flexGrow: 1 },
	actions: { display: "inline-flex", gap: space.xs, marginInlineStart: "auto" },
	body: { overflowX: "auto" },
	table: { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" },
	// code reads character by character here: `===` must not become one glyph
	mono: {
		fontFamily: font.mono,
		fontSize: { default: font.sm, [tiny]: font.xs },
		lineHeight: 1.6,
		fontVariantLigatures: "none",
	},
	prose: { fontFamily: font.sans, fontSize: font.base, lineHeight: 1.6 },
	num: {
		position: "relative",
		paddingInline: { default: space.sm, [tiny]: space.xs },
		textAlign: "end",
		color: color.faint,
		userSelect: "none",
		verticalAlign: "top",
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		lineHeight: "20.8px",
	},
	sign: {
		position: "relative",
		textAlign: "center",
		userSelect: "none",
		verticalAlign: "top",
		color: color.faint,
	},
	code: {
		paddingInlineEnd: { default: space.lg, [tiny]: space.sm },
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		verticalAlign: "top",
		tabSize: 2,
	},
	added: { backgroundColor: `color-mix(in srgb, ${color.success} 8%, transparent)` },
	removed: { backgroundColor: `color-mix(in srgb, ${color.danger} 7%, transparent)` },
	addedWord: {
		backgroundColor: `color-mix(in srgb, ${color.success} 22%, transparent)`,
		textDecoration: "none",
		borderRadius: 2,
		color: "inherit",
	},
	removedWord: {
		backgroundColor: `color-mix(in srgb, ${color.danger} 18%, transparent)`,
		textDecorationLine: "line-through",
		textDecorationColor: `color-mix(in srgb, ${color.danger} 60%, transparent)`,
		borderRadius: 2,
		color: "inherit",
	},
	plain: { textDecoration: "none", color: "inherit", backgroundColor: "transparent" },
	colNum: { width: { default: 48, [tiny]: 34 } },
	colSign: { width: 20 },
	hunkCell: {
		padding: 0,
		borderBlockWidth: 1,
		borderBlockStyle: "solid",
		borderBlockColor: color.line,
	},
	hunkHead: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.sm,
		minHeight: 36,
		boxSizing: "border-box",
		paddingBlock: space.xs,
		paddingInline: { default: space.lg, [tiny]: space.md },
		backgroundColor: color.raised,
		color: color.faint,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
	},
	decided: { fontFamily: font.sans, fontWeight: 500 },
	accepted: { color: color.success },
	rejected: { color: color.muted },
	// quieter ink, not opacity, so dimmed lines still read at 4.5:1
	dim: { color: color.faint },
	gap: {
		paddingBlock: 0,
		paddingInline: { default: space.lg, [tiny]: space.md },
		color: color.faint,
		fontSize: font.xs,
		fontFamily: font.sans,
		backgroundColor: color.raised,
	},
	gapRow: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		columnGap: space.md,
		minHeight: 32,
	},
	more: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minHeight: { default: 28, [coarse]: 40 },
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		fontSize: "inherit",
		fontWeight: 500,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		transitionProperty: "color, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	gapCount: { fontVariantNumeric: "tabular-nums" },
	same: { margin: 0, padding: space.lg, color: color.faint },
	large: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.md,
		margin: 0,
		padding: space.lg,
		color: color.muted,
	},
	inline: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.6 },
	empty: { backgroundColor: color.raised },
	// a line's comment button: shown on the row's hover or focus, always on touch
	addComment: {
		position: "absolute",
		insetBlockStart: 0,
		insetInlineEnd: 0,
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 20,
		height: 20.8,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: color.info,
		color: color.panel,
		cursor: "pointer",
		opacity: { default: 0, ":focus-visible": 1, [coarse]: 0.7 },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 1,
	},
	markers: {
		display: "inline-flex",
		gap: space.xs,
		marginInlineStart: space.sm,
		verticalAlign: "top",
	},
	marker: {
		display: "inline-flex",
		alignItems: "center",
		gap: 3,
		height: 20,
		paddingInline: space.sm,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: corner.pill,
		backgroundColor: { default: color.panel, ":hover": color.hover },
		color: color.muted,
		fontFamily: font.sans,
		fontSize: font.xs,
		fontWeight: 500,
		fontVariantNumeric: "tabular-nums",
		cursor: "pointer",
		verticalAlign: "top",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	markerOpen: { borderColor: color.info, color: color.info },
	markerResolved: { opacity: 0.6 },
	// the lines a comment is being put on, or the open one is on
	picked: { boxShadow: `inset 2px 0 0 ${color.info}` },
	// a drag down the lines picks lines, not their text
	picking: { userSelect: "none" },
	threadCell: {
		paddingBlock: space.md,
		paddingInline: { default: space.lg, [tiny]: space.sm },
		borderBlockWidth: 1,
		borderBlockStyle: "solid",
		borderBlockColor: color.line,
		backgroundColor: color.raised,
		fontFamily: font.sans,
		fontSize: font.base,
		whiteSpace: "normal",
	},
})

// a row's comment button shows while the pointer is over the row or focus is in it
const addVisible = stylex.create({
	on: {
		opacity: {
			default: 0,
			":focus-visible": 1,
			[stylex.when.ancestor(":hover")]: 1,
			[stylex.when.ancestor(":focus-within")]: 1,
			// on touch, a faint mark on every line, clear enough to find without hiding the line's sign
			[coarse]: 0.3,
		},
	},
})

/** A line's words, those that changed marked, each in its colours. */
const wordsView = <M>(
	h: Html.H<M>,
	changes: ReadonlyArray<Change<string>>,
	tokens: ReadonlyArray<Token> = [],
) => {
	const out = []
	let at = 0
	for (const { op, value } of changes) {
		const words = CodeText(h, value, cut(tokens, at, at + value.length))
		at += value.length
		if (op === "equal") {
			out.push(...words)
		} else {
			out.push(
				op === "insert"
					? h.ins.attrs(sx(styles.addedWord)).children(...words)
					: h.del.attrs(sx(styles.removedWord)).children(...words),
			)
		}
	}
	return out
}

/** A word-level diff of prose, inline: removed words struck through, added ones highlighted. */
export const InlineDiff = <M>(
	h: Html.H<M>,
	options: {
		/** the text before the change */
		readonly before: string
		/** the text after the change */
		readonly after: string
		/** what changed, for screen readers; "Changes" by default */
		readonly label?: string
	},
) =>
	h.div
		.attrs({ role: "group", "aria-label": options.label ?? "Changes", ...sx(styles.inline) })
		.children(...wordsView(h, diffWords(options.before, options.after)))

// The missing final newline is worth a note only when it is the difference: when one side ends
// with a newline and the other doesn't. A value with no newline on either side is just a value.
const endsWithNewline = (text: string) => text.endsWith("\n")
export const newlineDiffers = (before: string, after: string) =>
	endsWithNewline(before) !== endsWithNewline(after)

const lineText = <M>(
	h: Html.H<M>,
	line: DiffLine,
	noteEnd: boolean,
	tokens: ReadonlyArray<Token> | undefined,
) => {
	const content =
		line.words !== undefined
			? wordsView(h, line.words, tokens)
			: line.text === ""
				? [" "]
				: CodeText(h, line.text, cut(tokens ?? [], 0, line.text.length))
	const annotation =
		noteEnd && line.terminator === "" && h.small.children(" No newline at end of file")
	if (line.op === "insert") {
		return h.span.children(h.ins.attrs(sx(styles.plain)).children(...content), annotation)
	}
	if (line.op === "delete") {
		return h.span.children(h.del.attrs(sx(styles.plain)).children(...content), annotation)
	}
	return h.span.children(...content)
}

const Chevron = <M>(h: Html.H<M>, folded: boolean) =>
	h.svg
		.attrs({
			width: "12",
			height: "12",
			viewBox: "0 0 12 12",
			"aria-hidden": "true",
			...sx(styles.chevron, folded && styles.chevronFolded),
		})
		.children(
			h.path.attrs({
				d: "M3 4.5 6 7.5 9 4.5",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.5",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
		)

const CommentGlyph = <M>(h: Html.H<M>) =>
	h.svg.attrs({ width: "11", height: "11", viewBox: "0 0 16 16", "aria-hidden": "true" }).children(
		h.path.attrs({
			d: "M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.5",
			"stroke-linejoin": "round",
		}),
	)

// ---------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------

export const DiffSide = Schema.Literals(["before", "after"])
export type DiffSide = typeof DiffSide.Type

/** A discussion on one line of a change. */
export const DiffComment = Schema.Struct({
	id: Schema.String,
	/** which text the line number counts in: `after` for added and unchanged lines, `before` for removed ones */
	side: DiffSide,
	/** 1-based */
	line: Schema.Finite,
	/** how many comments the thread has, shown on its marker; 1 by default */
	count: Schema.optional(Schema.Finite),
	/** a resolved thread's marker is quieter */
	resolved: Schema.optional(Schema.Boolean),
})
export type DiffComment = typeof DiffComment.Type

/** One line of a change: a side and a 1-based line number. */
export const DiffLineRef = Schema.Struct({ side: DiffSide, line: Schema.Finite })
export type DiffLineRef = typeof DiffLineRef.Type

/** Some lines of one side, by their last: `from` is the first of them, where there is more than one. */
export const DiffLinesRef = Schema.Struct({
	...DiffLineRef.fields,
	from: Schema.optional(Schema.Finite),
})
export type DiffLinesRef = typeof DiffLinesRef.Type

/**
 * The lines being picked for a comment: from the line it began at (`anchor`) to the one reached.
 * `Dragging` with the pointer held, `Reaching` with Shift and the arrows, until the button is pressed.
 */
const Picking = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Dragging", { side: DiffSide, anchor: Schema.Finite, line: Schema.Finite }),
	Schema.TaggedStruct("Reaching", { side: DiffSide, anchor: Schema.Finite, line: Schema.Finite }),
])
type Picking = typeof Picking.Type

/** The lines between where a pick began and where it is, whichever way it went. */
const pickedLines = (picking: Exclude<Picking, { readonly _tag: "None" }>): DiffLinesRef => {
	const from = Math.min(picking.anchor, picking.line)
	const line = Math.max(picking.anchor, picking.line)
	return { side: picking.side, line, ...(from === line ? {} : { from }) }
}

export const DiffProps = Schema.Struct({
	/** this diff's id for agents, unique on the page; `diff:<id>` by default */
	agentId: Schema.optional(Schema.String),
	/** names this change in the events it sends */
	id: Schema.String,
	/** the text before the change */
	before: Schema.String,
	/** the text after the change */
	after: Schema.String,
	/** the file, step or field this changes */
	title: Schema.optional(Schema.String),
	/** the grammar its code is coloured by: `languageOfPath(path)`; plain without one */
	language: Schema.optional(Schema.NullOr(Language)),
	/** code (monospace, line numbers) or text (prose, no numbers) */
	kind: Schema.optional(Schema.Literals(["code", "text"])),
	/** both texts are a piece of a file, from who knows where in it: no line is given a number */
	piece: Schema.optional(Schema.Boolean),
	/** `unified` shows one column, `split` shows before and after side by side (one column when the box is narrow); `unified` by default */
	layout: Schema.optional(Schema.Literals(["unified", "split"])),
	/** unchanged lines shown around each change; 3 by default */
	context: Schema.optional(Schema.Finite),
	/** offers accept and reject per hunk and for all */
	perHunk: Schema.optional(Schema.Boolean),
	/** each hunk's decision, by key (controlled) */
	decisions: Schema.optional(Schema.Record(Schema.String, Decision)),
	/** decisions apply for real (a publish, a commit): an agent's are consequential */
	final: Schema.optional(Schema.Boolean),
	/** the change is no longer current: decisions are closed */
	stale: Schema.optional(Schema.Boolean),
	/** a button on the header folds the diff away, for a list of files */
	collapsible: Schema.optional(Schema.Boolean),
	/** lines (both sides together) past which the diff waits for "Load the diff"; 4,000 by default */
	largeLines: Schema.optional(Schema.Finite),
	/** discussions on lines: a marker with its count on each */
	comments: Schema.optional(Schema.Array(DiffComment)),
	/** the line whose thread shows under it, in the `thread` slot; with `from`, the last of some lines */
	openComment: Schema.optional(Schema.NullOr(DiffLinesRef)),
	/** "comment" offers a button on each line to start a discussion */
	can: Schema.optional(Schema.Array(Schema.Literals(["comment"]))),
})
export type DiffProps = typeof DiffProps.Type

const Reveal = Schema.Struct({ start: Schema.Finite, end: Schema.Finite })

const DiffModel = Schema.Struct({
	/** unchanged lines opened in each fold, by its index: from its start and from its end */
	revealed: Schema.Record(Schema.String, Reveal),
	/** how many lines are drawn before "Show more" */
	limit: Schema.Finite,
	/** a large diff the person asked to see */
	loaded: Schema.Boolean,
	folded: Schema.Boolean,
	/** the line whose comment button takes Tab: `${side}:${line}` */
	cursor: Schema.NullOr(Schema.String),
	picking: Picking,
	/** the diff's box is too narrow for side by side (measured) */
	narrow: Schema.Boolean,
})
type DiffModel = typeof DiffModel.Type

export const DiffMessage = UiSchema.TaggedEnum({
	ClickedAccept: { hunk: Schema.String },
	ClickedReject: { hunk: Schema.String },
	/** the person pressed the button: the same decision, and focus moves on (an agent's doesn't move it) */
	PressedDecision: { hunk: Schema.String, decision: Decision },
	ClickedAcceptAll: {},
	ClickedRejectAll: {},
	/** shows every unchanged line of a fold */
	ClickedExpand: { gap: Schema.Finite },
	/** shows more unchanged lines above the next change */
	ClickedExpandUp: { gap: Schema.Finite },
	/** shows more unchanged lines below the change before */
	ClickedExpandDown: { gap: Schema.Finite },
	ClickedShowMore: {},
	ClickedShowAll: {},
	ClickedLoad: {},
	ClickedFold: {},
	ClickedAddComment: { side: DiffSide, line: Schema.Finite },
	ClickedComment: { comment: Schema.String },
	/** with Shift, the arrows take more lines instead of moving on */
	PressedCommentKey: {
		key: Schema.String,
		shift: Schema.Boolean,
		side: DiffSide,
		line: Schema.Finite,
	},
	/** the pointer went down on a line's comment button: a drag from here picks the lines it passes */
	PressedLine: { side: DiffSide, line: Schema.Finite },
	DraggedTo: { line: Schema.Finite },
	/** the pointer was let go over the lines, or (`kept` false) left them */
	EndedDrag: { kept: Schema.Boolean },
	MeasuredWidth: { narrow: Schema.Boolean },
})

/** Reports whether the diff's box is too narrow for side by side, as it resizes. */
const MeasureWidth = Mount.makeStream("Diff.MeasureWidth", {}, (node: HTMLElement) =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const observer = new ResizeObserver(() => {
					Queue.offerUnsafe(queue, node.getBoundingClientRect().width < SPLIT_MIN)
				})
				observer.observe(node)
				return observer
			}),
			(observer) => Effect.sync(() => observer.disconnect()),
		),
	).pipe(
		Stream.changes,
		Stream.map((narrow) => DiffMessage.MeasuredWidth({ narrow })),
	),
)

export const DiffEvents = UiSchema.TaggedEnum({
	/** the person accepted or rejected one hunk */
	Decided: { id: Schema.String, hunk: Schema.String, decision: Decision },
	/** the person accepted or rejected every hunk at once */
	DecidedAll: { id: Schema.String, decision: Decision },
	/** start a discussion on a line, or on the lines `from` to `line`: open a comment box there (`openComment` and the `thread` slot) */
	RequestedComment: { id: Schema.String, ...DiffLinesRef.fields },
	/** a line's comment marker was clicked: show its thread */
	OpenedComment: { id: Schema.String, comment: Schema.String },
})

/** A thread opened under a line takes focus, so the person types the comment at once. */
const FocusThread = Mount.make("Diff.FocusThread", { args: {} }, (node: HTMLElement) =>
	Effect.sync(() => {
		requestAnimationFrame(() =>
			node.querySelector<HTMLElement>("textarea, input, [contenteditable=true]")?.focus(),
		)
	}).pipe(Effect.as(Component.noop)),
)

/** Lines drawn at first, and added by each "Show more". */
export const DIFF_PAGE = 500
/** Unchanged lines one "Show more above" or "below" opens. */
export const EXPAND_STEP = 20

// Diffing is the expensive part and a view runs often (every hover, every agent snapshot): keep the
// last few results, keyed by the exact texts.
type Computed = {
	readonly lines: ReadonlyArray<DiffLine>
	readonly hunks: ReadonlyArray<Hunk>
	readonly added: number
	readonly removed: number
}
const memo: Array<{
	readonly before: string
	readonly after: string
	readonly context: number
	readonly value: Computed
}> = []
export const computeDiff = (before: string, after: string, context = 3): Computed => {
	const hit = memo.find((m) => m.context === context && m.before === before && m.after === after)
	if (hit !== undefined) {
		return hit.value
	}
	const lines = diffLines(before, after)
	let added = 0
	let removed = 0
	for (const l of lines) {
		if (l.op === "insert") {
			added += 1
		} else if (l.op === "delete") {
			removed += 1
		}
	}
	const value = { lines, hunks: hunks(lines, context), added, removed }
	memo.unshift({ before, after, context, value })
	if (memo.length > 16) {
		memo.pop()
	}
	return value
}

const computed = (props: DiffProps) => computeDiff(props.before, props.after, props.context ?? 3)

const lineCount = (text: string) =>
	text === "" ? 0 : (text.match(/\n/gu)?.length ?? 0) + (text.endsWith("\n") ? 0 : 1)

/** The diff is past `largeLines` and the person hasn't asked to see it. */
const waiting = (props: DiffProps, model: DiffModel) =>
	!model.loaded && lineCount(props.before) + lineCount(props.after) > (props.largeLines ?? 4000)

const open = (props: DiffProps) => props.perHunk === true && props.stale !== true
const canComment = (props: DiffProps) => (props.can ?? []).includes("comment")

/** What the table draws, in order: lines (or pairs of lines side by side), hunk heads and folds. */
type Row =
	| { readonly _tag: "Line"; readonly key: string; readonly line: DiffLine; readonly dim: boolean }
	| {
			readonly _tag: "Pair"
			readonly key: string
			readonly left: DiffLine | null
			readonly right: DiffLine | null
			readonly dim: boolean
	  }
	| { readonly _tag: "Head"; readonly key: string; readonly hunk: Hunk }
	| {
			readonly _tag: "Fold"
			readonly key: string
			readonly gap: number
			readonly hidden: number
			readonly up: boolean
			readonly down: boolean
			/** the first line after the fold, and the last before it, for labels */
			readonly next: number | undefined
			readonly previous: number | undefined
	  }

const pairUp = (
	body: ReadonlyArray<DiffLine>,
	dim: boolean,
	prefix: string,
): ReadonlyArray<Row> => {
	const rows: Array<Row> = []
	let i = 0
	let j = 0
	for (let line = body[i]; line !== undefined; line = body[i]) {
		if (line.op === "equal") {
			rows.push({ _tag: "Pair", key: `${prefix}:${j++}`, left: line, right: line, dim })
			i += 1
			continue
		}
		const dels: Array<DiffLine> = []
		const ins: Array<DiffLine> = []
		for (let del = body[i]; del?.op === "delete"; del = body[i]) {
			dels.push(del)
			i += 1
		}
		for (let add = body[i]; add?.op === "insert"; add = body[i]) {
			ins.push(add)
			i += 1
		}
		for (let n = 0; n < Math.max(dels.length, ins.length); n += 1) {
			rows.push({
				_tag: "Pair",
				key: `${prefix}:${j++}`,
				left: dels[n] ?? null,
				right: ins[n] ?? null,
				dim,
			})
		}
	}
	return rows
}

const lineRows = (
	body: ReadonlyArray<DiffLine>,
	dim: boolean,
	prefix: string,
	split: boolean,
): ReadonlyArray<Row> =>
	split
		? pairUp(body, dim, prefix)
		: body.map((line, j) => ({ _tag: "Line" as const, key: `${prefix}:${j}`, line, dim }))

const numberOf = (line: DiffLine | undefined) => line?.after ?? line?.before

/** Every row of the diff with folds open as the person left them, before the page limit. */
const allRows = (props: DiffProps, model: DiffModel, split: boolean): ReadonlyArray<Row> => {
	const { lines, hunks: all } = computed(props)
	const decisions = props.decisions ?? {}
	const rows: Array<Row> = []
	const lineIndex = new Map(lines.map((l, i) => [l, i]))
	const lineIndexOf = (line: DiffLine | undefined) =>
		line === undefined ? undefined : lineIndex.get(line)
	const fold = (gap: number, hidden: ReadonlyArray<DiffLine>, first: boolean, last: boolean) => {
		if (hidden.length === 0) {
			return
		}
		const reveal = model.revealed[String(gap)] ?? { start: 0, end: 0 }
		const start = first ? 0 : Math.min(reveal.start, hidden.length)
		const end = last ? 0 : Math.min(reveal.end, hidden.length - start)
		if (
			start + end >= hidden.length ||
			(reveal.start >= hidden.length && !first) ||
			(reveal.end >= hidden.length && !last)
		) {
			rows.push(...lineRows(hidden, false, `gap${gap}`, split))
			return
		}
		rows.push(
			...lineRows(hidden.slice(0, start), false, `gap${gap}s`, split),
			{
				_tag: "Fold",
				key: `fold:${gap}`,
				gap,
				hidden: hidden.length - start - end,
				// before the first change there's only a change below; after the last, only one above
				up: !last,
				down: !first,
				next:
					numberOf(hidden[hidden.length - end]) ??
					numberOf(lines[(lineIndexOf(hidden.at(-1)) ?? 0) + 1]),
				previous: numberOf(hidden[start - 1]) ?? numberOf(lines[(lineIndexOf(hidden[0]) ?? 0) - 1]),
			},
			...lineRows(hidden.slice(hidden.length - end), false, `gap${gap}e`, split),
		)
	}
	let cursor = 0
	all.forEach((hunk, n) => {
		const start = lineIndexOf(hunk.lines[0]) ?? 0
		fold(n, lines.slice(cursor, start), n === 0, false)
		if (props.perHunk === true || (all.length > 1 && props.piece !== true)) {
			rows.push({ _tag: "Head", key: `head:${hunk.key}`, hunk })
		}
		rows.push(...lineRows(hunk.lines, decisions[hunk.key] === "rejected", hunk.key, split))
		cursor = start + hunk.lines.length
	})
	if (all.length > 0) {
		fold(all.length, lines.slice(cursor), false, true)
	}
	return rows
}

const isLineRow = (row: Row) => row._tag === "Line" || row._tag === "Pair"

/** The rows drawn now: everything up to the page limit, and how many lines wait past it. */
export const visibleRows = (props: DiffProps, model: DiffModel, split: boolean) => {
	const rows = allRows(props, model, split)
	let count = 0
	let cut = rows.length
	for (let i = 0; i < rows.length; i += 1) {
		const row = rows[i]
		if (row === undefined || !isLineRow(row)) {
			continue
		}
		count += 1
		if (count > model.limit) {
			cut = i
			break
		}
	}
	const shown = rows.slice(0, cut)
	const rest = rows.slice(cut).filter(isLineRow).length
	return { rows: shown, rest }
}

const lineKey = (ref: DiffLineRef) => `${ref.side}:${ref.line}`

/** Where a unified row's comments and new comments go: the after text, or the before text for a removed line. */
const unifiedRef = (line: DiffLine): DiffLineRef | null =>
	line.op === "delete"
		? line.before === undefined
			? null
			: { side: "before", line: line.before }
		: line.after === undefined
			? null
			: { side: "after", line: line.after }

/** The lines that take a comment, in reading order: what arrows move through. */
const commentTargets = (props: DiffProps, model: DiffModel): ReadonlyArray<DiffLineRef> => {
	const out: Array<DiffLineRef> = []
	for (const row of visibleRows(props, model, props.layout === "split" && !model.narrow).rows) {
		if (row._tag === "Line") {
			const ref = unifiedRef(row.line)
			if (ref !== null) {
				out.push(ref)
			}
		} else if (row._tag === "Pair") {
			if (row.left?.before !== undefined) {
				out.push({ side: "before", line: row.left.before })
			}
			if (row.right?.after !== undefined) {
				out.push({ side: "after", line: row.right.after })
			}
		}
	}
	return out
}

const CommentCursor = Html.ref("Diff.commentCursor", "button")
const AcceptButton = Html.ref("Diff.accept", "button")
const RejectButton = Html.ref("Diff.reject", "button")

/**
 * Where focus goes after a decision: the pressed button turns disabled with it, so focus moves on to
 * the next change still to decide, or to the other choice on this one, instead of dropping to the page.
 */
const afterDecision = (props: DiffProps, hunk: string, decision: Decision) => {
	const hunks = computed(props).hunks
	const at = hunks.findIndex((h) => h.key === hunk)
	const decisions: NonNullable<DiffProps["decisions"]> = {
		...(props.decisions ?? {}),
		[hunk]: decision,
	}
	const next = [...hunks.slice(at + 1), ...hunks.slice(0, Math.max(0, at))].find(
		(h) => decisions[h.key] === undefined,
	)
	const target =
		next !== undefined
			? AcceptButton.at(next.key)
			: decision === "accepted"
				? RejectButton.at(hunk)
				: AcceptButton.at(hunk)
	return HtmlCommand.focus(target, () => Component.noop)
}

const DiffAgent = contract({
	component: "Diff",
	message: DiffMessage,
	id: (props: DiffProps) => props.agentId ?? `diff:${props.id}`,
	label: (_model: DiffModel, props) => props.title ?? "Changes",
	snapshot: {
		schema: Schema.Struct({
			hunks: Schema.Array(
				Schema.Struct({
					key: Schema.String,
					added: Schema.Finite,
					removed: Schema.Finite,
					decision: Schema.NullOr(Schema.String),
					preview: Schema.String,
				}),
			),
			comments: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					side: Schema.String,
					line: Schema.Finite,
					count: Schema.Finite,
				}),
			),
			stale: Schema.Boolean,
		}),
		from: (_model, props) => ({
			hunks: computed(props)
				.hunks.slice(0, 12)
				.map((h) => ({
					key: h.key,
					added: h.added,
					removed: h.removed,
					decision: props.decisions?.[h.key] ?? null,
					preview: h.lines
						.flatMap((l) =>
							l.op === "equal" ? [] : [`${l.op === "insert" ? "+" : "-"}${l.text.slice(0, 60)}`],
						)
						.slice(0, 4)
						.join("\n"),
				})),
			comments: (props.comments ?? []).map((c) => ({
				id: c.id,
				side: c.side,
				line: c.line,
				count: c.count ?? 1,
			})),
			stale: props.stale === true,
		}),
	},
	choices: (_model, props) =>
		computed(props).hunks.map((h) => ({
			value: h.key,
			label: `+${h.added} -${h.removed} at line ${h.afterStart}`,
		})),
	actions: {
		ClickedAccept: {
			description: "Accept one change (hunk) by its key",
			enabled: (_model, props) => open(props),
			check: (_model, props, m: { readonly hunk: string }) =>
				computed(props).hunks.some((h) => h.key === m.hunk) ? undefined : `No change ${m.hunk}.`,
			settled: (_model, props, m: { readonly hunk: string }) =>
				props.decisions?.[m.hunk] === "accepted",
		},
		ClickedReject: {
			description: "Reject one change (hunk) by its key",
			enabled: (_model, props) => open(props),
			check: (_model, props, m: { readonly hunk: string }) =>
				computed(props).hunks.some((h) => h.key === m.hunk) ? undefined : `No change ${m.hunk}.`,
			settled: (_model, props, m: { readonly hunk: string }) =>
				props.decisions?.[m.hunk] === "rejected",
		},
		ClickedAcceptAll: {
			description: "Accept every change",
			enabled: (_model, props) => open(props),
		},
		ClickedRejectAll: {
			description: "Reject every change",
			enabled: (_model, props) => open(props),
		},
		ClickedAddComment: {
			description:
				"Start a discussion on a line: side `after` for added and unchanged lines, `before` for removed ones",
			enabled: (_model, props) => canComment(props),
		},
		ClickedComment: {
			description: "Open a line's discussion by its comment id",
			enabled: (_model, props) => (props.comments ?? []).length > 0,
		},
	},
})

/** With `final`, deciding is consequential and names the texts it decides on. */
const FinalDiffAgent = contract({
	component: "Diff",
	message: DiffMessage,
	id: (props: DiffProps) => props.agentId ?? `diff:${props.id}`,
	label: (_model: DiffModel, props) => props.title ?? "Changes",
	snapshot: {
		schema: Schema.Struct({
			hunks: Schema.Array(Schema.String),
			decisions: Schema.Record(Schema.String, Schema.String),
			stale: Schema.Boolean,
		}),
		from: (_model, props) => ({
			hunks: computed(props).hunks.map((h) => h.key),
			decisions: { ...props.decisions },
			stale: props.stale === true,
		}),
	},
	choices: (_model, props) =>
		computed(props).hunks.map((h) => ({
			value: h.key,
			label: `+${h.added} -${h.removed} at line ${h.afterStart}`,
		})),
	actions: {
		ClickedAccept: {
			description: "Accept one change by key; this applies it for real",
			enabled: (_model, props) => open(props),
			consequential: true,
			target: (_model, props) => ({ id: props.id, decisions: { ...props.decisions } }),
		},
		ClickedReject: {
			description: "Reject one change by key",
			enabled: (_model, props) => open(props),
			consequential: true,
			target: (_model, props) => ({ id: props.id, decisions: { ...props.decisions } }),
		},
		ClickedAcceptAll: {
			description: "Accept every change; this applies them for real",
			enabled: (_model, props) => open(props),
			consequential: true,
			target: (_model, props) => ({ id: props.id, decisions: { ...props.decisions } }),
		},
		ClickedRejectAll: {
			description: "Reject every change",
			enabled: (_model, props) => open(props),
			consequential: true,
			target: (_model, props) => ({ id: props.id, decisions: { ...props.decisions } }),
		},
	},
})

const plural = (n: number, one: string, many = `${one}s`) => formatCount(n, one, many)

const revealIn = (
	model: DiffModel,
	gap: number,
	change: (r: { readonly start: number; readonly end: number }) => {
		readonly start: number
		readonly end: number
	},
) => ({
	...model.revealed,
	[String(gap)]: change(model.revealed[String(gap)] ?? { start: 0, end: 0 }),
})

export const Diff = Html.component({
	name: "Diff",
	props: DiffProps,
	model: DiffModel,
	message: DiffMessage,
	events: DiffEvents,
	slots: ["thread"],
	// folds, pages and loads are cheap to redo and depend on texts that may change while away
	restore: (model) => ({
		...model,
		cursor: null,
		picking: { _tag: "None" as const },
		narrow: false,
	}),
}).make({
	init: () => ({
		revealed: {},
		limit: DIFF_PAGE,
		loaded: false,
		folded: false,
		cursor: null,
		picking: { _tag: "None" as const },
		narrow: false,
	}),
	subscriptions: ($) => [$.props.final === true ? FinalDiffAgent($) : DiffAgent($)],
	update: {
		ClickedAccept: ($, { hunk }) =>
			open($.props) && computed($.props).hunks.some((h) => h.key === hunk)
				? $.emit(DiffEvents.Decided({ id: $.props.id, hunk, decision: "accepted" }))
				: $.model,
		ClickedReject: ($, { hunk }) =>
			open($.props) && computed($.props).hunks.some((h) => h.key === hunk)
				? $.emit(DiffEvents.Decided({ id: $.props.id, hunk, decision: "rejected" }))
				: $.model,
		PressedDecision: ($, { hunk, decision }) =>
			open($.props) && computed($.props).hunks.some((h) => h.key === hunk)
				? $.emit(DiffEvents.Decided({ id: $.props.id, hunk, decision })).run(
						afterDecision($.props, hunk, decision),
					)
				: $.model,
		ClickedAcceptAll: ($) =>
			open($.props)
				? $.emit(DiffEvents.DecidedAll({ id: $.props.id, decision: "accepted" }))
				: $.model,
		ClickedRejectAll: ($) =>
			open($.props)
				? $.emit(DiffEvents.DecidedAll({ id: $.props.id, decision: "rejected" }))
				: $.model,
		ClickedExpand: ($, { gap }) =>
			$.evolve({
				revealed: revealIn($.model, gap, () => ({ start: Number.MAX_SAFE_INTEGER, end: 0 })),
			}),
		ClickedExpandUp: ($, { gap }) =>
			$.evolve({
				revealed: revealIn($.model, gap, (r) => ({ start: r.start, end: r.end + EXPAND_STEP })),
			}),
		ClickedExpandDown: ($, { gap }) =>
			$.evolve({
				revealed: revealIn($.model, gap, (r) => ({ start: r.start + EXPAND_STEP, end: r.end })),
			}),
		ClickedShowMore: ($) => $.evolve({ limit: (n) => n + DIFF_PAGE }),
		ClickedShowAll: ($) => $.evolve({ limit: Number.MAX_SAFE_INTEGER }),
		ClickedLoad: ($) => $.evolve({ loaded: true }),
		MeasuredWidth: ($, { narrow }) => $.evolve({ narrow }),
		ClickedFold: ($) => ($.props.collapsible === true ? $.evolve({ folded: (f) => !f }) : $.model),
		ClickedAddComment: ($, ref) =>
			canComment($.props)
				? $.evolve({ cursor: lineKey(ref), picking: { _tag: "None" } }).emit(
						DiffEvents.RequestedComment({
							id: $.props.id,
							// the lines Shift and the arrows took, when this is where they ended
							...($.model.picking._tag === "Reaching" &&
							$.model.picking.side === ref.side &&
							$.model.picking.line === ref.line
								? pickedLines($.model.picking)
								: ref),
						}),
					)
				: $.model,
		PressedLine: ($, { side, line }) =>
			canComment($.props)
				? $.evolve({ picking: { _tag: "Dragging", side, anchor: line, line } })
				: $.model,
		DraggedTo: ($, { line }) => {
			const { picking } = $.model
			return picking._tag === "Dragging" && picking.line !== line
				? $.evolve({ picking: { ...picking, line } })
				: $.model
		},
		// let go on the line it began at is a click, which the button hears itself
		EndedDrag: ($, { kept }) => {
			const { picking } = $.model
			if (picking._tag !== "Dragging") {
				return $.model
			}
			const ended = $.evolve({ picking: { _tag: "None" } })
			return kept && picking.line !== picking.anchor
				? ended.emit(DiffEvents.RequestedComment({ id: $.props.id, ...pickedLines(picking) }))
				: ended
		},
		ClickedComment: ($, { comment }) =>
			($.props.comments ?? []).some((c) => c.id === comment)
				? $.emit(DiffEvents.OpenedComment({ id: $.props.id, comment }))
				: $.model,
		// one comment button takes Tab; the arrows move it from line to line
		PressedCommentKey: ($, { key, shift, side, line }) => {
			const targets = commentTargets($.props, $.model)
			const here = targets.findIndex((t) => t.side === side && t.line === line)
			const to =
				key === "ArrowDown"
					? here + 1
					: key === "ArrowUp"
						? here - 1
						: key === "Home"
							? 0
							: key === "End"
								? targets.length - 1
								: -1
			const target = targets[to]
			if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") {
				return $.model
			}
			if (target === undefined) {
				return $.model
			}
			const { picking } = $.model
			return $.evolve({
				cursor: lineKey(target),
				picking:
					!shift || target.side !== side
						? { _tag: "None" }
						: {
								_tag: "Reaching",
								side,
								anchor:
									picking._tag === "Reaching" && picking.side === side ? picking.anchor : line,
								line: target.line,
							},
			}).run(HtmlCommand.focus(CommentCursor, () => Component.noop))
		},
	},
	view: (h, model) => {
		const p = h.props
		const code = p.kind !== "text"
		const numbered = code && p.piece !== true
		const split = p.layout === "split" && !model.narrow
		const noteEnd = newlineDiffers(p.before, p.after)
		const pending = waiting(p, model)
		const diffed = pending ? null : computed(p)
		const decisions = p.decisions ?? {}
		const small = { size: "sm" as const }
		const commenting = canComment(p) && p.stale !== true
		const comments = new Map<string, Array<DiffComment>>()
		for (const c of p.comments ?? []) {
			comments.set(lineKey(c), [...(comments.get(lineKey(c)) ?? []), c])
		}
		const opened =
			p.openComment === undefined || p.openComment === null ? null : lineKey(p.openComment)
		const targets = commenting && diffed !== null ? commentTargets(p, model) : []
		const cursor = targets.some((t) => lineKey(t) === model.cursor)
			? model.cursor
			: targets[0] === undefined
				? null
				: lineKey(targets[0])

		const { picking } = model
		const picked = picking._tag === "None" ? (p.openComment ?? null) : pickedLines(picking)
		const inPicked = (side: DiffSide, line: number | undefined) =>
			picked !== null &&
			line !== undefined &&
			picked.side === side &&
			line >= (picked.from ?? picked.line) &&
			line <= picked.line
		/** A line's row, which a drag over it takes the lines up to. */
		const dragged = (
			row: ReturnType<(typeof h.tr)["key"]>,
			before: number | undefined,
			after: number | undefined,
		) => {
			const line =
				picking._tag !== "Dragging" ? undefined : picking.side === "before" ? before : after
			return line === undefined ? row : row.on("pointerenter", DiffMessage.DraggedTo({ line }))
		}

		const addButton = (ref: DiffLineRef) => {
			if (!commenting) {
				return false
			}
			const current = lineKey(ref) === cursor
			const button = h.button
				.attrs({
					type: "button",
					tabindex: current ? "0" : "-1",
					"aria-label": `Comment on line ${ref.line}${ref.side === "before" ? " of the old version" : ""}`,
					title: "Comment on this line, or drag down for more lines",
					...sx(styles.addComment, addVisible.on),
				})
				.on("click", DiffMessage.ClickedAddComment(ref))
				.on("pointerdown", ({ button: pressed }) =>
					pressed === 0 ? DiffMessage.PressedLine(ref) : undefined,
				)
				.on(
					"keydown",
					({ key, shift }) =>
						key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End"
							? DiffMessage.PressedCommentKey({ key, shift, ...ref })
							: undefined,
					{ preventDefault: true },
				)
				.children("+")
			return current ? button.ref(CommentCursor) : button
		}

		const markers = (ref: DiffLineRef | null) => {
			if (ref === null) {
				return false
			}
			const here = comments.get(lineKey(ref)) ?? []
			if (here.length === 0) {
				return false
			}
			return h.span.attrs(sx(styles.markers)).children(
				...here.map((c) => {
					const count = c.count ?? 1
					return h.button
						.key(c.id)
						.attrs({
							type: "button",
							"aria-label": `${plural(count, "comment")} on line ${c.line}${c.resolved === true ? ", resolved" : ""}`,
							"aria-expanded": opened === lineKey(c) ? "true" : "false",
							...sx(
								styles.marker,
								opened === lineKey(c) && styles.markerOpen,
								c.resolved === true && styles.markerResolved,
							),
						})
						.on("click", DiffMessage.ClickedComment({ comment: c.id }))
						.children(CommentGlyph(h), String(count))
				}),
			)
		}

		const threadRow = (keys: ReadonlyArray<string>, key: string, cols: number) =>
			opened !== null &&
			keys.includes(opened) &&
			h.tr.key(`thread:${key}`).children(
				h.td
					.attrs({ colspan: String(cols), ...sx(styles.threadCell) })
					.onMount(FocusThread({}))
					.children(h.slots.thread),
			)

		// each side is coloured as the whole text it is, so a line inside a long comment is one
		const { language } = h.props
		const colours =
			language === undefined || language === null
				? null
				: {
						before: coloured(h.props.before, language).lines,
						after: coloured(h.props.after, language).lines,
					}
		const coloursOf = (line: DiffLine) =>
			line.after !== undefined
				? colours?.after[line.after - 1]
				: line.before !== undefined
					? colours?.before[line.before - 1]
					: undefined

		const unifiedRow = (line: DiffLine, dim: boolean, key: string) => {
			const ref = unifiedRef(line)
			const here = inPicked("after", line.after) || inPicked("before", line.before)
			return dragged(h.tr.key(key), line.before, line.after)
				.attrs(
					sx(
						line.op === "insert" && styles.added,
						line.op === "delete" && styles.removed,
						dim && styles.dim,
						here && styles.picked,
						stylex.defaultMarker(),
					),
				)
				.children(
					numbered &&
						h.td
							.attrs(sx(styles.num))
							.children(line.before === undefined ? "" : String(line.before)),
					numbered &&
						h.td.attrs(sx(styles.num)).children(line.after === undefined ? "" : String(line.after)),
					h.td
						.attrs(
							sx(
								styles.sign,
								line.op === "insert" && styles.plus,
								line.op === "delete" && styles.minus,
							),
						)
						.children(
							h.span
								.attrs({ "aria-hidden": "true" })
								.children(line.op === "insert" ? "+" : line.op === "delete" ? "−" : ""),
							ref !== null && addButton(ref),
						),
					h.td
						.attrs(sx(styles.code))
						.children(
							lineText(h, line, noteEnd, coloursOf(line)),
							markers(ref),
							line.op === "equal" &&
								line.before !== line.after &&
								markers(line.before === undefined ? null : { side: "before", line: line.before }),
						),
				)
		}

		const splitSide = (line: DiffLine | null, which: DiffSide) => {
			const n = line?.[which]
			const ref = line === null || n === undefined ? null : { side: which, line: n }
			const tint =
				line?.op === "insert"
					? styles.added
					: line?.op === "delete"
						? styles.removed
						: line === null
							? styles.empty
							: null
			return [
				numbered &&
					h.td
						.attrs(sx(styles.num, tint, inPicked(which, n) && styles.picked))
						.children(n === undefined ? "" : String(n)),
				h.td
					.attrs(
						sx(
							styles.sign,
							tint,
							line?.op === "insert" && styles.plus,
							line?.op === "delete" && styles.minus,
						),
					)
					.children(
						h.span
							.attrs({ "aria-hidden": "true" })
							.children(line?.op === "insert" ? "+" : line?.op === "delete" ? "−" : ""),
						ref !== null && addButton(ref),
					),
				h.td
					.attrs(sx(styles.code, tint))
					.children(line === null ? "" : lineText(h, line, noteEnd, coloursOf(line)), markers(ref)),
			]
		}

		const hunkHeader = (hunk: Hunk, cols: number) => {
			const decision = decisions[hunk.key]
			return h.tr.key(`head:${hunk.key}`).children(
				h.td.attrs({ colspan: String(cols), ...sx(styles.hunkCell) }).children(
					h.div.attrs(sx(styles.hunkHead)).children(
						h.span.children(`@@ −${hunk.beforeStart} +${hunk.afterStart} @@`),
						h.span.attrs(sx(styles.spacer)),
						decision !== undefined &&
							h.span
								.attrs({
									role: "status",
									...sx(
										styles.decided,
										decision === "accepted" ? styles.accepted : styles.rejected,
									),
								})
								.children(decision === "accepted" ? "✓ Accepted" : "Rejected"),
						open(p) &&
							h.button
								.ref(RejectButton.at(hunk.key))
								.attrs({
									type: "button",
									"aria-label": `Reject the change at line ${hunk.afterStart}`,
									...sx(...buttonStyle({ ...small, emphasis: "ghost" })),
								})
								.disabled(decision === "rejected")
								.on("click", DiffMessage.PressedDecision({ hunk: hunk.key, decision: "rejected" }))
								.children("Reject"),
						open(p) &&
							h.button
								.ref(AcceptButton.at(hunk.key))
								.attrs({
									type: "button",
									"aria-label": `Accept the change at line ${hunk.afterStart}`,
									...sx(...buttonStyle({ ...small, tone: "success", emphasis: "soft" })),
								})
								.disabled(decision === "accepted")
								.on("click", DiffMessage.PressedDecision({ hunk: hunk.key, decision: "accepted" }))
								.children("Accept"),
					),
				),
			)
		}

		const foldRow = (row: Extract<Row, { _tag: "Fold" }>, cols: number) => {
			const many = row.hidden > EXPAND_STEP
			const arrow = (d: string) => h.span.attrs({ "aria-hidden": "true" }).children(d)
			return h.tr.key(row.key).children(
				h.td.attrs({ colspan: String(cols), ...sx(styles.gap) }).children(
					h.div.attrs(sx(styles.gapRow)).children(
						many &&
							row.down &&
							h.button
								.attrs({
									type: "button",
									"aria-label": numbered
										? `Show ${EXPAND_STEP} more lines after line ${row.previous ?? 0}`
										: `Show ${EXPAND_STEP} more lines below`,
									...sx(styles.more),
								})
								.on("click", DiffMessage.ClickedExpandDown({ gap: row.gap }))
								.children(arrow("↓"), `${EXPAND_STEP} more`),
						many &&
							row.up &&
							h.button
								.attrs({
									type: "button",
									"aria-label": numbered
										? `Show ${EXPAND_STEP} more lines before line ${row.next ?? 1}`
										: `Show ${EXPAND_STEP} more lines above`,
									...sx(styles.more),
								})
								.on("click", DiffMessage.ClickedExpandUp({ gap: row.gap }))
								.children(arrow("↑"), `${EXPAND_STEP} more`),
						h.button
							.attrs({ type: "button", ...sx(styles.more) })
							.on("click", DiffMessage.ClickedExpand({ gap: row.gap }))
							.children(
								many
									? `Show all ${plural(row.hidden, "unchanged line")}`
									: `Show ${plural(row.hidden, "unchanged line")}`,
							),
					),
				),
			)
		}

		const table = (asSplit: boolean) => {
			const cols = asSplit ? (numbered ? 6 : 4) : numbered ? 4 : 2
			const { rows, rest } = visibleRows(p, model, asSplit)
			const drawn = (row: (typeof rows)[number]) => {
				switch (row._tag) {
					case "Head":
						return [hunkHeader(row.hunk, cols)]
					case "Fold":
						return [foldRow(row, cols)]
					case "Line": {
						const ref = unifiedRef(row.line)
						const keys = ref === null ? [] : [lineKey(ref)]
						if (row.line.op === "equal" && row.line.before !== undefined) {
							keys.push(lineKey({ side: "before", line: row.line.before }))
						}
						return [unifiedRow(row.line, row.dim, row.key), threadRow(keys, row.key, cols)]
					}
					case "Pair": {
						const keys = [
							row.left?.before === undefined
								? null
								: lineKey({ side: "before", line: row.left.before }),
							row.right?.after === undefined
								? null
								: lineKey({ side: "after", line: row.right.after }),
						].filter((k): k is string => k !== null)
						return [
							dragged(h.tr.key(row.key), row.left?.before, row.right?.after)
								.attrs(sx(row.dim && styles.dim, stylex.defaultMarker()))
								.children(...splitSide(row.left, "before"), ...splitSide(row.right, "after")),
							threadRow(keys, row.key, cols),
						]
					}
				}
			}
			const out = rows.flatMap(drawn)
			const table = h.table
				.key(asSplit ? "split" : "unified")
				.attrs(
					sx(
						styles.table,
						code ? styles.mono : styles.prose,
						picking._tag === "Dragging" && styles.picking,
					),
				)
			return (
				picking._tag === "Dragging"
					? table
							.on("pointerup", DiffMessage.EndedDrag({ kept: true }))
							.on("pointerleave", DiffMessage.EndedDrag({ kept: false }))
					: table
			).children(
				h.colgroup.children(
					...(asSplit
						? [
								numbered && h.col.attrs(sx(styles.colNum)),
								h.col.attrs(sx(styles.colSign)),
								h.col,
								numbered && h.col.attrs(sx(styles.colNum)),
								h.col.attrs(sx(styles.colSign)),
								h.col,
							]
						: [
								numbered && h.col.attrs(sx(styles.colNum)),
								numbered && h.col.attrs(sx(styles.colNum)),
								h.col.attrs(sx(styles.colSign)),
								h.col,
							]),
				),
				h.tbody.children(
					...out,
					rest > 0 &&
						h.tr.key("more").children(
							h.td.attrs({ colspan: String(cols), ...sx(styles.gap) }).children(
								h.div.attrs(sx(styles.gapRow)).children(
									h.span
										.attrs(sx(styles.gapCount))
										.children(`${plural(rest, "more line")} in this change`),
									h.button
										.attrs({ type: "button", ...sx(styles.more) })
										.on("click", DiffMessage.ClickedShowMore())
										.children(`Show ${formatNumber(Math.min(rest, DIFF_PAGE))} more`),
									rest > DIFF_PAGE &&
										h.button
											.attrs({ type: "button", ...sx(styles.more) })
											.on("click", DiffMessage.ClickedShowAll())
											.children("Show all"),
								),
							),
						),
				),
			)
		}

		const folded = p.collapsible === true && model.folded
		const bodyId = `diff-${p.id.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}-body`
		const multi = (diffed?.hunks.length ?? 0) > 1
		const frame = h.section.attrs({ "aria-label": p.title ?? "Changes", ...sx(styles.frame) })
		return (p.layout === "split" ? frame.onMount(MeasureWidth()) : frame).children(
			h.header.attrs(sx(styles.head, !folded && styles.headRule)).children(
				p.collapsible === true &&
					h.button
						.attrs({
							type: "button",
							"aria-expanded": folded ? "false" : "true",
							"aria-controls": bodyId,
							"aria-label": `${folded ? "Show" : "Hide"} ${p.title ?? "the changes"}`,
							...sx(styles.fold),
						})
						.on("click", DiffMessage.ClickedFold())
						.children(Chevron(h, folded)),
				p.title !== undefined &&
					h.h3
						.attrs({ title: p.title, ...sx(styles.title) })
						.children(h.span.attrs(sx(styles.titleText)).children(p.title)),
				diffed !== null &&
					h.span.attrs(sx(styles.counts)).children(
						h.span
							.attrs({ role: "img", "aria-label": `${diffed.added} added`, ...sx(styles.plus) })
							.children(`+${diffed.added.toLocaleString("en-US")}`),
						h.span
							.attrs({
								role: "img",
								"aria-label": `${diffed.removed} removed`,
								...sx(styles.minus),
							})
							.children(`−${diffed.removed.toLocaleString("en-US")}`),
					),
				p.stale === true && h.span.attrs(sx(styles.stale)).children("No longer current"),
				open(p) &&
					multi &&
					!folded &&
					h.span.attrs(sx(styles.actions)).children(
						h.button
							.attrs({ type: "button", ...sx(...buttonStyle({ ...small, emphasis: "ghost" })) })
							.on("click", DiffMessage.ClickedRejectAll())
							.children("Reject all"),
						h.button
							.attrs({
								type: "button",
								...sx(...buttonStyle({ ...small, tone: "success", emphasis: "soft" })),
							})
							.on("click", DiffMessage.ClickedAcceptAll())
							.children("Accept all"),
					),
			),
			!folded &&
				(diffed === null
					? h.p.attrs({ id: bodyId, ...sx(styles.large) }).children(
							`A large change: ${plural(lineCount(p.before) + lineCount(p.after), "line")} on both sides.`,
							h.button
								.attrs({ type: "button", ...sx(...buttonStyle(small)) })
								.on("click", DiffMessage.ClickedLoad())
								.children("Load the diff"),
						)
					: diffed.hunks.length === 0
						? h.p.attrs({ id: bodyId, ...sx(styles.same) }).children("No changes.")
						: h.div.attrs({ id: bodyId, ...sx(styles.body) }).children(table(split))),
		)
	},
})

// ---------------------------------------------------------------------------
// Changed files
// ---------------------------------------------------------------------------

/** One file of a change set. */
export const ChangedFile = Schema.Struct({
	/** "src/checkout.ts" */
	path: Schema.String,
	before: Schema.String,
	after: Schema.String,
	/** added, removed or renamed; modified by default */
	status: Schema.optional(Schema.Literals(["added", "removed", "modified", "renamed"])),
	/** the path it had before a rename */
	from: Schema.optional(Schema.String),
	/** its texts are pieces of the file, from who knows where in it: no line is given a number */
	piece: Schema.optional(Schema.Boolean),
	/** discussions on its lines */
	comments: Schema.optional(Schema.Array(DiffComment)),
})
export type ChangedFile = typeof ChangedFile.Type

/** A line of one file, for the open thread. */
export const FileLineRef = Schema.Struct({
	path: Schema.String,
	side: DiffSide,
	line: Schema.Finite,
})
export type FileLineRef = typeof FileLineRef.Type

export const ChangedFilesProps = Schema.Struct({
	/** this view's id for agents, unique on the page; `files:<id>` by default */
	agentId: Schema.optional(Schema.String),
	/** names this change set in the events it sends */
	id: Schema.String,
	/** what the set is: "Changes in #482" */
	label: Schema.optional(Schema.String),
	files: Schema.Array(ChangedFile),
	/** one column or side by side, for every file (controlled: the switch sends `RequestedLayout`) */
	layout: Schema.optional(Schema.Literals(["unified", "split"])),
	/** unchanged lines around each change; 3 by default */
	context: Schema.optional(Schema.Finite),
	/** "comment" offers a button on each line */
	can: Schema.optional(Schema.Array(Schema.Literals(["comment"]))),
	/** the line whose thread shows under it, in the `thread` slot */
	openComment: Schema.optional(Schema.NullOr(FileLineRef)),
})
export type ChangedFilesProps = typeof ChangedFilesProps.Type

const ChangedFilesModel = Schema.Struct({
	/** the file the tree last jumped to */
	selected: Schema.NullOr(Schema.String),
	/** the tree, on a narrow screen */
	treeOpen: Schema.Boolean,
})

export const ChangedFilesMessage = UiSchema.TaggedEnum({
	ClickedFile: { path: Schema.String },
	ClickedLayout: { layout: Schema.Literals(["unified", "split"]) },
	ToggledTree: {},
	RequestedCommentFile: { path: Schema.String, side: DiffSide, line: Schema.Finite },
	OpenedCommentFile: { path: Schema.String, comment: Schema.String },
})

export const ChangedFilesEvents = UiSchema.TaggedEnum({
	/** the person switched between one column and side by side */
	RequestedLayout: { id: Schema.String, layout: Schema.Literals(["unified", "split"]) },
	/** start a discussion on a file's line: open a comment box there with `openComment` */
	RequestedComment: { id: Schema.String, path: Schema.String, side: DiffSide, line: Schema.Finite },
	/** a comment marker was clicked: show its thread */
	OpenedComment: { id: Schema.String, path: Schema.String, comment: Schema.String },
})

const treeNarrow = "@container files (max-width: 760px)"

const fileStyles = stylex.create({
	// the container; its query can't style the container itself, so the grid is the element inside
	frame: { containerName: "files", containerType: "inline-size", minWidth: 0 },
	grid: {
		display: "grid",
		gridTemplateColumns: {
			default: "minmax(200px, 240px) minmax(0, 1fr)",
			[treeNarrow]: "minmax(0, 1fr)",
		},
		alignItems: "start",
		gap: space.xl,
		minWidth: 0,
	},
	bar: {
		gridColumnStart: "1",
		gridColumnEnd: "-1",
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.md,
		fontSize: font.sm,
		color: color.muted,
	},
	barTitle: { margin: 0, fontSize: font.sm, fontWeight: 600, color: color.fg },
	treeToggle: { display: { default: "none", [treeNarrow]: "inline-flex" } },
	tree: {
		position: { default: "sticky", [treeNarrow]: "static" },
		insetBlockStart: space.md,
		maxHeight: { default: "calc(100dvh - 32px)", [treeNarrow]: "none" },
		overflowY: "auto",
		margin: 0,
		padding: space.xs,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		listStyle: "none",
		fontSize: font.sm,
	},
	treeHidden: { display: { default: "block", [treeNarrow]: "none" } },
	list: { margin: 0, padding: 0, listStyle: "none" },
	nested: { paddingInlineStart: space.lg },
	folder: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minHeight: 28,
		paddingInline: space.sm,
		color: color.muted,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		overflowWrap: "anywhere",
	},
	file: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		width: "100%",
		minHeight: { default: 30, "@media (pointer: coarse)": 40 },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	fileOn: { backgroundColor: color.selected },
	fileName: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	status: { flexShrink: 0, width: 12, fontWeight: 600, textAlign: "center" },
	statusAdded: { color: color.success },
	statusRemoved: { color: color.danger },
	statusModified: { color: color.warning },
	statusRenamed: { color: color.info },
	badge: {
		display: "inline-flex",
		alignItems: "center",
		gap: 3,
		flexShrink: 0,
		color: color.info,
		fontFamily: font.sans,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
	},
	stat: { flexShrink: 0, fontVariantNumeric: "tabular-nums" },
	files: { display: "flex", flexDirection: "column", gap: space.lg, minWidth: 0 },
	anchor: { scrollMarginTop: space.xl, outline: "none", minWidth: 0 },
	segmented: {
		// too narrow for side by side: every file shows one column, so there is nothing to choose
		display: { default: "inline-flex", "@container files (max-width: 640px)": "none" },
		marginInlineStart: "auto",
		padding: 2,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
	},
	segment: {
		minHeight: { default: 26, "@media (pointer: coarse)": 40 },
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: "transparent",
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: 500,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	segmentOn: { backgroundColor: color.panel, color: color.fg, boxShadow: elevation.control },
})

type TreeNode = {
	readonly name: string
	readonly path: string
	readonly folders: Array<TreeNode>
	readonly files: Array<ChangedFile>
}

/** Files grouped by folder, with a folder of one folder folded into its name: "src/kit". */
export const fileTree = (files: ReadonlyArray<ChangedFile>): TreeNode => {
	const root: TreeNode = { name: "", path: "", folders: [], files: [] }
	for (const file of files) {
		const parts = file.path.split("/")
		let node = root
		for (const part of parts.slice(0, -1)) {
			let next = node.folders.find((f) => f.name === part)
			if (next === undefined) {
				next = {
					name: part,
					path: node.path === "" ? part : `${node.path}/${part}`,
					folders: [],
					files: [],
				}
				node.folders.push(next)
			}
			node = next
		}
		node.files.push(file)
	}
	const squash = (node: TreeNode): TreeNode => {
		const folders = node.folders.map(squash)
		if (node.name !== "" && node.files.length === 0 && folders.length === 1) {
			const only = folders[0]
			if (only !== undefined) {
				return { ...only, name: `${node.name}/${only.name}` }
			}
		}
		return { ...node, folders }
	}
	return squash(root)
}

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
const SelectedFile = Html.ref("ChangedFiles.selected", "div")

const openThreads = (file: ChangedFile) =>
	(file.comments ?? []).filter((c) => c.resolved !== true).reduce((n, c) => n + (c.count ?? 1), 0)

const ChangedFilesAgent = contract({
	component: "ChangedFiles",
	message: ChangedFilesMessage,
	id: (props: ChangedFilesProps) => props.agentId ?? `files:${props.id}`,
	label: (_model: typeof ChangedFilesModel.Type, props) => props.label ?? "Changed files",
	snapshot: {
		schema: Schema.Struct({
			layout: Schema.String,
			files: Schema.Array(
				Schema.Struct({
					path: Schema.String,
					status: Schema.String,
					added: Schema.Finite,
					removed: Schema.Finite,
					comments: Schema.Finite,
				}),
			),
		}),
		from: (_model, props) => ({
			layout: props.layout ?? "unified",
			files: props.files.map((f) => {
				const d = computeDiff(f.before, f.after, props.context ?? 3)
				return {
					path: f.path,
					status: f.status ?? "modified",
					added: d.added,
					removed: d.removed,
					comments: openThreads(f),
				}
			}),
		}),
	},
	choices: (_model, props) => props.files.map((f) => ({ value: f.path, label: f.path })),
	actions: {
		ClickedFile: { description: "Jump to a file by its path" },
		ClickedLayout: {
			description: "Show the files in one column (unified) or side by side (split)",
		},
	},
})

/**
 * Every file of a change, with a tree to jump between them: each file's status, size and open
 * discussions. The tree sits beside the files, and above them in a narrow box behind a button.
 */
export const ChangedFiles = Html.component({
	name: "ChangedFiles",
	props: ChangedFilesProps,
	model: ChangedFilesModel,
	message: ChangedFilesMessage,
	events: ChangedFilesEvents,
	slots: ["thread"],
}).make({
	init: () => ({ selected: null, treeOpen: false }),
	subscriptions: ($) => [ChangedFilesAgent($)],
	update: {
		ClickedFile: ($, { path }) =>
			$.props.files.some((f) => f.path === path)
				? $.evolve({ selected: path, treeOpen: false }).run(
						HtmlCommand.focus(SelectedFile, () => Component.noop),
					)
				: $.model,
		ClickedLayout: ($, { layout }) =>
			($.props.layout ?? "unified") === layout
				? $.model
				: $.emit(ChangedFilesEvents.RequestedLayout({ id: $.props.id, layout })),
		ToggledTree: ($) => $.evolve({ treeOpen: (o) => !o }),
		RequestedCommentFile: ($, { path, side, line }) =>
			$.emit(ChangedFilesEvents.RequestedComment({ id: $.props.id, path, side, line })),
		OpenedCommentFile: ($, { path, comment }) =>
			$.emit(ChangedFilesEvents.OpenedComment({ id: $.props.id, path, comment })),
	},
	view: (h, model) => {
		const p = h.props
		const layout = p.layout ?? "unified"
		const sizes = new Map(
			p.files.map((f) => [f.path, computeDiff(f.before, f.after, p.context ?? 3)] as const),
		)
		let added = 0
		let removed = 0
		for (const d of sizes.values()) {
			added += d.added
			removed += d.removed
		}
		const statusGlyph = (file: ChangedFile) => {
			const status = file.status ?? "modified"
			const letter = { added: "A", removed: "D", modified: "M", renamed: "R" }[status]
			const tone = {
				added: fileStyles.statusAdded,
				removed: fileStyles.statusRemoved,
				modified: fileStyles.statusModified,
				renamed: fileStyles.statusRenamed,
			}[status]
			return h.span
				.attrs({ title: status, "aria-label": status, role: "img", ...sx(fileStyles.status, tone) })
				.children(letter)
		}
		const fileRow = (file: ChangedFile) => {
			const d = sizes.get(file.path)
			const threads = openThreads(file)
			return h.li.key(file.path).children(
				h.button
					.attrs({
						type: "button",
						title: file.path,
						"aria-current": model.selected === file.path ? "true" : undefined,
						...sx(fileStyles.file, model.selected === file.path && fileStyles.fileOn),
					})
					.on("click", ChangedFilesMessage.ClickedFile({ path: file.path }))
					.children(
						statusGlyph(file),
						h.span.attrs(sx(fileStyles.fileName)).children(baseName(file.path)),
						threads > 0 &&
							h.span
								.attrs({
									"aria-label": plural(threads, "open comment"),
									role: "img",
									...sx(fileStyles.badge),
								})
								.children(CommentGlyph(h), String(threads)),
						d !== undefined &&
							h.span
								.attrs({ "aria-hidden": "true", ...sx(fileStyles.stat) })
								.children(
									h.span.attrs(sx(styles.plus)).children(`+${d.added}`),
									" ",
									h.span.attrs(sx(styles.minus)).children(`−${d.removed}`),
								),
					),
			)
		}
		const branch = (node: TreeNode): ReadonlyArray<ReturnType<typeof fileRow>> => [
			...node.folders.map((folder) =>
				h.li
					.key(`dir:${folder.path}`)
					.children(
						h.div
							.attrs(sx(fileStyles.folder))
							.children(h.span.attrs({ "aria-hidden": "true" }).children("▾"), `${folder.name}/`),
						h.ul
							.attrs({ role: "group", ...sx(fileStyles.list, fileStyles.nested) })
							.children(...branch(folder)),
					),
			),
			...node.files.map(fileRow),
		]
		const navId = `files-${p.id.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}-tree`
		return h.div
			.attrs({ role: "region", "aria-label": p.label ?? "Changed files", ...sx(fileStyles.frame) })
			.children(
				h.div.attrs(sx(fileStyles.grid)).children(
					h.div.attrs(sx(fileStyles.bar)).children(
						h.h2
							.attrs(sx(fileStyles.barTitle))
							.children(plural(p.files.length, "file"), " changed"),
						h.span.attrs(sx(styles.counts)).children(
							h.span
								.attrs({
									role: "img",
									"aria-label": `${formatCount(added, "line")} added`,
									...sx(styles.plus),
								})
								.children(`+${formatNumber(added)}`),
							h.span
								.attrs({
									role: "img",
									"aria-label": `${formatCount(removed, "line")} removed`,
									...sx(styles.minus),
								})
								.children(`−${formatNumber(removed)}`),
						),
						h.button
							.attrs({
								type: "button",
								"aria-expanded": model.treeOpen ? "true" : "false",
								"aria-controls": navId,
								...sx(...buttonStyle({ size: "sm", emphasis: "outline" }), fileStyles.treeToggle),
							})
							.on("click", ChangedFilesMessage.ToggledTree())
							.children(model.treeOpen ? "Hide files" : "Show files"),
						h.div
							.attrs({ role: "group", "aria-label": "Layout", ...sx(fileStyles.segmented) })
							.children(
								...(["unified", "split"] as const).map((l) =>
									h.button
										.key(l)
										.attrs({
											type: "button",
											"aria-pressed": layout === l ? "true" : "false",
											...sx(fileStyles.segment, layout === l && fileStyles.segmentOn),
										})
										.on("click", ChangedFilesMessage.ClickedLayout({ layout: l }))
										.children(l === "unified" ? "Unified" : "Split"),
								),
							),
					),
					h.nav
						.attrs({
							id: navId,
							"aria-label": "Files",
							...sx(fileStyles.tree, !model.treeOpen && fileStyles.treeHidden),
						})
						.children(
							h.ul
								.attrs({ role: "list", ...sx(fileStyles.list) })
								.children(...branch(fileTree(p.files))),
						),
					p.files.length === 0
						? h.p.attrs(sx(styles.same)).children("No files changed.")
						: h.div.attrs(sx(fileStyles.files)).children(
								...p.files.map((file) => {
									const anchor = h.div.key(file.path).attrs({
										tabindex: "-1",
										"aria-label": file.path,
										role: "group",
										...sx(fileStyles.anchor),
									})
									return (
										model.selected === file.path ? anchor.ref(SelectedFile) : anchor
									).children(
										Diff(h, {
											key: file.path,
											props: {
												id: file.path,
												agentId: `${p.agentId ?? `files:${p.id}`}:${file.path}`,
												title:
													file.status === "renamed" && file.from !== undefined
														? `${file.from} → ${file.path}`
														: file.path,
												before: file.before,
												after: file.after,
												...(file.piece === true ? { piece: true } : {}),
												language: languageOfPath(file.path),
												layout,
												context: p.context ?? 3,
												collapsible: true,
												comments: file.comments ?? [],
												can: p.can ?? [],
												openComment:
													p.openComment !== undefined &&
													p.openComment !== null &&
													p.openComment.path === file.path
														? { side: p.openComment.side, line: p.openComment.line }
														: null,
											},
											onEmit: {
												Decided: () => undefined,
												DecidedAll: () => undefined,
												RequestedComment: ({ side, line }) =>
													ChangedFilesMessage.RequestedCommentFile({ path: file.path, side, line }),
												OpenedComment: ({ comment }) =>
													ChangedFilesMessage.OpenedCommentFile({ path: file.path, comment }),
											},
											slots: {
												thread:
													p.openComment !== undefined &&
													p.openComment !== null &&
													p.openComment.path === file.path
														? h.slots.thread
														: false,
											},
										}),
									)
								}),
							),
				),
			)
	},
})
