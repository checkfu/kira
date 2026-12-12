/**
 * How long a read takes, in milliseconds: the fastest of three runs. A
 * single run measures the machine as much as the code, and fails when other
 * tests run beside it; a read that is really slow is slow three times.
 * Only for work that can run again and answer the same: a read, not a write.
 */
export const timedRead = (work: () => void): number => {
	let best = Number.POSITIVE_INFINITY
	for (let run = 0; run < 3; run++) {
		const started = performance.now()
		work()
		best = Math.min(best, performance.now() - started)
	}
	return best
}
