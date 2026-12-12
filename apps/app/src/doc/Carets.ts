import { Option, Schema } from "effect"
import { personColor } from "../PersonColor.ts"
import type { Pointed } from "../PulseLine.ts"
import { Range } from "../ui/uicontext/components/Blocks.ts"

// Where the others on a doc are in its text. A page says its own caret over the live line, as the
// editor's range; what comes back from the others is whatever their pages sent, so it is read
// here and anything that is not a place in the text is no caret.

/** One other tab's place in the text: whose it is, and the caret or the selection. */
export const Caret = Schema.Struct({ tab: Schema.Finite, from: Schema.String, range: Range })
export type Caret = typeof Caret.Type

const rangeOf = Schema.decodeUnknownOption(Range)

/** The carets after one tab's news: its caret moved, or (null, or not a place) it has none now. */
export const pointed = (carets: ReadonlyArray<Caret>, point: Pointed): ReadonlyArray<Caret> => {
	const range = Option.getOrUndefined(rangeOf(point.at))
	const others = carets.filter((caret) => caret.tab !== point.tab)
	return range === undefined ? others : [...others, { tab: point.tab, from: point.from, range }]
}

/** The carets of those still here: someone who has gone takes theirs along, told of or not. */
export const present = (
	carets: ReadonlyArray<Caret>,
	people: ReadonlyArray<string>,
): ReadonlyArray<Caret> => carets.filter((caret) => people.includes(caret.from))

/** The carets as the editor draws them: each in its person's color, under their name. */
export const drawnCarets = (carets: ReadonlyArray<Caret>, nameOf: (email: string) => string) =>
	carets.map((caret) => ({
		id: String(caret.tab),
		range: caret.range,
		color: personColor(caret.from),
		name: nameOf(caret.from),
	}))
