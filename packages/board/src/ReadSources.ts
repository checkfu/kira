import { Context, Effect, Fiber, Option, Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"

// Which reads a change leaves as they were. An open page reads its screens again when the workspace
// changes; what it need not read again is worked out here, and never kept by hand: each statement's
// tables are seen as it runs, on both sides. A read's name is known to depend on every table any call
// of it ever asked, and a change is known to have moved the tables it wrote. A read is left alone
// only where the two do not meet. All that is unknown counts as moved.

/** A database's own names: a table's or a view's, and what a trigger does. */
const Made = Schema.Struct({
	type: Schema.String,
	name: Schema.String,
	on: Schema.String,
	sql: Schema.NullOr(Schema.String),
})
const LearnedRow = Schema.Struct({ read: Schema.String, source: Schema.String })

/** The tables one statement asks, and those it writes: null for one that changes the schema. */
interface Touches {
	readonly asks: ReadonlyArray<string>
	readonly writes: ReadonlyArray<string>
}

/** The tables the call that a fiber answers has asked so far. */
class Asked extends Context.Service<Asked, Set<string>>()("kira/board/Asked") {}

/** Moved by every beat, and by what is learned here: neither is what a page shows. */
const NOT_SHOWN = new Set(["beats", "read_sources"])

/** How many statements' tables are kept; a statement with a list in it is new for each length. */
const STATEMENTS_KEPT = 5000

const SCHEMA = /^\s*(?:CREATE|DROP|ALTER)\b/iu
const WRITES =
	/\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|DELETE\s+FROM|UPDATE(?:\s+OR\s+\w+)?)\s+["[`]?(\w+)/giu

/** A read of the history within another, which says itself of which type of record alone it is. */
const OF_ONE_TYPE = /\bFROM changes WHERE type = '(\w+)' AND (?:(?!\bOR\b)[^()])*\)/gu

/** A line put in the history: which types of record it was of is asked of the history itself. */
const ADDS_HISTORY = /^\s*INSERT\s+INTO\s+changes\b/iu

const HISTORY = "changes"
const historyAt = (type: string) => `${HISTORY}:${type}`

const TypeRow = Schema.Struct({ type: Schema.String })
const LastRow = Schema.Struct({ last: Schema.NullOr(Schema.Int) })

const wordsOf = (statement: string) => new Set(statement.match(/\w+/gu))

/** Names, and all that each leads on to: a view to its tables, a table to what its triggers write. */
const closed = (
	names: Iterable<string>,
	next: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlyArray<string> => {
	const all = new Set(names)
	for (const name of all) {
		for (const more of next.get(name) ?? []) {
			all.add(more)
		}
	}
	return [...all]
}

const schemaOf = (sql: Sql) => {
	const made = rows(sql, Made, 'SELECT type, name, tbl_name AS "on", sql FROM sqlite_master')
	const named = new Set(
		made.flatMap(({ type, name }) => (type === "table" || type === "view" ? [name] : [])),
	)
	const within = (statement: string) =>
		new Set([...wordsOf(statement)].filter((word) => named.has(word)))
	const asks = new Map(
		made.flatMap(({ type, name, sql: body }) =>
			type === "view" ? [[name, within(body ?? "")] as const] : [],
		),
	)
	const writes = new Map<string, Set<string>>()
	const leads = (from: string, to: Iterable<string>) =>
		writes.set(from, new Set([...(writes.get(from) ?? []), ...to]))
	for (const { type, name, on, sql: body } of made) {
		if (type === "trigger") {
			leads(
				on,
				[...(body ?? "").matchAll(WRITES)].flatMap(([, table]) => table ?? []),
			)
		}
		// a row that goes, or changes, with the one it points at
		for (const [, parent] of (body ?? "").matchAll(
			/REFERENCES\s+(\w+)[^,]*?\bON\s+(?:DELETE|UPDATE)\b/giu,
		)) {
			leads(parent ?? "", [name])
		}
	}
	return { named, within, asks, writes }
}

export const makeReadSources = (given: Sql) => {
	let schema = schemaOf(given)
	const seen = new Map<string, Touches>()
	const learned = new Map<string, Set<string>>()
	for (const { read, source } of rows(given, LearnedRow, "SELECT read, source FROM read_sources")) {
		learned.set(read, (learned.get(read) ?? new Set()).add(source))
	}
	/** the tables written since `kept` was last asked */
	let moved = new Set<string>()
	/** the last line of history then: those after it were added since */
	const lastLine = () => rows(given, LastRow, "SELECT MAX(seq) AS last FROM changes")[0]?.last ?? 0
	let last = lastLine()
	/** the types of record whose history alone is being read */
	let only: ReadonlyArray<string> | undefined
	/** something moved that no table says: a beat with nothing written before it, a changed schema */
	let unsaid = false
	/** whether a table was written since the last beat */
	let wrote = false

	const touchesOf = (statement: string): Touches => {
		const known = seen.get(statement)
		if (known !== undefined) {
			return known
		}
		const writes = [...statement.matchAll(WRITES)].flatMap(([, table]) => table ?? [])
		const touches = {
			asks: [
				...closed(schema.within(statement.replace(OF_ONE_TYPE, ")")), schema.asks),
				...[...statement.matchAll(OF_ONE_TYPE)].flatMap(([, type]) =>
					type === undefined ? [] : [historyAt(type)],
				),
			],
			writes: closed(writes, schema.writes),
		}
		if (seen.size >= STATEMENTS_KEPT) {
			seen.clear()
		}
		seen.set(statement, touches)
		return touches
	}
	const note = (statement: string) => {
		if (SCHEMA.test(statement)) {
			schema = schemaOf(given)
			seen.clear()
			unsaid = true
			return
		}
		const { asks, writes } = touchesOf(statement)
		const asked = Option.fromNullishOr(Fiber.getCurrent()).pipe(
			Option.flatMap((fiber) => Context.getOption(fiber.context, Asked)),
		)
		if (Option.isSome(asked)) {
			for (const table of asks) {
				for (const source of table === HISTORY && only !== undefined
					? only.map(historyAt)
					: [table]) {
					asked.value.add(source)
				}
			}
		}
		if (writes.includes("beats")) {
			unsaid ||= !wrote
			wrote = false
		}
		for (const table of writes) {
			if (!NOT_SHOWN.has(table)) {
				wrote = true
				if (table !== HISTORY || !ADDS_HISTORY.test(statement)) {
					moved.add(table)
				}
			}
		}
	}
	const learn = (read: string, asked: ReadonlySet<string>) => {
		const known = learned.get(read) ?? new Set<string>()
		learned.set(read, known)
		for (const source of asked) {
			if (!known.has(source)) {
				known.add(source)
				given.run("INSERT OR IGNORE INTO read_sources (read, source) VALUES (?, ?)", read, source)
			}
		}
	}

	return {
		/** The database, with what each statement asks and writes seen as it runs. */
		sql: {
			...given,
			all: (query: string, ...binds: ReadonlyArray<Bind>) => {
				const found = given.all(query, ...binds)
				note(query)
				return found
			},
			run: (query: string, ...binds: ReadonlyArray<Bind>) => {
				given.run(query, ...binds)
				note(query)
			},
			historyOf: <A>(types: ReadonlyArray<string>, work: () => A): A => {
				const before = only
				only = types
				try {
					return work()
				} finally {
					only = before
				}
			},
		} satisfies Sql,

		/** Answers a read, learning the tables it asked before its answer goes. */
		reading:
			(read: string) =>
			<A, E, R>(answer: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Asked>> =>
				Effect.suspend(() => {
					const asked = new Set<string>()
					return answer.pipe(
						Effect.provideService(Asked, asked),
						Effect.ensuring(Effect.sync(() => learn(read, asked))),
					)
				}),

		/**
		 * The reads that what was written since this was last asked leaves as they were; none where
		 * that is not known. A read that asks no table answers from something else, and is never here.
		 */
		kept: (): ReadonlyArray<string> => {
			const types = rows(given, TypeRow, "SELECT DISTINCT type FROM changes WHERE seq > ?", last)
			last = lastLine()
			const unknown = unsaid || (moved.size === 0 && types.length === 0)
			// a line rewritten or taken away may be of any type; one added, of its own alone
			const whole = moved.has(HISTORY)
			const hit = new Set([
				...moved,
				...(types.length === 0 ? [] : [HISTORY, ...types.map(({ type }) => historyAt(type))]),
			])
			const stands = (source: string) =>
				!hit.has(source) && !(whole && source.startsWith(historyAt("")))
			moved = new Set()
			unsaid = false
			wrote = false
			return unknown
				? []
				: [...learned].flatMap(([read, sources]) =>
						sources.size > 0 && [...sources].every(stands) ? [read] : [],
					)
		},
	}
}
export type ReadSources = ReturnType<typeof makeReadSources>
