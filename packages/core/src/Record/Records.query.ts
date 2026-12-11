import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { HistoryReader } from "../History/HistoryReader.ts"
import type { Page, PageRequest } from "../History/HistoryReader.ts"
import { Membership } from "../Person/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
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

/**
 * Records of one type: under a home (at any level), in a project, assigned
 * or handed to someone, in a status group or stage, touched from outside; in
 * a sort. Every record is visible to every active person today; the check
 * comes with audiences.
 */
export class Records extends Domain.Query("Records", {
	input: {
		...RecordFilter,
		/** `newest` (the default), `updated` or `board`. */
		sort: Schema.optional(RecordSort),
	},
	success: RecordRow,
	paged: true,
	middleware: [Session, Membership],
}) {}

export const RecordsLive = Records.toLayer(
	Effect.gen(function* () {
		const records = yield* readRecords
		return Effect.fn(function* ({ sort, ...filter }, page) {
			return yield* records.find(filter, sort ?? "newest", page)
		})
	}),
	{ take: { default: 50, max: 200 } },
)

/** How many records the same filter finds: Records, just counted. */
export class RecordCount extends Domain.Query("RecordCount", {
	input: RecordFilter,
	success: Schema.Struct({ count: Schema.Int }),
	middleware: [Session, Membership],
}) {}

export const RecordCountLive = RecordCount.toLayer(
	Effect.gen(function* () {
		const records = yield* readRecords
		return Effect.fn(function* (filter) {
			return { count: yield* records.count(filter) }
		})
	}),
)
