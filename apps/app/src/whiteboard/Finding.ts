import { searchFold } from "@kira/board/SearchTerms"
import { Schema } from "effect"
import { boundsOf, indexScene, isHidden } from "../ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"

// Finding words on a board: a text, the words in a shape or on an arrow, a note, and a frame by its
// name. What matches is worked out from the board as it is, so a match somebody deletes is no longer
// counted.

/**
 * The find field, open or not, the words in it, which match is the one shown, and how many times one
 * was asked for. Closed, it keeps the words: opened again they are there, to go on with or type over.
 */
export const Finding = Schema.Struct({
	open: Schema.Boolean,
	words: Schema.String,
	at: Schema.Int,
	ask: Schema.Int,
})
export type Finding = typeof Finding.Type

/** Nothing looked for yet. */
export const NOTHING_SOUGHT: Finding = { open: false, words: "", at: 0, ask: 0 }

/** What a shape says: a frame, its name, and the rest what is written in them. */
const saidBy = (shape: Shape) => (shape.kind === "frame" ? shape.name : (shape.text ?? ""))

/** Lowercase, with any run of spaces as one: a phrase is found over the end of a line. */
const plain = (words: string) => searchFold(words).replaceAll(/\s+/gu, " ")

/** The ids of the shapes that say `words`, as they are read: from the top down, then across. */
export const matchesOf = (
	shapes: ReadonlyArray<Shape>,
	words: string,
): ReadonlyArray<Shape["id"]> => {
	const wanted = plain(words).trim()
	if (wanted === "") {
		return []
	}
	const index = indexScene(shapes)
	return shapes
		.flatMap((shape) =>
			plain(saidBy(shape)).includes(wanted) && !isHidden(index, shape)
				? [{ id: shape.id, ...boundsOf(index, shape) }]
				: [],
		)
		.toSorted((a, b) => a.y - b.y || a.x - b.x)
		.map(({ id }) => id)
}

/** The next match, or the one before, going round at either end. */
export const steppedTo = (finding: Finding, matches: number, by: 1 | -1): Finding =>
	matches === 0
		? finding
		: {
				...finding,
				// a match may have gone since: the one shown is never past the last
				at: (Math.min(finding.at, matches - 1) + by + matches) % matches,
				ask: finding.ask + 1,
			}

/** The match shown, or none. */
export const foundAt = (finding: Finding, matches: ReadonlyArray<string>) =>
	matches[Math.min(finding.at, matches.length - 1)]
