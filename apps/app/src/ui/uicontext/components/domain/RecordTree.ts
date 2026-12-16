import type { Item, Value } from "./Record.ts"
import { isList } from "./RecordQuery.ts"

// Sub-items: a record under another record, as a task's steps sit under the task. A relation field
// names each record's parent (the view's `subItems`); a record with none is at the top. Record views
// nest the rows they show under their parents, and a parent folds its rows away. Pure, so every host
// and the app's own writes share it.

/** How many levels a record can sit under the top one. */
export const MAX_DEPTH = 5

/** The record `item` sits under, from its parent field: a relation's first id, or a plain id. */
export const parentOf = (
	item: { readonly values: Readonly<Record<string, Value>> },
	key: string,
): string | null => {
	const value = item.values[key]
	const id = isList(value) ? value[0] : value
	return typeof id === "string" && id !== "" ? id : null
}

/** A row as a nested view draws it: how deep it sits, how many rows sit right under it, and whether they're folded. */
export interface NestedRow<I> {
	readonly item: I
	readonly depth: number
	readonly children: number
	readonly folded: boolean
}

/**
 * The rows `items` shows nested under their parents, in order: each parent, then its rows (in the
 * order `items` has them), then the next. A record whose parent isn't among `items` (filtered out,
 * or in another group) stays at the top. Rows under a `folded` parent are left out. A parent chain
 * that loops back puts the loop at the top once; deeper than `MAX_DEPTH` stays at `MAX_DEPTH`.
 */
export const nestRecords = <I extends Pick<Item, "id" | "values">>(
	items: ReadonlyArray<I>,
	key: string,
	folded: ReadonlyArray<string> = [],
): ReadonlyArray<NestedRow<I>> => {
	const ids = new Set(items.map((i) => i.id))
	const under = new Map<string, Array<I>>()
	const top: Array<I> = []
	for (const item of items) {
		const parent = parentOf(item, key)
		if (parent === null || parent === item.id || !ids.has(parent)) {
			top.push(item)
		} else {
			under.set(parent, [...(under.get(parent) ?? []), item])
		}
	}
	const out: Array<NestedRow<I>> = []
	const placed = new Set<string>()
	const place = (item: I, depth: number, shown: boolean) => {
		if (placed.has(item.id)) {
			return
		}
		placed.add(item.id)
		const children = (under.get(item.id) ?? []).filter((c) => !placed.has(c.id))
		const closed = folded.includes(item.id)
		if (shown) {
			out.push({
				item,
				depth: Math.min(depth, MAX_DEPTH),
				children: children.length,
				folded: closed,
			})
		}
		for (const child of children) {
			place(child, depth + 1, shown && !closed)
		}
	}
	for (const item of top) {
		place(item, 0, true)
	}
	// rows in a loop of parents have no way down from the top: they start one
	for (const item of items) {
		if (!placed.has(item.id)) {
			place(item, 0, true)
		}
	}
	return out
}

/** The records right under `id`. */
export const childrenOf = <I extends Pick<Item, "id" | "values">>(
	items: ReadonlyArray<I>,
	key: string,
	id: string,
): ReadonlyArray<I> => items.filter((i) => i.id !== id && parentOf(i, key) === id)

/** Every record under `id`, at any depth, each once. */
export const descendantsOf = (
	items: ReadonlyArray<Pick<Item, "id" | "values">>,
	key: string,
	id: string,
): ReadonlyArray<string> => {
	const seen = new Set([id])
	const out: Array<string> = []
	for (let at = 0, queue = [id]; at < queue.length; at++) {
		for (const child of childrenOf(items, key, queue[at]!)) {
			if (seen.has(child.id)) {
				continue
			}
			seen.add(child.id)
			out.push(child.id)
			queue.push(child.id)
		}
	}
	return out
}

/** The records above `id`, nearest first: its parent, its parent's parent. */
export const ancestorsOf = (
	items: ReadonlyArray<Pick<Item, "id" | "values">>,
	key: string,
	id: string,
): ReadonlyArray<string> => {
	const byId = new Map(items.map((i) => [i.id, i]))
	const out: Array<string> = []
	for (let at = byId.get(id); at !== undefined;) {
		const parent = parentOf(at, key)
		if (parent === null || parent === id || out.includes(parent) || !byId.has(parent)) {
			break
		}
		out.push(parent)
		at = byId.get(parent)
	}
	return out
}

/**
 * Why `child` can't go under `parent`, or null when it can: not under itself or a record under it,
 * and not so deep that it or its rows pass `MAX_DEPTH`. A null parent (back to the top) always can.
 */
export const nestRefusal = (
	items: ReadonlyArray<Pick<Item, "id" | "values">>,
	key: string,
	child: string,
	parent: string | null,
): string | null => {
	if (parent === null) {
		return null
	}
	if (parent === child) {
		return "A record can’t sit under itself."
	}
	const below = descendantsOf(items, key, child)
	if (below.includes(parent)) {
		return "That record already sits under this one."
	}
	const height = (id: string): number =>
		Math.max(
			0,
			...childrenOf(items, key, id)
				.filter((c) => below.includes(c.id))
				.map((c) => 1 + height(c.id)),
		)
	return ancestorsOf(items, key, parent).length + 1 + height(child) > MAX_DEPTH
		? `Sub-items go ${MAX_DEPTH} levels deep at most.`
		: null
}
