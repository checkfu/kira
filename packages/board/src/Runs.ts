import * as Schema from "effect/Schema"

/**
 * The parts of a text drawn differently from the rest of it: one word red, another bold.
 *
 * A text's content stays its plain words, so what finds, names or counts words reads them as
 * before. Beside them it may hold runs: from one letter to another, and the styles drawn over
 * the text's own there. Runs are in order and never overlap, and none is empty.
 *
 * Pure: no document and no canvas. Whether a run's styles may be drawn is the engine's to check
 * (Canvas.ts), as a layer's are.
 */

/** What part of a text may have of its own: its type and color, never a box or a background. */
const PROPS = [
	"color",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"letter-spacing",
	"line-height",
	"text-transform",
	"text-decoration-line",
	"text-decoration-style",
	"text-decoration-color",
	"text-decoration-thickness",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
] as const
export const RUN_PROPS: ReadonlySet<string> = new Set(PROPS)

/** The most runs one text holds. */
export const RUNS_MOST = 2000

/** Part of a text: the letters from `from` up to `to`, counted as JavaScript counts them. */
export const Run = Schema.Struct({
	from: Schema.Int,
	to: Schema.Int,
	styles: Schema.Record(Schema.String, Schema.String),
})
export type Run = typeof Run.Type

/** A text's words, with the parts of them drawn differently; none is left out, not empty. */
export interface Rich {
	readonly content: string
	readonly runs?: ReadonlyArray<Run> | undefined
}

/** A stretch of a text drawn one way: what it says, and its own styles, none for the text's. */
export interface Piece {
	readonly text: string
	readonly styles: ReadonlyMap<string, string>
}

const NONE: ReadonlyMap<string, string> = new Map()

/** Whether runs are in order, within the words, and none is empty or over another. */
export const inOrder = (content: string, runs: ReadonlyArray<Run>): boolean => {
	let end = 0
	return runs.every(({ from, to, styles }) => {
		const fits = from >= end && to > from && to <= content.length && Object.keys(styles).length > 0
		end = to
		return fits
	})
}

/** A text as the stretches it is drawn in, in order, every letter in one. */
export const piecesOf = ({ content, runs = [] }: Rich): ReadonlyArray<Piece> => {
	const pieces: Array<Piece> = []
	let at = 0
	const put = (to: number, styles: ReadonlyMap<string, string>) => {
		if (to > at) {
			pieces.push({ text: content.slice(at, to), styles })
			at = to
		}
	}
	for (const run of runs) {
		put(run.from, NONE)
		put(run.to, new Map(Object.entries(run.styles)))
	}
	put(content.length, NONE)
	return pieces
}

const inOneOrder = (styles: ReadonlyMap<string, string>) =>
	PROPS.flatMap((prop) => {
		const value = styles.get(prop)
		return value === undefined ? [] : [[prop, value] as const]
	})

const sameStyles = (one: Readonly<Record<string, string>>, other: typeof one): boolean => {
	const props = Object.entries(one)
	return (
		props.length === Object.keys(other).length &&
		props.every(([prop, value]) => other[prop] === value)
	)
}

/** Stretches as one text: those side by side and drawn alike are one run, and empty ones none. */
export const richOf = (pieces: ReadonlyArray<Piece>): Rich => {
	const runs: Array<Run> = []
	let content = ""
	for (const { text, styles } of pieces) {
		const from = content.length
		content += text
		const own = Object.fromEntries(inOneOrder(styles))
		const last = runs.at(-1)
		if (text === "" || Object.keys(own).length === 0) {
			continue
		}
		if (last !== undefined && last.to === from && sameStyles(last.styles, own)) {
			runs[runs.length - 1] = { ...last, to: content.length }
		} else {
			runs.push({ from, to: content.length, styles: own })
		}
	}
	return runs.length === 0 ? { content } : { content, runs }
}

/** Whether two texts' runs are the same; a text with none is the same as one with an empty list. */
export const sameRuns = (
	one: ReadonlyArray<Run> | undefined = [],
	other: ReadonlyArray<Run> | undefined = [],
): boolean =>
	one.length === other.length &&
	one.every((run, index) => {
		const its = other[index]
		return (
			its !== undefined &&
			run.from === its.from &&
			run.to === its.to &&
			sameStyles(run.styles, its.styles)
		)
	})

/**
 * Stretches as a page shows their words: spaces and line ends run together are one space, and
 * none is left at either end of a line. A no-break space is kept, and so is a break, written "\n"
 * in a stretch of its own.
 */
export const collapsed = (pieces: ReadonlyArray<Piece>): ReadonlyArray<Piece> => {
	const kept: Array<Piece> = []
	// a space waits for a word after it on its line: one that ends a line is never written
	let waiting: Piece | undefined
	let started = false
	for (const { text, styles } of pieces) {
		if (text === "\n") {
			waiting = undefined
			started = false
			kept.push({ text, styles })
			continue
		}
		for (const part of text.split(/([ \t\n\r\f]+)/u)) {
			if (part === "") {
				continue
			}
			if (/^[ \t\n\r\f]/u.test(part)) {
				waiting = started ? (waiting ?? { text: " ", styles }) : undefined
				continue
			}
			if (waiting !== undefined) {
				kept.push(waiting)
				waiting = undefined
			}
			kept.push({ text: part, styles })
			started = true
		}
	}
	return kept
}

/** The first `most` letters of a text, with the runs in them. */
export const cutTo = (rich: Rich, most: number): Rich =>
	rich.content.length <= most
		? rich
		: richOf(
				piecesOf({
					content: rich.content.slice(0, most),
					runs: (rich.runs ?? []).flatMap((run) =>
						run.from < most ? [{ ...run, to: Math.min(run.to, most) }] : [],
					),
				}),
			)

/** A part of a text, from one letter up to another. */
export interface Part {
	readonly from: number
	readonly to: number
}

/** A text's stretches cut so that a part of it is whole ones: those before it, in it and after it. */
const cutAt = (rich: Rich, { from, to }: Part) => {
	const before: Array<Piece> = []
	const within: Array<Piece> = []
	const after: Array<Piece> = []
	let at = 0
	for (const { text, styles } of piecesOf(rich)) {
		const start = Math.max(0, Math.min(text.length, from - at))
		const end = Math.max(start, Math.min(text.length, to - at))
		before.push({ text: text.slice(0, start), styles })
		within.push({ text: text.slice(start, end), styles })
		after.push({ text: text.slice(end), styles })
		at += text.length
	}
	return { before, within: within.filter((each) => each.text !== ""), after }
}

/** The stretches in a part of a text, or of all of it. */
export const piecesIn = (rich: Rich, part: Part): ReadonlyArray<Piece> => cutAt(rich, part).within

/**
 * A text with a part of it given styles; null takes one off, so the part is drawn as the text is.
 * So does the value the text has itself (`own`).
 */
export const restyled = (
	rich: Rich,
	part: Part,
	styles: ReadonlyArray<readonly [string, string | null]>,
	own: Readonly<Record<string, string>> = {},
): Rich => {
	const { before, within, after } = cutAt(rich, part)
	return richOf([
		...before,
		...within.map((piece) => {
			const now = new Map(piece.styles)
			for (const [prop, value] of styles) {
				if (value === null || value === own[prop]) {
					now.delete(prop)
				} else {
					now.set(prop, value)
				}
			}
			return { text: piece.text, styles: now }
		}),
		...after,
	])
}

/** A text with none of these properties set on any part of it: each is the text's own again. */
export const without = (rich: Rich, props: ReadonlyArray<string>): Rich =>
	restyled(
		rich,
		{ from: 0, to: rich.content.length },
		props.map((prop) => [prop, null] as const),
	)

/**
 * A text holding other words, where only words are known: what is the same at its start and its
 * end keeps how it was drawn, and what is new between them is drawn as the letter before it.
 */
export const reworded = (rich: Rich, content: string): Rich => {
	if (rich.runs === undefined) {
		return { content }
	}
	const was = rich.content
	const most = Math.min(was.length, content.length)
	let start = 0
	while (start < most && was[start] === content[start]) {
		start += 1
	}
	let end = 0
	while (end < most - start && was.at(-1 - end) === content.at(-1 - end)) {
		end += 1
	}
	const { before, after } = cutAt(rich, { from: start, to: was.length - end })
	const beside = before.findLast((each) => each.text !== "")
	return richOf([
		...before,
		{ text: content.slice(start, content.length - end), styles: beside?.styles ?? NONE },
		...after,
	])
}
