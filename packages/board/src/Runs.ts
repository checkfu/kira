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
