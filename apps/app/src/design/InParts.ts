import { fromHtml } from "@kira/board/CanvasHtml"
import type { Canvas, Home, Op } from "@kira/board/Canvas"
import { CANVAS_OPS, HTML_LIMIT } from "@kira/board/Designs"
import { drawnOps } from "@kira/board/DrawOps"
import { pastedFrom } from "@kira/board/CopiedWords"
import type { PastedFrom } from "@kira/board/CopiedWords"

// A drawing with more in it than one call takes, as calls that each do: a saved design file's, and
// a page's brought in with its style sheets.

export const bytesOf = (value: unknown): number =>
	new TextEncoder().encode(JSON.stringify(value)).length

/** The most one call carries, in bytes: as much as the HTML of one drawing may be. */
const CALL_BYTES = 400_000

/** The changes that make a design, in calls that each take: few enough of them, and small enough. */
export const callsOf = (ops: ReadonlyArray<Op>): ReadonlyArray<ReadonlyArray<Op>> => {
	const made: Array<Array<Op>> = []
	let room = 0
	for (const op of ops) {
		const size = bytesOf(op)
		const last = made.at(-1)
		if (last === undefined || last.length === CANVAS_OPS || size > room) {
			made.push([op])
			room = CALL_BYTES - size
		} else {
			last.push(op)
			room -= size
		}
	}
	return made
}

/** HTML shorter than this holds fewer layers than one call takes, whatever is in it. */
export const FEW_WORDS = 10_000

interface Parts {
	readonly calls: ReadonlyArray<ReadonlyArray<Op>>
	/** the layers put straight in the home */
	readonly tops: ReadonlyArray<string>
	/** where the HTML was copied from: a part says nothing of it */
	readonly pasted: PastedFrom
}

/** HTML too much for one drawing, as the changes that draw it; undefined for what one takes. */
export const inParts = (
	canvas: Canvas,
	home: Home,
	html: string,
	minted: string,
): Parts | undefined => {
	// which pictures are the design's own is the board's to say, as each call arrives
	const read = fromHtml(html, () => true)
	if (typeof read === "string") {
		return undefined
	}
	const { ops, tops } = drawnOps(canvas, read.layers, () => home, `page-${minted}-`, {
		theme: read.tokens,
		moved: read.motions,
	})
	return ops.length <= CANVAS_OPS && html.length <= HTML_LIMIT
		? undefined
		: { calls: callsOf(ops), tops, pasted: pastedFrom(html) }
}
