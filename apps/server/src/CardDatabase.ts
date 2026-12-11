import type { Email } from "@kira/core/Email"
import { TaskCard } from "@kira/tasks/TaskCard"
import {
	boardCursor,
	cursorOf,
	DONE,
	TaskCardStore,
	LEFT_OUT_OF_PROGRESS,
	statusRank,
	searchWordsOf,
	wordsOf,
} from "@kira/tasks/TaskCards.projection"
import type { TaskCardFilter, Progress } from "@kira/tasks/TaskCards.projection"
import { Priority, Status } from "@kira/tasks/Task.values"
import type { TaskId } from "@kira/tasks/Task.id"
import { ProjectCardStore, projectCursorOf } from "@kira/core/Project/ProjectCards.projection"
import type { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectCard, sameName } from "@kira/core/Project/ProjectCard"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { pageOfRows } from "./Rows.ts"
import { openText, openTexts, textKey, TextStore } from "@kira/kit/Text"
import type { TextRef } from "@kira/kit/Text"
import { database } from "./TextDatabase.ts"

/**
 * The card tables the list projections write, in the text database (the
 * spec's "text and contracts" D1). Each row keeps the columns lists filter
 * and sort on, and the whole card as JSON.
 */
/** A CASE that ranks a column's values in the order a schema lists them. */
const rankOf = (column: string, values: ReadonlyArray<string>) =>
	`(CASE ${column} ${values.map((value, rank) => `WHEN '${value}' THEN ${rank}`).join(" ")} ELSE ${values.length} END)`

/**
 * Where a row sits on the board. Every ORDER BY spells these as the indexes in
 * migrations/0002_cards.sql do: an index on an expression serves only that
 * very expression.
 */
export const STATUS_RANK = rankOf("status", Status.literals)
export const PRIORITY_RANK = rankOf("json_extract(card, '$.priority')", Priority.literals)

/**
 * Titles and names are text, kept by reference: a card holds its title's
 * record and digest, and these stores open it through the kit, never by
 * reading the text table. Search keeps its own words, written with the card
 * from the text the kit opened, and erased with the record's text (see
 * migrations/0004 and 0005).
 */
const textsOf = (store: TextStore["Service"]) => (texts: ReadonlyArray<TextRef>) =>
	Effect.provideService(openTexts(texts), TextStore, store)

/** A word of three letters or more is found through the index; a shorter one by reading. */
const INDEXED_FROM = 3

const TaskCardJson = Schema.fromJsonString(Schema.toCodecJson(TaskCard))
const encodeTaskCard = Schema.encodeSync(TaskCardJson)
const decodeTaskCard = Schema.decodeUnknownSync(TaskCardJson)
const readTaskCard = Schema.decodeUnknownOption(TaskCardJson)
const ProjectCardJson = Schema.fromJsonString(Schema.toCodecJson(ProjectCard))
const encodeProjectCard = Schema.encodeSync(ProjectCardJson)
const decodeProjectCard = Schema.decodeUnknownSync(ProjectCardJson)
const readProjectCard = Schema.decodeUnknownOption(ProjectCardJson)

/** A replay's card while it catches up, as the pending column keeps it. */
const PendingTaskJson = Schema.fromJsonString(
	Schema.toCodecJson(Schema.Struct({ card: TaskCard, seq: Schema.Int })),
)
const pendingTask = {
	encode: Schema.encodeSync(PendingTaskJson),
	decode: Schema.decodeUnknownSync(PendingTaskJson),
}
const PendingProjectJson = Schema.fromJsonString(
	Schema.toCodecJson(Schema.Struct({ card: ProjectCard, seq: Schema.Int })),
)
const pendingProject = {
	encode: Schema.encodeSync(PendingProjectJson),
	decode: Schema.decodeUnknownSync(PendingProjectJson),
}

/** A page of cards with each title opened through the kit, all in one read. */
const withTitles = <Card extends { readonly title: TextRef }>(
	texts: (texts: ReadonlyArray<TextRef>) => Effect.Effect<ReadonlyMap<string, string>>,
	page: { readonly entries: ReadonlyArray<Card>; readonly cursor: string | null },
) =>
	Effect.map(texts(page.entries.map((card) => card.title)), (opened) => ({
		entries: page.entries.map((card) => ({
			...card,
			titleText: opened.get(textKey(card.title)) ?? "",
		})),
		cursor: page.cursor,
	}))

interface StoredColumns {
	readonly seq: number
	readonly version: number
	readonly card: string
	readonly pending: string | null
}

const marks = (count: number) => Array.from({ length: count }, () => "?").join(", ")

/** A LIKE pattern that finds a word anywhere, with LIKE's own wildcards escaped. */
const containing = (word: string) => `%${word.replaceAll(/[\\%_]/gu, (mark) => `\\${mark}`)}%`

/** A word as the search index matches it: these letters in a row, whatever marks they hold. */
const phrase = (word: string) => `"${word.replaceAll('"', '""')}"`

/** The conditions a filter asks for, and the values they bind. */
const whereOf = (filter: TaskCardFilter) => {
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
			...(long.length === 0 ? [] : ["task_search MATCH ?"]),
			...short.map(() => String.raw`words LIKE ? ESCAPE '\'`),
		]
		where.push(`number IN (SELECT rowid FROM task_search WHERE ${found.join(" AND ")})`)
		binds.push(...(long.length === 0 ? [] : [long.map(phrase).join(" ")]), ...short.map(containing))
	}
	return { where, binds }
}

export const TaskCardStoreD1 = Layer.effect(
	TaskCardStore,
	Effect.gen(function* () {
		const { db, run } = yield* database
		const store = yield* TextStore
		const texts = textsOf(store)
		return {
			read: (id: TaskId) =>
				run(
					db
						.prepare("SELECT seq, version, card, pending FROM task_cards WHERE id = ?")
						.bind(id)
						.first<StoredColumns>(),
				).pipe(
					Effect.map((row) =>
						row === null
							? Option.none()
							: Option.some({
									seq: row.seq,
									version: row.version,
									card: decodeTaskCard(row.card),
									pending: row.pending === null ? undefined : pendingTask.decode(row.pending),
								}),
					),
				),
			write: ({ card, seq, version, pending }) =>
				Effect.gen(function* () {
					const title = yield* Effect.provideService(openText(card.title), TextStore, store)
					// The card, then what search finds it by, together.
					yield* run(
						db.batch([
							db
								.prepare(
									`INSERT INTO task_cards (id, number, status, assignee, project, archived, seq, version, card, pending)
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
									encodeTaskCard(card),
									pending === undefined ? null : pendingTask.encode(pending),
								),
							db.prepare("INSERT OR REPLACE INTO task_search (rowid, words) VALUES (?, ?)").bind(
								card.number,
								searchWordsOf(
									card,
									Option.getOrElse(title, () => ""),
								),
							),
						]),
					)
				}),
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
						.prepare(`SELECT card FROM task_cards ${clause} ORDER BY ${by} LIMIT ?`)
						.bind(...binds, page.take + 1)
						.all<{ readonly card: string }>(),
				).pipe(
					Effect.flatMap(({ results }) =>
						pageOfRows(
							"task_cards",
							results,
							page.take,
							(row) => readTaskCard(row.card),
							(card) => cursorOf(card, order),
						),
					),
					Effect.flatMap((found) => withTitles(texts, found)),
				)
			},
			counts: (filter) => {
				const { where, binds } = whereOf(filter)
				const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`
				return run(
					db
						.prepare(`SELECT status, COUNT(*) AS total FROM task_cards ${clause} GROUP BY status`)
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
									FROM task_cards
									WHERE archived = 0 AND status NOT IN (${marks(LEFT_OUT_OF_PROGRESS.length)}) AND project IN (SELECT value FROM json_each(?))
									GROUP BY project`,
								)
								.bind(...DONE, ...LEFT_OUT_OF_PROGRESS, JSON.stringify(projects))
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

export const ProjectCardStoreD1 = Layer.effect(
	ProjectCardStore,
	Effect.gen(function* () {
		const { db, run } = yield* database
		const store = yield* TextStore
		const texts = textsOf(store)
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
				Effect.gen(function* () {
					const title = yield* Effect.provideService(openText(card.title), TextStore, store)
					// The card, then the name search finds it by, together.
					yield* run(
						db.batch([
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
								),
							db
								.prepare("INSERT OR REPLACE INTO project_search (id, name) VALUES (?, ?)")
								.bind(card.id, sameName(Option.getOrElse(title, () => ""))),
						]),
					)
				}),
			remove: (id: ProjectId) =>
				// The card and the name search finds it by go together.
				run(
					db.batch([
						db.prepare("DELETE FROM project_cards WHERE id = ?").bind(id),
						db.prepare("DELETE FROM project_search WHERE id = ?").bind(id),
					]),
				).pipe(Effect.asVoid),
			find: (filter, page) => {
				const where: Array<string> = []
				const binds: Array<unknown> = []
				if (filter.archived !== true) {
					where.push("archived = 0")
				}
				if (filter.ids !== undefined) {
					// One bind however many: D1 takes at most 100 a statement.
					where.push("id IN (SELECT value FROM json_each(?))")
					binds.push(JSON.stringify(filter.ids))
				}
				if (filter.name !== undefined) {
					where.push("(id = ? OR id IN (SELECT id FROM project_search WHERE name = ?))")
					binds.push(filter.name, sameName(filter.name))
				}
				for (const word of filter.text === undefined ? [] : sameName(filter.text).split(/\s+/u)) {
					if (word !== "") {
						where.push(
							String.raw`id IN (SELECT id FROM project_search WHERE name LIKE ? ESCAPE '\')`,
						)
						binds.push(containing(word))
					}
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
					Effect.flatMap(({ results }) =>
						pageOfRows(
							"project_cards",
							results,
							page.take,
							(row) => readProjectCard(row.card),
							projectCursorOf,
						),
					),
					Effect.flatMap((found) => withTitles(texts, found)),
				)
			},
		}
	}),
)

/** Both card stores on D1. */
export const CardStoresD1 = Layer.mergeAll(TaskCardStoreD1, ProjectCardStoreD1)
