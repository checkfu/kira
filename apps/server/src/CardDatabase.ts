import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import type { Email } from "@kira/core/Email"
import { ISSUE_PREFIX } from "@kira/core/Workspace"
import { IssueCard } from "@kira/issues/IssueCard"
import {
	boardCursor,
	cursorOf,
	DONE,
	IssueCardStore,
	LEFT_OUT_OF_PROGRESS,
	statusRank,
	wordsOf,
} from "@kira/issues/IssueCards.projection"
import type { IssueCardFilter, Progress } from "@kira/issues/IssueCards.projection"
import { Priority, Status } from "@kira/issues/Issue.values"
import type { IssueId } from "@kira/issues/Issue.id"
import { IssueProjectCardStore, projectCursorOf } from "@kira/issues/IssueProjectCards.projection"
import type { ProjectId } from "@kira/issues/Project.id"
import { ProjectCard } from "@kira/issues/ProjectCard"
import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { TEXT_TABLE, TextDatabase } from "./TextDatabase.ts"

/**
 * The card tables the list projections write, in the text database (the
 * spec's "text and contracts" D1). Each row keeps the columns lists filter
 * and sort on, and the whole card as JSON.
 */
/** A CASE that ranks a column's values in the order a schema lists them. */
const rankOf = (column: string, values: ReadonlyArray<string>) =>
	`(CASE ${column} ${values.map((value, rank) => `WHEN '${value}' THEN ${rank}`).join(" ")} ELSE ${values.length} END)`

/** Where a row sits on the board. The index and every ORDER BY spell these the same way. */
const STATUS_RANK = rankOf("status", Status.literals)
const PRIORITY_RANK = rankOf("json_extract(card, '$.priority')", Priority.literals)

/**
 * A row's title: the text its card's title names, read from the text table
 * beside it. The table keeps a text as the vault sealed it, a JSON string.
 */
const TITLE = `(SELECT json_extract(body, '$') FROM text WHERE text.record = issue_cards.id AND 'text.' || text.digest = json_extract(issue_cards.card, '$.title.box'))`

/** What search finds an issue by: its key, then its title. */
const SEARCH_WORDS = `'${ISSUE_PREFIX}-' || number || ' ' || COALESCE(${TITLE}, '')`

/** A word of three letters or more is found through the index; a shorter one by reading. */
const INDEXED_FROM = 3

const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS issue_cards (
		id TEXT PRIMARY KEY,
		number INTEGER NOT NULL,
		status TEXT NOT NULL,
		assignee TEXT,
		project TEXT,
		archived INTEGER NOT NULL,
		seq INTEGER NOT NULL,
		version INTEGER NOT NULL,
		card TEXT NOT NULL,
		pending TEXT
	)`,
	// Every list reads a page in an index's order and counts from an index, so
	// what a read costs follows the page, not how many issues there are.
	"CREATE INDEX IF NOT EXISTS issue_cards_newest ON issue_cards (archived, number DESC)",
	`CREATE INDEX IF NOT EXISTS issue_cards_board ON issue_cards (archived, ${STATUS_RANK}, ${PRIORITY_RANK}, number DESC)`,
	"CREATE INDEX IF NOT EXISTS issue_cards_counts ON issue_cards (archived, status)",
	"CREATE INDEX IF NOT EXISTS issue_cards_project_newest ON issue_cards (project, archived, number DESC)",
	`CREATE INDEX IF NOT EXISTS issue_cards_project_board ON issue_cards (project, archived, ${STATUS_RANK}, ${PRIORITY_RANK}, number DESC)`,
	"CREATE INDEX IF NOT EXISTS issue_cards_project_counts ON issue_cards (project, archived, status)",
	"CREATE INDEX IF NOT EXISTS issue_cards_assignee_newest ON issue_cards (assignee, archived, number DESC)",
	// The two the ones above replace.
	"DROP INDEX IF EXISTS issue_cards_number",
	"DROP INDEX IF EXISTS issue_cards_project",
	// What search reads: each issue's key and title, indexed by every three letters in a row,
	// so a word is found anywhere in a title without reading every title. Its rowid is the
	// issue's number.
	"CREATE VIRTUAL TABLE IF NOT EXISTS issue_search USING fts5(words, tokenize='trigram')",
	TEXT_TABLE,
	// A record's texts erased are erased from search too.
	`CREATE TRIGGER IF NOT EXISTS issue_search_erased AFTER DELETE ON text BEGIN
		DELETE FROM issue_search WHERE rowid = (SELECT number FROM issue_cards WHERE id = old.record);
	END`,
	"CREATE TABLE IF NOT EXISTS card_marks (name TEXT PRIMARY KEY)",
	// Once: the issues filed before search had its own table.
	`INSERT INTO issue_search (rowid, words)
		SELECT number, ${SEARCH_WORDS} FROM issue_cards
		WHERE NOT EXISTS (SELECT 1 FROM card_marks WHERE name = 'issue_search')`,
	"INSERT OR IGNORE INTO card_marks (name) VALUES ('issue_search')",
	`CREATE TABLE IF NOT EXISTS project_cards (
		id TEXT PRIMARY KEY,
		cursor TEXT NOT NULL,
		archived INTEGER NOT NULL,
		seq INTEGER NOT NULL,
		version INTEGER NOT NULL,
		card TEXT NOT NULL,
		pending TEXT
	)`,
	"CREATE INDEX IF NOT EXISTS project_cards_cursor ON project_cards (cursor DESC)",
]

const IssueCardJson = Schema.fromJsonString(Schema.toCodecJson(IssueCard))
const encodeIssueCard = Schema.encodeSync(IssueCardJson)
const decodeIssueCard = Schema.decodeUnknownSync(IssueCardJson)
const ProjectCardJson = Schema.fromJsonString(Schema.toCodecJson(ProjectCard))
const encodeProjectCard = Schema.encodeSync(ProjectCardJson)
const decodeProjectCard = Schema.decodeUnknownSync(ProjectCardJson)

/** A replay's card while it catches up, as the pending column keeps it. */
const PendingIssueJson = Schema.fromJsonString(
	Schema.toCodecJson(Schema.Struct({ card: IssueCard, seq: Schema.Int })),
)
const pendingIssue = {
	encode: Schema.encodeSync(PendingIssueJson),
	decode: Schema.decodeUnknownSync(PendingIssueJson),
}
const PendingProjectJson = Schema.fromJsonString(
	Schema.toCodecJson(Schema.Struct({ card: ProjectCard, seq: Schema.Int })),
)
const pendingProject = {
	encode: Schema.encodeSync(PendingProjectJson),
	decode: Schema.decodeUnknownSync(PendingProjectJson),
}

interface StoredColumns {
	readonly seq: number
	readonly version: number
	readonly card: string
	readonly pending: string | null
}

const marks = (count: number) => Array.from({ length: count }, () => "?").join(", ")

/** One database, its tables made once per isolate, its calls run inside the model's runtime. */
const cardDatabase = Effect.gen(function* () {
	const db = yield* QueryDatabase(yield* TextDatabase)
	let created = false
	const ready = Effect.suspend(() =>
		created
			? Effect.void
			: db.batch(SCHEMA.map((statement) => db.prepare(statement))).pipe(
					Effect.andThen(
						Effect.sync(() => {
							created = true
						}),
					),
				),
	)
	const run = <A>(effect: Effect.Effect<A, never, RuntimeContext>) =>
		Effect.serviceOption(RuntimeContext).pipe(
			Effect.flatMap(
				Option.match({
					onNone: () =>
						Effect.die(new Error("The card store runs only inside the model's runtime")),
					onSome: (runtime) =>
						ready.pipe(Effect.andThen(effect), Effect.provideService(RuntimeContext, runtime)),
				}),
			),
		)
	return { db, run }
})

/** A LIKE pattern that finds a word anywhere, with LIKE's own wildcards escaped. */
const containing = (word: string) => `%${word.replaceAll(/[\\%_]/gu, (mark) => `\\${mark}`)}%`

/** A word as the search index matches it: these letters in a row, whatever marks they hold. */
const phrase = (word: string) => `"${word.replaceAll('"', '""')}"`

/** The conditions a filter asks for, and the values they bind. */
const whereOf = (filter: IssueCardFilter) => {
	const where: Array<string> = []
	const binds: Array<unknown> = []
	const equalsOrNull = (column: string, value: Email | ProjectId | null | undefined) => {
		if (value === undefined) {
			return
		}
		if (value === null) {
			where.push(`${column} IS NULL`)
		} else {
			where.push(`${column} = ?`)
			binds.push(value)
		}
	}
	where.push(filter.archived === true ? "archived IN (0, 1)" : "archived = 0")
	if (filter.statuses !== undefined) {
		// By rank, as the board's index spells a status.
		where.push(`${STATUS_RANK} IN (${marks(filter.statuses.length)})`)
		binds.push(...filter.statuses.map(statusRank))
	}
	equalsOrNull("project", filter.project)
	equalsOrNull("assignee", filter.assignee)
	if (filter.number !== undefined) {
		where.push("number = ?")
		binds.push(filter.number)
	}
	const words = filter.text === undefined ? [] : wordsOf(filter.text)
	if (words.length > 0) {
		const long = words.filter((word) => word.length >= INDEXED_FROM)
		const short = words.filter((word) => word.length < INDEXED_FROM)
		const found = [
			...(long.length === 0 ? [] : ["issue_search MATCH ?"]),
			...short.map(() => String.raw`words LIKE ? ESCAPE '\'`),
		]
		where.push(`number IN (SELECT rowid FROM issue_search WHERE ${found.join(" AND ")})`)
		binds.push(...(long.length === 0 ? [] : [long.map(phrase).join(" ")]), ...short.map(containing))
	}
	return { where, binds }
}

export const IssueCardStoreD1 = Layer.effect(
	IssueCardStore,
	Effect.gen(function* () {
		const { db, run } = yield* cardDatabase
		return {
			read: (id: IssueId) =>
				run(
					db
						.prepare("SELECT seq, version, card, pending FROM issue_cards WHERE id = ?")
						.bind(id)
						.first<StoredColumns>(),
				).pipe(
					Effect.map((row) =>
						row === null
							? Option.none()
							: Option.some({
									seq: row.seq,
									version: row.version,
									card: decodeIssueCard(row.card),
									pending: row.pending === null ? undefined : pendingIssue.decode(row.pending),
								}),
					),
				),
			write: ({ card, seq, version, pending }) =>
				run(
					// The card, then what search finds it by, together.
					db.batch([
						db
							.prepare(
								`INSERT INTO issue_cards (id, number, status, assignee, project, archived, seq, version, card, pending)
							VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
							ON CONFLICT (id) DO UPDATE SET number = excluded.number, status = excluded.status,
								assignee = excluded.assignee, project = excluded.project, archived = excluded.archived,
								seq = excluded.seq, version = excluded.version, card = excluded.card,
								pending = excluded.pending`,
							)
							.bind(
								card.id,
								card.number,
								card.status,
								card.assignee,
								card.project,
								card.archived ? 1 : 0,
								seq,
								version,
								encodeIssueCard(card),
								pending === undefined ? null : pendingIssue.encode(pending),
							),
						db
							.prepare(
								`INSERT OR REPLACE INTO issue_search (rowid, words)
							SELECT number, ${SEARCH_WORDS} FROM issue_cards WHERE id = ?`,
							)
							.bind(card.id),
					]),
				).pipe(Effect.asVoid),
			find: (filter, page) => {
				const { where, binds } = whereOf(filter)
				const order = filter.order ?? "newest"
				if (page.after !== undefined) {
					const cursor = order === "board" ? boardCursor(page.after) : undefined
					if (cursor === undefined) {
						where.push("number < ?")
						binds.push(Number(page.after))
					} else {
						// The first condition lets the index start at the cursor's status, not the top.
						where.push(
							`${STATUS_RANK} >= ? AND (${STATUS_RANK} > ? OR ${PRIORITY_RANK} > ? OR (${PRIORITY_RANK} = ? AND number < ?))`,
						)
						binds.push(
							cursor.status,
							cursor.status,
							cursor.priority,
							cursor.priority,
							cursor.number,
						)
					}
				}
				const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`
				const by =
					order === "board" ? `${STATUS_RANK}, ${PRIORITY_RANK}, number DESC` : "number DESC"
				return run(
					db
						.prepare(
							`SELECT card, ${TITLE} AS title FROM issue_cards ${clause} ORDER BY ${by} LIMIT ?`,
						)
						.bind(...binds, page.take + 1)
						.all<{ readonly card: string; readonly title: string | null }>(),
				).pipe(
					Effect.map(({ results }) => {
						const cards = results.map((row) => ({
							...decodeIssueCard(row.card),
							titleText: row.title ?? "",
						}))
						const entries = cards.slice(0, page.take)
						const last = entries.at(-1)
						return {
							entries,
							cursor: cards.length > page.take && last !== undefined ? cursorOf(last, order) : null,
						}
					}),
				)
			},
			counts: (filter) => {
				const { where, binds } = whereOf(filter)
				const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`
				return run(
					db
						.prepare(`SELECT status, COUNT(*) AS total FROM issue_cards ${clause} GROUP BY status`)
						.bind(...binds)
						.all<{ readonly status: Status; readonly total: number }>(),
				).pipe(
					Effect.map(({ results }) =>
						Object.fromEntries(results.map((row) => [row.status, row.total] as const)),
					),
				)
			},
			progress: (projects) =>
				projects.length === 0
					? Effect.succeed(new Map<ProjectId, Progress>())
					: run(
							db
								.prepare(
									`SELECT project, SUM(CASE WHEN status IN (${marks(DONE.length)}) THEN 1 ELSE 0 END) AS done, COUNT(*) AS total
									FROM issue_cards
									WHERE archived = 0 AND status NOT IN (${marks(LEFT_OUT_OF_PROGRESS.length)}) AND project IN (${marks(projects.length)})
									GROUP BY project`,
								)
								.bind(...DONE, ...LEFT_OUT_OF_PROGRESS, ...projects)
								.all<{
									readonly project: ProjectId
									readonly done: number
									readonly total: number
								}>(),
						).pipe(
							Effect.map(({ results }) => {
								const counts = new Map<ProjectId, Progress>(
									projects.map((project) => [project, { done: 0, total: 0 }]),
								)
								for (const row of results) {
									counts.set(row.project, { done: row.done, total: row.total })
								}
								return counts
							}),
						),
		}
	}),
)

export const IssueProjectCardStoreD1 = Layer.effect(
	IssueProjectCardStore,
	Effect.gen(function* () {
		const { db, run } = yield* cardDatabase
		return {
			read: (id: ProjectId) =>
				run(
					db
						.prepare("SELECT seq, version, card, pending FROM project_cards WHERE id = ?")
						.bind(id)
						.first<StoredColumns>(),
				).pipe(
					Effect.map((row) =>
						row === null
							? Option.none()
							: Option.some({
									seq: row.seq,
									version: row.version,
									card: decodeProjectCard(row.card),
									pending: row.pending === null ? undefined : pendingProject.decode(row.pending),
								}),
					),
				),
			write: ({ card, seq, version, pending }) =>
				run(
					db
						.prepare(
							`INSERT INTO project_cards (id, cursor, archived, seq, version, card, pending)
							VALUES (?, ?, ?, ?, ?, ?, ?)
							ON CONFLICT (id) DO UPDATE SET cursor = excluded.cursor, archived = excluded.archived,
								seq = excluded.seq, version = excluded.version, card = excluded.card,
								pending = excluded.pending`,
						)
						.bind(
							card.id,
							projectCursorOf(card),
							card.archived ? 1 : 0,
							seq,
							version,
							encodeProjectCard(card),
							pending === undefined ? null : pendingProject.encode(pending),
						)
						.run(),
				).pipe(Effect.asVoid),
			find: (filter, page) => {
				const where: Array<string> = []
				const binds: Array<unknown> = []
				if (filter.archived !== true) {
					where.push("archived = 0")
				}
				if (page.after !== undefined) {
					where.push("cursor < ?")
					binds.push(page.after)
				}
				const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`
				return run(
					db
						.prepare(`SELECT card FROM project_cards ${clause} ORDER BY cursor DESC LIMIT ?`)
						.bind(...binds, page.take + 1)
						.all<{ readonly card: string }>(),
				).pipe(
					Effect.map(({ results }) => {
						const cards = results.map((row) => decodeProjectCard(row.card))
						const entries = cards.slice(0, page.take)
						const last = entries.at(-1)
						return {
							entries,
							cursor: cards.length > page.take && last !== undefined ? projectCursorOf(last) : null,
						}
					}),
				)
			},
		}
	}),
)

/** Both card stores on D1. */
export const CardStoresD1 = Layer.mergeAll(IssueCardStoreD1, IssueProjectCardStoreD1)
