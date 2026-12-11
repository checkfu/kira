import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import type { Email } from "@kira/core/Email"
import { IssueCard } from "@kira/issues/IssueCard"
import { DONE, IssueCardStore, LEFT_OUT_OF_PROGRESS } from "@kira/issues/IssueCards.projection"
import type { Progress } from "@kira/issues/IssueCards.projection"
import type { IssueId } from "@kira/issues/Issue.id"
import { IssueProjectCardStore, projectCursorOf } from "@kira/issues/IssueProjectCards.projection"
import type { ProjectId } from "@kira/issues/Project.id"
import { ProjectCard } from "@kira/issues/ProjectCard"
import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { TextDatabase } from "./TextDatabase.ts"

/**
 * The card tables the list projections write, in the text database (the
 * spec's "text and contracts" D1). Each row keeps the columns lists filter
 * and sort on, and the whole card as JSON.
 */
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
	"CREATE INDEX IF NOT EXISTS issue_cards_number ON issue_cards (number DESC)",
	"CREATE INDEX IF NOT EXISTS issue_cards_project ON issue_cards (project)",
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
						)
						.run(),
				).pipe(Effect.asVoid),
			find: (filter, page) => {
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
				if (filter.archived !== true) {
					where.push("archived = 0")
				}
				if (filter.statuses !== undefined) {
					where.push(`status IN (${marks(filter.statuses.length)})`)
					binds.push(...filter.statuses)
				}
				equalsOrNull("project", filter.project)
				equalsOrNull("assignee", filter.assignee)
				if (filter.number !== undefined) {
					where.push("number = ?")
					binds.push(filter.number)
				}
				if (page.after !== undefined) {
					where.push("number < ?")
					binds.push(Number(page.after))
				}
				const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`
				return run(
					db
						.prepare(`SELECT card FROM issue_cards ${clause} ORDER BY number DESC LIMIT ?`)
						.bind(...binds, page.take + 1)
						.all<{ readonly card: string }>(),
				).pipe(
					Effect.map(({ results }) => {
						const cards = results.map((row) => decodeIssueCard(row.card))
						const entries = cards.slice(0, page.take)
						const last = entries.at(-1)
						return {
							entries,
							cursor: cards.length > page.take && last !== undefined ? String(last.number) : null,
						}
					}),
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
