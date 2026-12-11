/**
 * A projection's row, kept so a replay never shows an older state.
 *
 * The row answers lists. When the projection's version is bumped, its events
 * are replayed from the start; folding them straight into the row would show
 * each step of the history again (an issue done long ago would read as filed
 * for a moment). So a replay folds into `pending` instead, and the row keeps
 * answering with what the earlier version wrote until the replay reaches the
 * event that row had folded. Then the replayed card takes its place.
 */
export interface StoredRow<C> {
	readonly card: C
	/** The last event folded into `card`, by its sequence number in the record's stream. */
	readonly seq: number
	/** The projection version that folded `card`. */
	readonly version: number
	/** A replay under a newer version, until it catches up with `card`. Every store keeps it. */
	readonly pending: { readonly card: C; readonly seq: number } | undefined
}

/**
 * The row after one delivery. Deliveries come at least once, in order per
 * record, so one already folded (by its sequence number) changes nothing.
 * `fold` gives undefined for an event that makes no card (one before the
 * record's first), which changes nothing either.
 */
export const foldRow = <C>(
	row: StoredRow<C> | undefined,
	version: number,
	seq: number,
	fold: (card: C | undefined) => C | undefined,
): StoredRow<C> | undefined => {
	if (row === undefined || row.version === version) {
		if (row !== undefined && seq <= row.seq) {
			return row
		}
		const card = fold(row?.card)
		return card === undefined ? row : { card, seq, version, pending: undefined }
	}
	const pending = row.pending
	if (pending !== undefined && seq <= pending.seq) {
		return row
	}
	const card = fold(pending?.card)
	if (card === undefined) {
		return row
	}
	return seq >= row.seq
		? { card, seq, version, pending: undefined }
		: { ...row, pending: { card, seq } }
}
