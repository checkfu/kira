/** The longest a try that keeps failing waits to be made again. */
export const LONGEST_WAIT = 3_600_000

/** The failure after which a person is told, in words, that it keeps failing. */
export const TOLD_AFTER = 5

/**
 * How long after its `failures`th failure a try is made again: `base` after the first, twice that after
 * the second, and so on, never more than an hour. A host that keeps saying no is asked less and less, not
 * every minute for ever.
 */
export const againAfter = (base: number, failures: number): number =>
	Math.min(base * 2 ** Math.max(0, failures - 1), LONGEST_WAIT)
