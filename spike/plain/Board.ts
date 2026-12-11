/**
 * A spike: tasks kept as rows, in one SQLite database for the workspace.
 *
 * On Cloudflare that database is a Durable Object's own SQLite: one object for
 * the workspace, one writer, real transactions. A command reads the row,
 * checks it, changes it and writes one line of history, all in one
 * transaction. There are no events to replay, no views to rebuild and no
 * second store to keep in step: what a list reads is what a command wrote.
 *
 * `Sql` is the three things the code needs from a database. `node:sqlite`
 * gives them in tests and `ctx.storage.sql` gives them in a Durable Object.
 */
export interface Sql {
	readonly all: <Row>(query: string, ...binds: ReadonlyArray<unknown>) => ReadonlyArray<Row>
	readonly run: (query: string, ...binds: ReadonlyArray<unknown>) => void
	/** Everything `work` does, or none of it. */
	readonly atomically: <A>(work: () => A) => A
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
	id TEXT PRIMARY KEY,
	number INTEGER NOT NULL UNIQUE,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL,
	priority TEXT NOT NULL,
	assignee TEXT,
	project TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	-- where a status and a priority sit on the board, so the board's order is an index's order
	status_rank INTEGER GENERATED ALWAYS AS (CASE status WHEN 'in_progress' THEN 0 WHEN 'in_review' THEN 1 WHEN 'todo' THEN 2 WHEN 'backlog' THEN 3 WHEN 'triage' THEN 4 WHEN 'done' THEN 5 WHEN 'canceled' THEN 6 ELSE 7 END) STORED,
	priority_rank INTEGER GENERATED ALWAYS AS (CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END) STORED
);
CREATE INDEX IF NOT EXISTS tasks_board ON tasks (archived, status_rank, priority_rank, number DESC);
CREATE INDEX IF NOT EXISTS tasks_project ON tasks (project, archived, status_rank, priority_rank, number DESC);
CREATE INDEX IF NOT EXISTS tasks_assignee ON tasks (assignee, archived, number DESC);
CREATE INDEX IF NOT EXISTS tasks_counts ON tasks (archived, status);

-- Every change anyone made: the history a task shows, who did it, and what undo puts back.
CREATE TABLE IF NOT EXISTS changes (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	key TEXT NOT NULL UNIQUE,
	task TEXT NOT NULL,
	field TEXT NOT NULL,
	was TEXT,
	now TEXT,
	by TEXT NOT NULL,
	agent TEXT,
	at INTEGER NOT NULL,
	undoes INTEGER
);
CREATE INDEX IF NOT EXISTS changes_task ON changes (task, seq);

-- Search: kept in step by the database itself.
CREATE VIRTUAL TABLE IF NOT EXISTS task_words USING fts5(words, tokenize='trigram');
CREATE TRIGGER IF NOT EXISTS task_words_filed AFTER INSERT ON tasks BEGIN
	INSERT INTO task_words (rowid, words) VALUES (new.number, 'KIR-' || new.number || ' ' || new.title);
END;
CREATE TRIGGER IF NOT EXISTS task_words_renamed AFTER UPDATE OF title ON tasks BEGIN
	INSERT OR REPLACE INTO task_words (rowid, words) VALUES (new.number, 'KIR-' || new.number || ' ' || new.title);
END;
`

export const STATUSES = [
	"triage",
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
	"duplicate",
] as const
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const
export type Status = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]

export interface Task {
	readonly id: string
	readonly number: number
	readonly title: string
	readonly description: string
	readonly status: Status
	readonly priority: Priority
	readonly assignee: string | null
	readonly project: string | null
	readonly archived: boolean
	readonly createdAt: number
	readonly updatedAt: number
}

/** Who made a change and when: a person, and the agent acting for them if one did. */
export interface Stamp {
	readonly by: string
	readonly agent: string | null
	readonly at: number
}

/** What a task's fields may be changed to. `archived` is a field like any other: archiving is an edit, and so can be undone. */
export interface Fields {
	readonly title: string
	readonly description: string
	readonly status: Status
	readonly priority: Priority
	readonly assignee: string | null
	readonly project: string | null
	readonly archived: boolean
}
export type Field = keyof Fields

export interface Change {
	readonly seq: number
	readonly field: Field | "filed"
	readonly was: unknown
	readonly now: unknown
	readonly by: string
	readonly agent: string | null
	readonly at: number
	readonly undoes: number | null
}

export type RefusalTag = "NotFound" | "Archived" | "Changed" | "BadInput" | "NothingToUndo"

/** Why a command did nothing. The door and the screens show `tag`'s words. */
export class Refused extends Error {
	readonly tag: RefusalTag
	constructor(tag: RefusalTag) {
		super(tag)
		this.tag = tag
	}
}

type Row = Omit<Task, "archived" | "createdAt" | "updatedAt"> & {
	readonly archived: number
	readonly created_at: number
	readonly updated_at: number
}
const taskOf = ({ archived, created_at, updated_at, ...row }: Row): Task => ({
	...row,
	archived: archived === 1,
	createdAt: created_at,
	updatedAt: updated_at,
})
const COLUMNS =
	"id, number, title, description, status, priority, assignee, project, archived, created_at, updated_at"

const allowed: { readonly [F in Field]: (value: unknown) => boolean } = {
	title: (v) => typeof v === "string" && v.trim() !== "" && v.length <= 500,
	description: (v) => typeof v === "string" && v.length <= 100_000,
	status: (v) => (STATUSES as ReadonlyArray<unknown>).includes(v),
	priority: (v) => (PRIORITIES as ReadonlyArray<unknown>).includes(v),
	assignee: (v) => v === null || typeof v === "string",
	project: (v) => v === null || typeof v === "string",
	archived: (v) => typeof v === "boolean",
}
const stored = (value: unknown) => (typeof value === "boolean" ? (value ? 1 : 0) : value)

export interface Filter {
	readonly statuses?: ReadonlyArray<Status>
	readonly project?: string | null
	readonly assignee?: string | null
	readonly archived?: boolean
	readonly text?: string
}

const whereOf = (filter: Filter) => {
	const where: Array<string> = []
	const binds: Array<unknown> = []
	if (filter.archived !== true) where.push("archived = 0")
	if (filter.statuses !== undefined) {
		where.push(`status IN (SELECT value FROM json_each(?))`)
		binds.push(JSON.stringify(filter.statuses))
	}
	for (const field of ["project", "assignee"] as const) {
		const value = filter[field]
		if (value === null) where.push(`${field} IS NULL`)
		else if (value !== undefined) {
			where.push(`${field} = ?`)
			binds.push(value)
		}
	}
	const words = (filter.text ?? "")
		.trim()
		.split(/\s+/u)
		.filter((word) => word.length >= 3)
	if (words.length > 0) {
		where.push("number IN (SELECT rowid FROM task_words WHERE task_words MATCH ?)")
		binds.push(words.map((word) => `"${word.replaceAll('"', '""')}"`).join(" AND "))
	}
	return { where, binds }
}

export const makeBoard = (sql: Sql) => {
	const read = (id: string): Task | undefined => {
		const [row] = sql.all<Row>(`SELECT ${COLUMNS} FROM tasks WHERE id = ?`, id)
		return row === undefined ? undefined : taskOf(row)
	}
	const existing = (id: string): Task => {
		const task = read(id)
		if (task === undefined) throw new Refused("NotFound")
		return task
	}
	/** A command sent again with the same key runs once: the second time answers with the task as it is. */
	const ranBefore = (key: string) =>
		sql.all<{ task: string }>("SELECT task FROM changes WHERE key = ?", key)[0]
	const record = (
		key: string,
		task: string,
		field: string,
		was: unknown,
		now: unknown,
		stamp: Stamp,
		undoes: number | null,
	) =>
		sql.run(
			"INSERT INTO changes (key, task, field, was, now, by, agent, at, undoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
			key,
			task,
			field,
			JSON.stringify(was),
			JSON.stringify(now),
			stamp.by,
			stamp.agent,
			stamp.at,
			undoes,
		)
	const write = <F extends Field>(
		task: Task,
		field: F,
		to: Fields[F],
		stamp: Stamp,
		key: string,
		undoes: number | null,
	) => {
		sql.run(
			`UPDATE tasks SET ${field} = ?, updated_at = ? WHERE id = ?`,
			stored(to),
			stamp.at,
			task.id,
		)
		record(key, task.id, field, task[field], to, stamp, undoes)
		return existing(task.id)
	}

	return {
		/** Files a task with the next number. */
		file: (
			input: { readonly id: string } & Partial<Omit<Fields, "archived">> & {
					readonly title: string
				},
			stamp: Stamp,
			key: string,
		): Task =>
			sql.atomically(() => {
				const before = ranBefore(key)
				if (before !== undefined) return existing(before.task)
				const fields = {
					description: "",
					status: "backlog" as const,
					priority: "none" as const,
					assignee: null,
					project: null,
					...input,
				}
				for (const field of [
					"title",
					"description",
					"status",
					"priority",
					"assignee",
					"project",
				] as const) {
					if (!allowed[field](fields[field])) throw new Refused("BadInput")
				}
				sql.run(
					`INSERT INTO tasks (id, number, title, description, status, priority, assignee, project, created_at, updated_at)
					SELECT ?, COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ?, ?, ?, ? FROM tasks`,
					fields.id,
					fields.title,
					fields.description,
					fields.status,
					fields.priority,
					fields.assignee,
					fields.project,
					stamp.at,
					stamp.at,
				)
				record(key, fields.id, "filed", null, fields.title, stamp, null)
				return existing(fields.id)
			}),

		/**
		 * Changes one field. `was` is what the person saw: if someone changed the
		 * field since, the edit is refused and their screen shows the newer value.
		 */
		edit: <F extends Field>(
			id: string,
			field: F,
			was: Fields[F],
			to: Fields[F],
			stamp: Stamp,
			key: string,
		): Task =>
			sql.atomically(() => {
				const before = ranBefore(key)
				if (before !== undefined) return existing(before.task)
				if (!allowed[field](to)) throw new Refused("BadInput")
				const task = existing(id)
				if (task.archived && field !== "archived") throw new Refused("Archived")
				if (task[field] !== was) throw new Refused("Changed")
				return write(task, field, to, stamp, key, null)
			}),

		/** Puts back what one change changed, as a new change. Refused if the field moved on since. */
		undo: (seq: number, stamp: Stamp, key: string): Task =>
			sql.atomically(() => {
				const before = ranBefore(key)
				if (before !== undefined) return existing(before.task)
				const [change] = sql.all<{ task: string; field: string; was: string; now: string }>(
					"SELECT task, field, was, now FROM changes WHERE seq = ?",
					seq,
				)
				if (change === undefined || change.field === "filed") throw new Refused("NothingToUndo")
				const task = existing(change.task)
				const field = change.field as Field
				if (task[field] !== JSON.parse(change.now)) throw new Refused("Changed")
				return write(task, field, JSON.parse(change.was) as never, stamp, key, seq)
			}),

		get: (
			number: number,
		): { readonly task: Task; readonly history: ReadonlyArray<Change> } | undefined => {
			const [row] = sql.all<Row>(`SELECT ${COLUMNS} FROM tasks WHERE number = ?`, number)
			if (row === undefined) return undefined
			const history = sql
				.all<Omit<Change, "was" | "now"> & { was: string; now: string }>(
					"SELECT seq, field, was, now, by, agent, at, undoes FROM changes WHERE task = ? ORDER BY seq",
					row.id,
				)
				.map((line) => ({ ...line, was: JSON.parse(line.was), now: JSON.parse(line.now) }))
			return { task: taskOf(row), history }
		},

		/** A page of tasks: newest first, or in the board's order. `cursor` is null on the last page. */
		list: (
			filter: Filter,
			page: { readonly order?: "newest" | "board"; readonly after?: string; readonly take: number },
		) => {
			const { where, binds } = whereOf(filter)
			const board = page.order === "board"
			if (page.after !== undefined) {
				const [status, priority, number] = page.after.split(":").map(Number)
				if (board) {
					where.push("(status_rank, priority_rank, -number) > (?, ?, ?)")
					binds.push(status, priority, -(number ?? 0))
				} else {
					where.push("number < ?")
					binds.push(number)
				}
			}
			const rows = sql.all<Row & { status_rank: number; priority_rank: number }>(
				`SELECT ${COLUMNS}, status_rank, priority_rank FROM tasks ${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`}
				ORDER BY ${board ? "status_rank, priority_rank, number DESC" : "number DESC"} LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = rows.slice(0, page.take)
			const last = held.at(-1)
			return {
				entries: held.map(({ status_rank: _s, priority_rank: _p, ...row }) => taskOf(row)),
				cursor:
					rows.length > page.take && last !== undefined
						? `${last.status_rank}:${last.priority_rank}:${last.number}`
						: null,
			}
		},

		/** How many tasks a filter finds, by status. */
		counts: (filter: Filter): Readonly<Record<string, number>> => {
			const { where, binds } = whereOf(filter)
			return Object.fromEntries(
				sql
					.all<{ status: string; total: number }>(
						`SELECT status, COUNT(*) AS total FROM tasks ${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`} GROUP BY status`,
						...binds,
					)
					.map((row) => [row.status, row.total]),
			)
		},

		/** The last change's number: a screen that holds an older one reads again. */
		pulse: (): number =>
			sql.all<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM changes")[0]?.seq ?? 0,
	}
}
export type Board = ReturnType<typeof makeBoard>
