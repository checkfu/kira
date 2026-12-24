import type { FieldShortcut } from "./domain/Record.ts"
import type { KeymapEntry } from "./RecordKeys.ts"

// A board's keys. It takes the record views' shared keymap (RecordKeys: j and k move, Enter opens,
// a field's letter opens its picker on the focused record) and adds its second direction: h and l,
// or the arrows, go to the column beside. One table binds the keys and words the keymap, so a key
// cannot be bound without being listed.

export type BoardDirection = "Up" | "Down" | "Left" | "Right"

/** Each move: the keys that ask for it, as a keydown names them, and as a keymap shows them. */
export const BOARD_MOVES = [
	{ id: "move.next", direction: "Down", keys: ["j", "ArrowDown"], shows: ["j", "↓"] },
	{ id: "move.previous", direction: "Up", keys: ["k", "ArrowUp"], shows: ["k", "↑"] },
	{ id: "board.left", direction: "Left", keys: ["h", "ArrowLeft"], shows: ["h", "←"] },
	{ id: "board.right", direction: "Right", keys: ["l", "ArrowRight"], shows: ["l", "→"] },
] as const satisfies ReadonlyArray<{
	/** names its letter for a person who changes it (OwnKeys.ts) */
	readonly id: string
	readonly direction: BoardDirection
	readonly keys: ReadonlyArray<string>
	readonly shows: ReadonlyArray<string>
}>

/** Every key that moves over a board, as a keydown names it. */
export const BOARD_MOVE_KEYS: ReadonlyArray<string> = BOARD_MOVES.flatMap((move) => move.keys)

/** The letters a board answers, each with its id: its moves', then the fields'. */
export const boardKeyRows = (shortcuts: ReadonlyArray<FieldShortcut>) => [
	...BOARD_MOVES.map(({ id, keys }) => ({ id, key: keys[0] })),
	...shortcuts,
]

/** The key that opens the focused card. */
export const BOARD_OPEN_KEY = "Enter"

/** The move a key asks for, if it is a move's: a letter in either case, or an arrow. */
export const boardMoveOf = (key: string): BoardDirection | undefined => {
	const named = key.length === 1 ? key.toLowerCase() : key
	return BOARD_MOVES.find((move) => move.keys.some((each) => each === named))?.direction
}

/** A board's column, as far as moving over it goes. */
export interface BoardLane {
	readonly value: string
	readonly cards: ReadonlyArray<{ readonly id: string }>
}

/** Where a card is: its column and its row there. */
const placeOf = (columns: ReadonlyArray<BoardLane>, id: string | null) => {
	for (const [column, lane] of columns.entries()) {
		const row = lane.cards.findIndex((card) => card.id === id)
		if (row >= 0) {
			return { column, row }
		}
	}
	return undefined
}

/**
 * The card a move lands on, from the card `from`: the one below or above in its column, or the
 * card on the nearest row of the next column that has cards, a column with none being stepped
 * over. At an edge it is `from` again. With no card to move from (none focused yet, or the focused
 * one is no longer on the board) every move lands on the board's first card; null when the board
 * has none.
 */
export const boardStep = (
	columns: ReadonlyArray<BoardLane>,
	from: string | null,
	direction: BoardDirection,
): string | null => {
	const at = placeOf(columns, from)
	if (at === undefined) {
		return columns.find((lane) => lane.cards.length > 0)?.cards[0]?.id ?? null
	}
	const cards = columns[at.column]?.cards ?? []
	if (direction === "Down" || direction === "Up") {
		const row = at.row + (direction === "Down" ? 1 : -1)
		return cards[Math.max(0, Math.min(cards.length - 1, row))]?.id ?? from
	}
	const by = direction === "Right" ? 1 : -1
	for (let column = at.column + by; column >= 0 && column < columns.length; column += by) {
		const beside = columns[column]?.cards ?? []
		if (beside.length > 0) {
			return beside[Math.min(beside.length - 1, at.row)]?.id ?? from
		}
	}
	return from
}

/**
 * The card that takes the focus when the focused one leaves the board: the one below it, or the
 * one above when it was its column's last. Null when it was alone in its column.
 */
export const boardBeside = (columns: ReadonlyArray<BoardLane>, id: string): string | null => {
	const below = boardStep(columns, id, "Down")
	const beside = below === id ? boardStep(columns, id, "Up") : below
	return beside === id ? null : beside
}

/** The shortcuts a board answers: a single key that is not a move's, which a move would shadow. */
export const boardShortcuts = <Shortcut extends FieldShortcut>(
	shortcuts: ReadonlyArray<Shortcut>,
): ReadonlyArray<Shortcut> =>
	shortcuts.filter((each) => each.key.length === 1 && boardMoveOf(each.key) === undefined)

/** A board's keymap, for a help panel. */
export const boardKeymap = (
	shortcuts: ReadonlyArray<FieldShortcut & { readonly label?: string }> = [],
	/** what the cards are, as the keymap names them: "issue" */
	noun = "record",
): ReadonlyArray<KeymapEntry> => {
	const words = {
		Down: `Next ${noun} in the column`,
		Up: `Previous ${noun} in the column`,
		Left: "The column to the left",
		Right: "The column to the right",
	} satisfies { readonly [D in BoardDirection]: string }
	return [
		...BOARD_MOVES.map((move) => ({
			id: move.id,
			keys: [...move.shows],
			does: words[move.direction],
		})),
		{ keys: [BOARD_OPEN_KEY.toLowerCase()], does: `Open the ${noun}` },
		...boardShortcuts(shortcuts).map((each) => ({
			id: each.id,
			keys: [each.key],
			does: `Change ${each.label ?? each.field} on the focused ${noun}`,
		})),
	]
}
