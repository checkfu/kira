import { Effect } from "effect"

/**
 * What is owed after something was written, and nothing after a read. The board's database counts
 * each statement that wrote a row, so no call has to be named a read or a write, and one that is
 * added later cannot be misfiled.
 */
export const makeWrites = () => {
	let count = 0
	return {
		/** A statement wrote a row. */
		wrote: (): void => {
			count += 1
		},
		/**
		 * `work`, run only when something was written since it last began: by this call or by any
		 * other, so what a call left undone is done after the next one. The first time it always runs,
		 * as what was written before this object woke is not known here.
		 */
		after: <R>(work: Effect.Effect<unknown, never, R>): Effect.Effect<void, never, R> => {
			let seen = -1
			return Effect.suspend(() => {
				if (seen === count) {
					return Effect.void
				}
				seen = count
				return Effect.asVoid(work)
			})
		},
	}
}
