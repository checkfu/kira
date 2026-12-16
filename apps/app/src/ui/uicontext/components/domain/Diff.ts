import { Schema } from "effect"

// Changes between two texts, with no host: lines and words compared, hunks, decisions, line counts,
// and review comments on a line. Each host draws the diff its own way.

export type Op = "equal" | "insert" | "delete"
export interface Change<T> {
	readonly op: Op
	readonly value: T
}

/**
 * Myers' O(ND) diff over two token lists. The common start and end are matched first, so a small
 * edit in a long file costs only the edit; two sides with nothing in common are a replacement at
 * once. Past `limit` edits it gives up and replaces the rest whole.
 */
export const diff = <T>(
	a: ReadonlyArray<T>,
	b: ReadonlyArray<T>,
	limit = 4000,
): ReadonlyArray<Change<T>> => {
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
	const prefix = a.slice(0, head).map((value) => ({ op: "equal" as const, value }))
	const suffix = a.slice(a.length - tail).map((value) => ({ op: "equal" as const, value }))
	const middle = myers(a.slice(head, a.length - tail), b.slice(head, b.length - tail), limit)
	return prefix.length === 0 && suffix.length === 0 ? middle : [...prefix, ...middle, ...suffix]
}

const replaced = <T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>): ReadonlyArray<Change<T>> => [
	...a.map((value) => ({ op: "delete" as const, value })),
	...b.map((value) => ({ op: "insert" as const, value })),
]

const myers = <T>(
	a: ReadonlyArray<T>,
	b: ReadonlyArray<T>,
	limit: number,
): ReadonlyArray<Change<T>> => {
	const n = a.length
	const m = b.length
	if (n === 0 || m === 0) {
		return replaced(a, b)
	}
	// nothing in common: every token changed, and the search would only prove it slowly
	const seen = new Set(a)
	if (!b.some((token) => seen.has(token))) {
		return replaced(a, b)
	}
	const max = Math.min(n + m, limit)
	const offset = max + 1
	const v = new Int32Array(2 * max + 3)
	// each frontier keeps only the diagonals it can reach, -d-1 to d+1: memory grows with the edits, not the file
	const trace: Array<Int32Array> = []
	let last = -1
	for (let d = 0; d <= max && last < 0; d += 1) {
		trace.push(v.slice(offset - d - 1, offset + d + 2))
		for (let k = -d; k <= d; k += 2) {
			let x =
				k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
					? v[offset + k + 1]!
					: v[offset + k - 1]! + 1
			let y = x - k
			while (x < n && y < m && a[x] === b[y]) {
				x += 1
				y += 1
			}
			v[offset + k] = x
			if (x >= n && y >= m) {
				last = d
				break
			}
		}
	}
	if (last < 0) {
		return replaced(a, b)
	}
	// walk back through the saved frontiers
	const out: Array<Change<T>> = []
	let x = n
	let y = m
	for (let d = last; d >= 0; d -= 1) {
		const frontier = trace[d]!
		const at = (k: number) => frontier[k + d + 1]!
		const k = x - y
		const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
		const prevX = d === 0 ? 0 : at(prevK)
		const prevY = prevX - prevK
		while (x > prevX && y > prevY) {
			x -= 1
			y -= 1
			out.push({ op: "equal", value: a[x]! })
		}
		if (d === 0) {
			break
		}
		if (x === prevX) {
			y -= 1
			out.push({ op: "insert", value: b[y]! })
		} else {
			x -= 1
			out.push({ op: "delete", value: a[x]! })
		}
	}
	while (x > 0 && y > 0) {
		x -= 1
		y -= 1
		out.push({ op: "equal", value: a[x]! })
	}
	return out.reverse()
}

/** Words, the spaces between them and punctuation, as separate tokens. */
export const words = (text: string): ReadonlyArray<string> =>
	text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []

/** A word-level diff of two strings, with neighbouring changes of one kind joined. */
export const diffWords = (before: string, after: string): ReadonlyArray<Change<string>> => {
	const out: Array<Change<string>> = []
	for (const change of diff(words(before), words(after))) {
		const last = out.at(-1)
		if (last !== undefined && last.op === change.op) {
			out[out.length - 1] = { op: last.op, value: last.value + change.value }
		} else {
			out.push(change)
		}
	}
	return out
}

const splitLines = (text: string): ReadonlyArray<string> => text.match(/[^\n]*\n|[^\n]+$/gu) ?? []

export interface DiffLine {
	readonly op: Op
	readonly text: string
	readonly terminator?: "" | "\n" | "\r\n"
	/** 1-based, in the before text (absent for an added line) */
	readonly before?: number
	/** 1-based, in the after text (absent for a removed line) */
	readonly after?: number
	/** for a changed line paired with its counterpart: the words that changed */
	readonly words?: ReadonlyArray<Change<string>>
}

export interface Hunk {
	/** stable while the texts are: `${beforeStart}-${afterStart}` */
	readonly key: string
	readonly beforeStart: number
	readonly afterStart: number
	readonly lines: ReadonlyArray<DiffLine>
	readonly added: number
	readonly removed: number
}

/** Pairs the removed and added lines of one change so their words can be compared. */
const pairWords = (lines: Array<DiffLine>) => {
	let i = 0
	while (i < lines.length) {
		if (lines[i]!.op !== "delete") {
			i += 1
			continue
		}
		let d = i
		while (d < lines.length && lines[d]!.op === "delete") {
			d += 1
		}
		let e = d
		while (e < lines.length && lines[e]!.op === "insert") {
			e += 1
		}
		const removed = d - i
		const added = e - d
		for (let j = 0; j < Math.min(removed, added); j += 1) {
			const old = lines[i + j]!
			const fresh = lines[d + j]!
			const changes = diffWords(old.text, fresh.text)
			const same = changes.filter((c) => c.op === "equal").reduce((s, c) => s + c.value.length, 0)
			// only when the lines are recognisably the same line
			if (same * 2 >= Math.min(old.text.length, fresh.text.length)) {
				lines[i + j] = { ...old, words: changes.filter((c) => c.op !== "insert") }
				lines[d + j] = { ...fresh, words: changes.filter((c) => c.op !== "delete") }
			}
		}
		i = e
	}
}

/** Every line, numbered, with word changes inside changed lines. */
export const diffLines = (before: string, after: string): ReadonlyArray<DiffLine> => {
	const lines: Array<DiffLine> = []
	let b = 0
	let a = 0
	for (const change of diff(splitLines(before), splitLines(after))) {
		const terminator = change.value.endsWith("\r\n")
			? "\r\n"
			: change.value.endsWith("\n")
				? "\n"
				: ""
		const text = change.value.slice(0, change.value.length - terminator.length)
		if (change.op === "equal") {
			b += 1
			a += 1
			lines.push({ op: "equal", text, terminator, before: b, after: a })
		} else if (change.op === "delete") {
			b += 1
			lines.push({ op: "delete", text, terminator, before: b })
		} else {
			a += 1
			lines.push({ op: "insert", text, terminator, after: a })
		}
	}
	pairWords(lines)
	return lines
}

/** Changes grouped with `context` unchanged lines around each; overlapping ones merge. */
export const hunks = (lines: ReadonlyArray<DiffLine>, context = 3): ReadonlyArray<Hunk> => {
	const out: Array<Hunk> = []
	let i = 0
	while (i < lines.length) {
		if (lines[i]!.op === "equal") {
			i += 1
			continue
		}
		const start = Math.max(0, i - context)
		let end = i
		// extend while another change is within reach
		while (end < lines.length) {
			let next = end
			while (next < lines.length && lines[next]!.op !== "equal") {
				next += 1
			}
			let gap = next
			while (gap < lines.length && lines[gap]!.op === "equal") {
				gap += 1
			}
			if (gap < lines.length && gap - next <= context * 2) {
				end = gap
			} else {
				end = Math.min(lines.length, next + context)
				break
			}
		}
		const body = lines.slice(start, end)
		const first = body[0]!
		const beforeStart =
			first.before ??
			(lines.slice(0, start).findLast((l) => l.before !== undefined)?.before ?? 0) + 1
		const afterStart =
			first.after ?? (lines.slice(0, start).findLast((l) => l.after !== undefined)?.after ?? 0) + 1
		out.push({
			key: `${beforeStart}-${afterStart}`,
			beforeStart,
			afterStart,
			lines: body,
			added: body.filter((l) => l.op === "insert").length,
			removed: body.filter((l) => l.op === "delete").length,
		})
		i = end
	}
	return out
}

export const Decision = /* @__PURE__ */ Schema.Literals(["accepted", "rejected"])
export type Decision = typeof Decision.Type

/**
 * The text after the decisions: accepted hunks take the new lines, rejected ones keep the old. Hunks
 * with no decision take `undecided` (default: the new lines).
 */
export const applyDecisions = (
	before: string,
	after: string,
	decisions: Readonly<Record<string, Decision>>,
	undecided: Decision = "accepted",
	context = 3,
) => {
	const lines = diffLines(before, after)
	const owner = new Map<DiffLine, string>()
	for (const hunk of hunks(lines, context)) {
		for (const line of hunk.lines) {
			owner.set(line, hunk.key)
		}
	}
	const out: Array<string> = []
	for (const line of lines) {
		const text = line.text + (line.terminator ?? "")
		if (line.op === "equal") {
			out.push(text)
			continue
		}
		const key = owner.get(line)
		const take = (key === undefined ? undefined : decisions[key]) ?? undecided
		if ((line.op === "insert") === (take === "accepted")) {
			out.push(text)
		}
	}
	return out.join("")
}

export const DiffSide = /* @__PURE__ */ Schema.Literals(["before", "after"])
export type DiffSide = typeof DiffSide.Type

// Counts are read on every render of a list of workspaces or files, and the texts rarely change: keep
// the last thousand, keyed by the exact texts, so a list of 300 changed files isn't diffed again for
// every keystroke or streamed word.
const counted = new Map<
	string,
	Map<string, { readonly additions: number; readonly deletions: number }>
>()
let countedSize = 0

/** Lines added and removed between two texts. */
export const changeCount = (
	before: string,
	after: string,
): { readonly additions: number; readonly deletions: number } => {
	const known = counted.get(after)?.get(before)
	if (known !== undefined) {
		return known
	}
	let additions = 0
	let deletions = 0
	// lines only: the words inside a changed line don't change the count
	for (const change of diff(splitLines(before), splitLines(after))) {
		if (change.op === "insert") {
			additions++
		}
		if (change.op === "delete") {
			deletions++
		}
	}
	const result = { additions, deletions }
	if (countedSize >= 1000) {
		// a Map keeps the order texts came in: the oldest goes first
		const oldest = counted.keys().next().value
		if (oldest !== undefined) {
			countedSize -= counted.get(oldest)?.size ?? 0
			counted.delete(oldest)
		}
	}
	const byBefore =
		counted.get(after) ??
		new Map<string, { readonly additions: number; readonly deletions: number }>()
	byBefore.set(before, result)
	counted.set(after, byBefore)
	countedSize += 1
	return result
}

/** The totals of several changes. */
export const sumChanges = (
	changes: ReadonlyArray<{ readonly additions: number; readonly deletions: number }>,
) =>
	changes.reduce(
		(sum, c) => ({
			additions: sum.additions + c.additions,
			deletions: sum.deletions + c.deletions,
		}),
		{ additions: 0, deletions: 0 },
	)

export const ReviewCommentState = /* @__PURE__ */ Schema.Literals([
	"draft",
	"sent",
	"addressed",
	"resolved",
])
export type ReviewCommentState = typeof ReviewCommentState.Type

export const ReviewComment = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	path: Schema.String,
	side: DiffSide,
	line: Schema.Number,
	body: Schema.String,
	/** who wrote it, by name */
	author: Schema.String,
	state: ReviewCommentState,
	/** the agent's answer once it acted on the comment */
	reply: Schema.optional(Schema.String),
})
export type ReviewComment = typeof ReviewComment.Type

/** A file's mark in a review: seen as it reads now, or changed since it was seen. */
export const ViewedState = /* @__PURE__ */ Schema.Literals(["viewed", "changed"])
export type ViewedState = typeof ViewedState.Type

/** A short fingerprint of a file's text, so a "viewed" mark knows what was seen. */
export const textFingerprint = (text: string): string => {
	let hash = 0x81_1c_9d_c5
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i)
		hash = Math.imul(hash, 0x01_00_01_93)
	}
	return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`
}

/**
 * Each marked file's state from the reviewer's marks (path → fingerprint of what they saw): viewed while the
 * file reads the same, changed once it doesn't. Unmarked files are left out.
 */
export const viewedStates = (
	marks: Readonly<Record<string, string>>,
	files: ReadonlyArray<{ readonly path: string; readonly after: string }>,
): Record<string, ViewedState> =>
	Object.fromEntries(
		files.flatMap((f) =>
			marks[f.path] === undefined
				? []
				: [[f.path, marks[f.path] === textFingerprint(f.after) ? "viewed" : "changed"] as const],
		),
	)

/** Where a change starts in the after text, 1-based: its first added line, or the line after the first removal. 1 when nothing changed. */
export const firstChangedLine = (lines: ReadonlyArray<DiffLine>): number => {
	let last = 0
	for (const line of lines) {
		if (line.op === "insert") {
			return line.after ?? last + 1
		}
		if (line.op === "delete") {
			return last + 1
		}
		last = line.after ?? last
	}
	return 1
}
