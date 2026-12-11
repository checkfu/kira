import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/**
 * A page from the rows a statement read. The statement asks for one row more
 * than the page holds, which is how the page knows whether more follow.
 *
 * A row that cannot be read is left out and logged, not thrown: while a
 * projection replays into a new shape its table holds rows in the old one,
 * and one of them must not take the whole list down. The cursor comes from
 * the last row that was read, so the next page starts after it.
 */
export const pageOfRows = <Row, Card>(
	table: string,
	rows: ReadonlyArray<Row>,
	take: number,
	read: (row: Row) => Option.Option<Card>,
	cursorOf: (card: Card) => string,
): Effect.Effect<{ readonly entries: ReadonlyArray<Card>; readonly cursor: string | null }> => {
	const held = rows.slice(0, take)
	const entries = held.flatMap((row) =>
		Option.match(read(row), { onNone: () => [], onSome: (card) => [card] }),
	)
	const last = entries.at(-1)
	const page = {
		entries,
		cursor: rows.length > take && last !== undefined ? cursorOf(last) : null,
	}
	const unread = held.length - entries.length
	return unread === 0
		? Effect.succeed(page)
		: Effect.as(
				Effect.logError(
					`${unread} of ${held.length} rows of ${table} could not be read and were left out`,
				),
				page,
			)
}
