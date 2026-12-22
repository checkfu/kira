import type { RowPage } from "@kira/board/Api"
import type { RowsMoved } from "@kira/board/DataTables"
import { Effect, Option, Ref } from "effect"

// The pages of a table's rows as this page last read them. A list read again loads every page it
// holds, one after the other: 25 reads for 5,000 rows, at each person's every edit. So the pages
// are kept here with their place in history, and reading again asks once what moved since.

type Page = typeof RowPage.Type

/** A page, with what was asked for it: the place its rows come after, null for the first. */
interface Kept {
	readonly after: string | null
	readonly page: Page
}

/** A table's pages, none missing between, and the place in history all of them stand at or past. */
export interface Held {
	readonly mark: number
	readonly pages: ReadonlyArray<Kept>
}

/** How many tables' rows are kept: the one shown, and the few a person goes back and forth between. */
const TABLES_KEPT = 4

/** Only rows already located in a held page can be patched. The board breaks timestamp ties by insertion order. */
export const mended = (
	held: Held,
	moved: Extract<RowsMoved, { readonly _tag: "Moved" }>,
): Held | undefined => {
	const gone = new Set(moved.gone)
	const changed = new Map(moved.rows.map((row) => [row.id, row]))
	const known = new Set(held.pages.flatMap((kept) => kept.page.rows.map((row) => row.id)))
	if (moved.rows.some((row) => !known.has(row.id))) {
		return undefined
	}
	return {
		mark: moved.mark,
		pages: held.pages.map((kept, at) => {
			const total = at === 0 && moved.total !== null ? moved.total : kept.page.total
			const touched = kept.page.rows.some((row) => changed.has(row.id) || gone.has(row.id))
			if (!touched && total === kept.page.total) {
				return kept
			}
			const rows = kept.page.rows
				.filter((row) => !gone.has(row.id))
				.map((row) => changed.get(row.id) ?? row)
			return { after: kept.after, page: { ...kept.page, rows, total } }
		}),
	}
}

/** The pages with one more at their end, where it follows the last. */
const followed = (held: Held, after: string, page: Page): Held =>
	held.pages.at(-1)?.page.next === after
		? { mark: held.mark, pages: [...held.pages, { after, page }] }
		: held

/**
 * Reads a table's rows a page at a time over the pages it keeps. The first page is where a reading
 * starts: it asks what moved since the last one. Where the board can't say (too much moved, or it
 * doesn't know the question yet), the table is read whole, as it was the first time.
 */
export const heldRows = <E>(read: {
	readonly page: (table: string, after: string | null) => Effect.Effect<Page, E>
	readonly moved: (table: string, since: number) => Effect.Effect<RowsMoved, E>
}) => {
	const all = Ref.makeUnsafe<ReadonlyMap<string, Held>>(new Map())
	const keep = (table: string, held: Held) =>
		Ref.update(all, (kept) => {
			const others = [...kept].filter(([id]) => id !== table)
			return new Map([...others.slice(1 - TABLES_KEPT), [table, held] as const])
		})
	const drop = (table: string) =>
		Ref.update(all, (kept) => new Map([...kept].filter(([id]) => id !== table)))
	const heldOf = (table: string) => Effect.map(Ref.get(all), (kept) => kept.get(table))

	const first = Effect.fnUntraced(function* (table: string) {
		const held = yield* heldOf(table)
		if (held !== undefined) {
			const moved = yield* read
				.moved(table, held.mark)
				.pipe(Effect.orElseSucceed((): RowsMoved => ({ _tag: "Whole" })))
			const mend = moved._tag === "Moved" ? mended(held, moved) : undefined
			const top = mend?.pages[0]
			if (mend !== undefined && top !== undefined) {
				yield* keep(table, mend)
				return top.page
			}
		}
		const page = yield* read.page(table, null)
		yield* page.mark === null
			? drop(table)
			: keep(table, { mark: page.mark, pages: [{ after: null, page }] })
		return page
	})

	const next = Effect.fnUntraced(function* (table: string, after: string) {
		const kept = (yield* heldOf(table))?.pages.find((each) => each.after === after)
		if (kept !== undefined) {
			return kept.page
		}
		const page = yield* read.page(table, after)
		const held = yield* heldOf(table)
		if (held !== undefined) {
			yield* keep(table, followed(held, after, page))
		}
		return page
	})

	return ({ table }: { readonly table: string }, cursor: Option.Option<string>) =>
		Option.match(cursor, {
			onNone: () => first(table),
			onSome: (after) => next(table, after),
		})
}
