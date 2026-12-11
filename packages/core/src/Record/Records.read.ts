import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { HistoryReader } from "../History/HistoryReader.ts"
import type { Page, PageRequest } from "../History/HistoryReader.ts"
import {
	matchesOwn,
	RecordFilter,
	RecordRow,
	RecordSort,
	RecordSources,
	rowOfHistory,
} from "./Record.ts"
import type { RecordSource } from "./Record.ts"

/** How many of History's rows a count reads at a time, when it has to read them. */
const COUNT_PAGE = 500

/**
 * The records a filter wants, a page at a time. A type whose app answers the
 * filter and the sort reads its own table; a filter by home or outside, a sort
 * its app cannot do, or a type no app answers for, reads History's records and
 * fills each row from its app, so a page may hold fewer rows than asked.
 */
export const readRecords = Effect.gen(function* () {
	const history = yield* HistoryReader
	const sources = yield* RecordSources
	const fromHistory = (
		filter: RecordFilter,
		sort: RecordSort,
		source: RecordSource | undefined,
		page: PageRequest,
	) =>
		Effect.gen(function* () {
			const found = yield* history.records(
				{
					type: filter.type,
					home: filter.home,
					project: filter.project,
					outside: filter.outside,
					order: sort === "newest" ? "created" : "updated",
				},
				page,
			)
			const own =
				source === undefined
					? new Map<string, RecordRow>()
					: new Map(
							(yield* source.readMany(found.entries.map((record) => record.record))).map(
								(row) => [row.id, row] as const,
							),
						)
			const rows = found.entries.map(
				(record) =>
					own.get(record.record) ?? rowOfHistory(record, source === undefined ? "live" : "purged"),
			)
			return {
				entries: rows.filter((row) => matchesOwn(row, filter)),
				cursor: found.cursor,
			}
		})
	const ownSource = (filter: RecordFilter, sort: RecordSort) => {
		const source = sources.get(filter.type)
		return source !== undefined &&
			filter.home === undefined &&
			filter.outside === undefined &&
			source.sorts.includes(sort)
			? Option.some(source)
			: Option.none()
	}
	const find = (
		filter: RecordFilter,
		sort: RecordSort,
		page: PageRequest,
	): Effect.Effect<Page<RecordRow>> =>
		Option.match(ownSource(filter, sort), {
			onSome: (source) => source.find(filter, sort, page),
			onNone: () => fromHistory(filter, sort, sources.get(filter.type), page),
		})
	const count = (filter: RecordFilter): Effect.Effect<number> => {
		const source = sources.get(filter.type)
		if (Option.isSome(ownSource(filter, source?.sorts[0] ?? "newest"))) {
			return source === undefined ? Effect.succeed(0) : source.count(filter)
		}
		// Read History's rows a page at a time: only a filter by home or outside, or a type no app answers for, comes here.
		const from = (after: string | undefined, total: number): Effect.Effect<number> =>
			Effect.flatMap(fromHistory(filter, "updated", source, { after, take: COUNT_PAGE }), (page) =>
				page.cursor === null
					? Effect.succeed(total + page.entries.length)
					: from(page.cursor, total + page.entries.length),
			)
		return from(undefined, 0)
	}
	return { find, count }
})

/** What Records asks: a filter, and a sort. Its count, RecordCount, asks the filter alone. */
export const RecordsInput = {
	...RecordFilter,
	/** `newest` (the default), `updated` or `board`. */
	sort: Schema.optional(RecordSort),
}

/** What RecordCount answers. */
export const RecordCountRow = Schema.Struct({ count: Schema.Int })
