import { Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { MarqueeTakes } from "../ui/uicontext/components/canvas/Hit.ts"

// How each person likes every board: the choice is theirs, kept by this browser, not the board's. A
// browser that refuses storage, or one that kept nothing, starts with `FIRST`.

/** Pen mode: not offered until a stylus is used on this machine, then on until it is put off. */
export const PenMode = Schema.Literals(["unseen", "on", "off"])
export type PenMode = typeof PenMode.Type

export const Choices = Schema.Struct({
	/** the grid is drawn under the board; a plain sheet until asked for */
	grid: Schema.Boolean,
	/** what a drag over the board selects: what it goes wholly round, until asked for what it touches */
	marquee: MarqueeTakes,
	/** a line under the tools says what the one in hand can do */
	hints: Schema.Boolean,
	/** what is moved or sized lines up with the shapes around it; the grid, when shown, comes first */
	objects: Schema.Boolean,
	/** whether fingers move around the board while a stylus draws: put on by the first one used here */
	pen: PenMode,
})
export type Choices = typeof Choices.Type

/** Some of them, changed at once. */
export const SomeChoices = Schema.Struct({
	grid: Schema.optionalKey(Schema.Boolean),
	marquee: Schema.optionalKey(MarqueeTakes),
	hints: Schema.optionalKey(Schema.Boolean),
	objects: Schema.optionalKey(Schema.Boolean),
	pen: Schema.optionalKey(PenMode),
})

export const FIRST: Choices = {
	grid: false,
	marquee: "enclosed",
	hints: true,
	objects: true,
	pen: "unseen",
}

/** The grid's cell: what is drawn, moved and sized with the grid shown lands on it. */
export const CELL = 20

const GRID_KEY = "whiteboard-grid"
const MARQUEE_KEY = "whiteboard-marquee"

const HINTS_KEY = "whiteboard-hints"
const OBJECTS_KEY = "whiteboard-snap-objects"
const PEN_KEY = "whiteboard-pen"

const isTakes = Schema.is(MarqueeTakes)
const isPen = Schema.is(PenMode)

/** Reads what this person chose. */
export const ReadChoices = Mount.make("Board.ReadChoices", {}, () =>
	Effect.sync((): Choices => {
		try {
			const marquee = localStorage.getItem(MARQUEE_KEY)
			const pen = localStorage.getItem(PEN_KEY)
			return {
				grid: localStorage.getItem(GRID_KEY) === "shown",
				marquee: isTakes(marquee) ? marquee : FIRST.marquee,
				hints: localStorage.getItem(HINTS_KEY) !== "hidden",
				objects: localStorage.getItem(OBJECTS_KEY) !== "off",
				pen: isPen(pen) ? pen : FIRST.pen,
			}
		} catch {
			return FIRST
		}
	}),
)

/** Keeps what this person chose for their next boards. */
export const KeepChoices = AppCommand.make(
	"whiteboard/KeepChoices",
	{ args: { choices: Choices } },
	({ choices }) =>
		Effect.sync(() => {
			try {
				if (choices.grid) {
					localStorage.setItem(GRID_KEY, "shown")
				} else {
					localStorage.removeItem(GRID_KEY)
				}
				localStorage.setItem(MARQUEE_KEY, choices.marquee)
				if (choices.hints) {
					localStorage.removeItem(HINTS_KEY)
				} else {
					localStorage.setItem(HINTS_KEY, "hidden")
				}
				if (choices.objects) {
					localStorage.removeItem(OBJECTS_KEY)
				} else {
					localStorage.setItem(OBJECTS_KEY, "off")
				}
				localStorage.setItem(PEN_KEY, choices.pen)
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
