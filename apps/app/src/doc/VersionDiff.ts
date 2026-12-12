import { blocksOf } from "@kira/board/Body"

// What an earlier version of a doc's text has that the text now does not, and the other way
// round, block by block. A block is the same when its words are the same; the blank lines
// between blocks say nothing.

/** A run of blocks in the comparison: in both texts, only in the version, or only in the text now. */
export interface Compared {
	readonly kind: "same" | "then" | "now"
	readonly blocks: ReadonlyArray<string>
}

/** Past this many pairs of blocks the middle is not lined up: all of it is shown as changed. */
const PAIRS_LIMIT = 1_000_000

/** The longest run of blocks both lists hold in order, as pairs of positions. */
const common = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) => {
	if (a.length * b.length > PAIRS_LIMIT) {
		return []
	}
	const width = b.length + 1
	const lengths = new Uint32Array((a.length + 1) * width)
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lengths[i * width + j] =
				a[i] === b[j]
					? (lengths[(i + 1) * width + j + 1] ?? 0) + 1
					: Math.max(lengths[(i + 1) * width + j] ?? 0, lengths[i * width + j + 1] ?? 0)
		}
	}
	const pairs: Array<readonly [number, number]> = []
	let i = 0
	let j = 0
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			pairs.push([i, j])
			i += 1
			j += 1
		} else if ((lengths[(i + 1) * width + j] ?? 0) >= (lengths[i * width + j + 1] ?? 0)) {
			i += 1
		} else {
			j += 1
		}
	}
	return pairs
}

/**
 * An earlier version's text against the text now, as runs in reading order: what both have,
 * what only the version has (bringing it back puts these in), and what only the text now has
 * (bringing it back takes these out).
 */
export const compared = (then: string, now: string): ReadonlyArray<Compared> => {
	const a = blocksOf(then).map((block) => block.content)
	const b = blocksOf(now).map((block) => block.content)
	// what both begin and end with is the same without lining anything up
	let head = 0
	while (head < a.length && head < b.length && a[head] === b[head]) {
		head += 1
	}
	let tail = 0
	while (
		tail < a.length - head &&
		tail < b.length - head &&
		a[a.length - 1 - tail] === b[b.length - 1 - tail]
	) {
		tail += 1
	}
	const midA = a.slice(head, a.length - tail)
	const midB = b.slice(head, b.length - tail)
	const runs: Array<{ kind: Compared["kind"]; blocks: Array<string> }> = []
	const put = (kind: Compared["kind"], blocks: ReadonlyArray<string>) => {
		if (blocks.length === 0) {
			return
		}
		const last = runs.at(-1)
		if (last?.kind === kind) {
			last.blocks.push(...blocks)
		} else {
			runs.push({ kind, blocks: [...blocks] })
		}
	}
	put("same", a.slice(0, head))
	let i = 0
	let j = 0
	for (const [x, y] of [...common(midA, midB), [midA.length, midB.length] as const]) {
		put("then", midA.slice(i, x))
		put("now", midB.slice(j, y))
		put("same", midA.slice(x, x + 1))
		i = x + 1
		j = y + 1
	}
	put("same", a.slice(a.length - tail))
	return runs
}

/** How many blocks only the version has, and how many only the text now has. */
export const countsOf = (runs: ReadonlyArray<Compared>) => ({
	then: runs.reduce((sum, run) => sum + (run.kind === "then" ? run.blocks.length : 0), 0),
	now: runs.reduce((sum, run) => sum + (run.kind === "now" ? run.blocks.length : 0), 0),
})
