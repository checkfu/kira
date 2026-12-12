import { Schema } from "effect"
import { AgentId } from "./Agents.ts"
import type { RecordType, Records } from "./Records.ts"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { Description, Email, FIRST_PREFIX, Id, Priority, Title } from "./Values.ts"
import type { Actor, Page } from "./Values.ts"

export const Status = Schema.Literals([
	"triage",
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
	"duplicate",
])
export type Status = typeof Status.Type
/** The statuses a task can be given: duplicate comes only with naming the original. */
export const SettableStatus = Schema.Literals([
	"triage",
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
])
export const OPEN: ReadonlyArray<Status> = ["triage", "backlog", "todo", "in_progress", "in_review"]

/** What a task's fields may be changed to, one at a time. */
export const TaskFields = {
	title: Title,
	description: Description,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	project: Schema.NullOr(Id),
	/** The task this one duplicates, or null. Marking one keeps its status for when it is unmarked. */
	original: Schema.NullOr(Id),
	/** The task this one is a subtask of, or null. A subtask shows its top task's project. */
	parent: Schema.NullOr(Id),
	/** The agent doing the work for the assignee, or null. Only a connected agent can be named. */
	delegate: Schema.NullOr(AgentId),
}

export const TaskField = Schema.Literals([
	"title",
	"description",
	"status",
	"priority",
	"assignee",
	"project",
	"original",
	"parent",
	"delegate",
	"archived",
])

export const Task = Schema.Struct({
	id: Id,
	number: Schema.Int,
	...TaskFields,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Task = typeof Task.Type

/** A task named by a link: its key's number and its title. */
export const TaskRef = Schema.Struct({ id: Id, number: Schema.Int, title: Schema.String })
export type TaskRef = typeof TaskRef.Type

/** A subtask as its parent lists it. */
export const Subtask = Schema.Struct({ ...TaskRef.fields, status: Status })
export type Subtask = typeof Subtask.Type

/** A task as lists show it: no description, and its project's name. */
export const TaskListed = Schema.Struct({
	...Task.mapFields(({ description: _, ...fields }) => fields).fields,
	projectTitle: Schema.NullOr(Schema.String),
	/** How many subtasks it has that aren't archived, and how many of those are done. */
	subtasks: Schema.Int,
	subtasksDone: Schema.Int,
})
export type TaskListed = typeof TaskListed.Type

export const TaskFilter = Schema.Struct({
	statuses: Schema.optional(Schema.Array(Status)),
	priorities: Schema.optional(Schema.Array(Priority)),
	/** A project's id, or null for tasks in no project. */
	project: Schema.optional(Schema.NullOr(Id)),
	assignee: Schema.optional(Schema.NullOr(Email)),
	/** An agent's id, or null for tasks no agent is doing. */
	delegate: Schema.optional(Schema.NullOr(AgentId)),
	/** The subtasks of this task, or null for tasks that are nobody's subtask. */
	parent: Schema.optional(Schema.NullOr(Id)),
	/** Only tasks holding words an untrusted agent wrote (true), or only those holding none (false). */
	outside: Schema.optional(Schema.Boolean),
	/** Archived tasks too. */
	archived: Schema.optional(Schema.Boolean),
	/** Words of the title, or a key like KIR-12. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	/** Only the tasks with these numbers: what a page that names tasks reads them with, in one read. */
	numbers: Schema.optional(Schema.Array(Schema.Int).check(Schema.isMaxLength(100))),
})
export type TaskFilter = typeof TaskFilter.Type

export const NewTask = Schema.Struct({
	id: Id,
	title: Title,
	description: Schema.optional(Description),
	status: Schema.optional(Status),
	priority: Schema.optional(Priority),
	assignee: Schema.optional(Schema.NullOr(Email)),
	project: Schema.optional(Schema.NullOr(Id)),
	/** Files it as a subtask of this task; it then shows that task's top's project. */
	parent: Schema.optional(Schema.NullOr(Id)),
})
export type NewTask = typeof NewTask.Type

/** A task brought from another tracker: it keeps its number and when it was filed. */
export const ImportedTask = Schema.Struct({
	...NewTask.fields,
	/** The number to keep, from another Kira; left out, it takes the next, as a new task does. */
	number: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
	/** The key it had where it came from, such as ENG-12: it is still found by that. */
	oldKey: Schema.optional(
		Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/u)),
	),
	filedAt: Schema.Int,
})
export type ImportedTask = typeof ImportedTask.Type

const ListedRow = Schema.Struct({
	...TaskListed.mapFields(({ subtasks: _all, subtasksDone: _done, ...fields }) => fields).fields,
	archived: Flag,
})
const Progress = Schema.Struct({ parent: Schema.String, total: Schema.Int, done: Schema.Int })
const Row = Schema.Struct({ ...Task.fields, archived: Flag })
const Ranked = Schema.Struct({
	...ListedRow.fields,
	statusRank: Schema.Int,
	priorityRank: Schema.Int,
})
const LISTED =
	"tasks.id, number, tasks.title, tasks.status, tasks.priority, assignee, project, original, parent, delegate, tasks.archived, tasks.created_at AS createdAt, tasks.updated_at AS updatedAt"

/** A key typed as text: "KIR-12", "kir12", "-12" or "12". Any prefix reads, so old links work. */
/** The task number a search names outright: "KIR-12" or "12". */
export const numberIn = (text: string): number | undefined => {
	const match = /^[a-z]{0,5}-?(\d{1,9})$/iu.exec(text.trim())
	return match?.[1] === undefined ? undefined : Number(match[1])
}

/** The workspace's own task prefix, as its settings hold it. */
const prefixHere = (sql: Sql) =>
	rows(
		sql,
		Schema.Struct({ value: Schema.String }),
		"SELECT value FROM settings WHERE name = 'prefix'",
	)[0]?.value ?? FIRST_PREFIX

/** The words of a search, as SQL over a words table and the text it indexes. */
export const containing = (text: string, words: string, title: string, rowid: string) => {
	const where: Array<string> = []
	const binds: Array<Bind> = []
	const parts = text
		.trim()
		.split(/\s+/u)
		.filter((word) => word !== "")
	const long = parts.filter((word) => word.length >= 3)
	if (long.length > 0) {
		where.push(`${rowid} IN (SELECT rowid FROM ${words} WHERE ${words} MATCH ?)`)
		binds.push(long.map((word) => `"${word.replaceAll('"', '""')}"`).join(" AND "))
	}
	// The index holds runs of three letters: a shorter word is looked for in the title itself.
	for (const short of parts.filter((word) => word.length < 3)) {
		where.push(`${title} LIKE ? ESCAPE '\\'`)
		binds.push(`%${short.replaceAll(/[\\%_]/gu, (char) => `\\${char}`)}%`)
	}
	return { where, binds }
}

const whereOf = (filter: TaskFilter, prefix: string) => {
	const where: Array<string> = []
	const binds: Array<Bind> = []
	if (filter.archived !== true) {
		where.push("tasks.archived = 0")
	}
	if (filter.numbers !== undefined) {
		where.push("tasks.number IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(filter.numbers))
	}
	if (filter.statuses !== undefined) {
		where.push("tasks.status IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(filter.statuses))
	}
	if (filter.priorities !== undefined) {
		where.push("tasks.priority IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(filter.priorities))
	}
	for (const field of ["project", "assignee", "delegate", "parent"] as const) {
		const value = filter[field]
		if (value === null) {
			where.push(`${field} IS NULL`)
		} else if (value !== undefined) {
			where.push(`${field} = ?`)
			binds.push(value)
		}
	}
	if (filter.outside !== undefined) {
		// the same test as Records.outsideAmong: a field whose latest change came from outside
		where.push(`${filter.outside ? "" : "NOT "}EXISTS (SELECT 1 FROM changes AS c
			WHERE c.type = 'task' AND c.record = tasks.id AND c.outside = 1 AND c.field != 'archived'
				AND c.seq = (SELECT MAX(seq) FROM changes
					WHERE type = c.type AND record = c.record AND field = c.field))`)
	}
	const text = filter.text ?? ""
	const number = numberIn(text)
	if (number !== undefined) {
		const key = text.trim().toUpperCase()
		const letters = /^([A-Z]{1,5})-?\d/u.exec(key)?.[1]
		if (letters === undefined || letters === prefix) {
			// a bare number, or this workspace's own key: the task with that number here
			where.push("number = ?")
			binds.push(number)
		} else {
			// a key a task had where it was imported from (ENG-12) finds that task alone;
			// with no such task, the number here
			where.push(
				"(old_key = ? OR (number = ? AND NOT EXISTS (SELECT 1 FROM tasks AS t WHERE t.old_key = ?)))",
			)
			binds.push(key, number, key)
		}
	} else {
		const found = containing(
			text,
			"task_words",
			"(tasks.title || ' ' || tasks.description)",
			"number",
		)
		where.push(...found.where)
		binds.push(...found.binds)
	}
	return { where, binds }
}

/** How deep subtasks go: a task and four levels below it. */
export const LEVELS = 5

const Level = Schema.Struct({ id: Schema.String, level: Schema.Int })
/** The task and every task above it, nearest first, with how far up each is. */
const above = (sql: Sql, id: string) =>
	rows(
		sql,
		Level,
		`WITH RECURSIVE up (id, parent, level) AS (
			SELECT id, parent, 0 FROM tasks WHERE id = ?
			UNION ALL SELECT tasks.id, tasks.parent, up.level + 1 FROM tasks JOIN up ON tasks.id = up.parent
		) SELECT id, level FROM up ORDER BY level`,
		id,
	)
/** The ids of a task (bound to ?) and every task below it, for `id IN (...)`. */
const BELOW = `WITH RECURSIVE down (id) AS (
	SELECT id FROM tasks WHERE id = ?
	UNION ALL SELECT tasks.id FROM tasks JOIN down ON tasks.parent = down.id
) SELECT id FROM down`

/** The task and every task below it, with how far down each is. */
const below = (sql: Sql, id: string) =>
	rows(
		sql,
		Level,
		`WITH RECURSIVE down (id, level) AS (
			SELECT id, 0 FROM tasks WHERE id = ?
			UNION ALL SELECT tasks.id, down.level + 1 FROM tasks JOIN down ON tasks.parent = down.id
		) SELECT id, level FROM down`,
		id,
	)
/** A task's key, as people read it: KIR-12. */
const keyOf = (sql: Sql, number: number) =>
	`${rows(sql, Schema.Struct({ value: Schema.String }), "SELECT value FROM settings WHERE name = 'prefix'")[0]?.value ?? FIRST_PREFIX}-${number}`

const TopRow = Schema.Struct({ number: Schema.Int, project: Schema.NullOr(Schema.String) })
const topOf = (sql: Sql, id: string) => {
	const top = above(sql, id).at(-1)?.id ?? id
	return rows(sql, TopRow, "SELECT number, project FROM tasks WHERE id = ?", top)[0]
}

/**
 * Whether `child` (and what is below it) may go under `parent`: the parent is
 * here and not archived, isn't the child or below it, and the levels fit.
 */
export const checkParent = (sql: Sql, child: string | null, parent: string) => {
	if (!any(sql, "SELECT 1 FROM tasks WHERE id = ? AND archived = 0", parent)) {
		throw refusal("NotFound", "There is no task like that to put this under.")
	}
	const inside = child === null ? [] : below(sql, child)
	if (inside.some((task) => task.id === parent)) {
		throw refusal("BadInput", "A task can't go inside itself or its own subtasks.")
	}
	const depth = above(sql, parent).length + 1 + Math.max(0, ...inside.map((task) => task.level))
	if (depth > LEVELS) {
		throw refusal("BadInput", `Subtasks go ${LEVELS} levels deep at most.`)
	}
}

/** The project a task under `parent` shows: its top task's. */
export const projectUnder = (sql: Sql, parent: string) => topOf(sql, parent)?.project ?? null

/** Why a task can't be given the duplicate status alone: the words for a status change, an undo and an import. */
export const DUPLICATE_NEEDS_ORIGINAL =
	"A duplicate needs the task it duplicates, and this has none: mark it a duplicate of a task instead."

export const taskType = (sql: Sql): RecordType => ({
	name: "task",
	table: "tasks",
	fields: TaskFields,
	check: (field, value) => {
		// a duplicate always names its original: the status comes with marking one, never alone
		if (field === "status" && value === "duplicate") {
			throw refusal("BadInput", DUPLICATE_NEEDS_ORIGINAL)
		}
		if (value === null) {
			return
		}
		if (typeof value !== "string") {
			return
		}
		if (
			field === "project" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
		) {
			throw refusal("NotFound", "There is no project like that to put this in.")
		}
		if (
			field === "assignee" &&
			!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", value)
		) {
			throw refusal("NotFound", "Nobody here has that email.")
		}
		// clearing a delegate always works; naming one needs an agent that is connected now
		if (
			field === "delegate" &&
			!any(sql, "SELECT 1 FROM agents WHERE id = ? AND connected = 1", value)
		) {
			throw refusal("NotFound", "No connected agent by that name.")
		}
	},
	checkChange: (task, field, to) => {
		const id = String(task["id"])
		if (field === "status" && task["original"] !== null) {
			throw refusal("IsDuplicate")
		}
		if (field === "project" && task["parent"] !== null) {
			const top = topOf(sql, id)
			throw refusal(
				"NotAllowedHere",
				`A subtask shows its top task's project. Change the project of ${top === undefined ? "its top task" : keyOf(sql, top.number)}.`,
			)
		}
		if (field === "parent" && to !== null) {
			checkParent(sql, id, String(to))
		}
		if (field === "archived" && to === false && task["archived_with"] !== null) {
			throw refusal("Archived", "The task above this one is archived. Restore that one.")
		}
		if (field !== "original") {
			return
		}
		if (to === null) {
			// unmarking: the original must be there to come back from
			if (any(sql, "SELECT 1 FROM tasks WHERE id = ? AND archived = 1", String(task["original"]))) {
				throw refusal("Archived", "The task this duplicates is archived. Restore it first.")
			}
			return
		}
		if (to === id) {
			throw refusal("BadInput", "A task can't be a duplicate of itself.")
		}
		const [original] = rows(
			sql,
			Schema.Struct({ original: Schema.NullOr(Schema.String), archived: Schema.Int }),
			"SELECT original, archived FROM tasks WHERE id = ?",
			String(to),
		)
		if (original === undefined || original.archived === 1) {
			throw refusal("NotFound", "There is no task like that to be a duplicate of.")
		}
		if (original.original !== null) {
			throw refusal(
				"BadInput",
				"That task is a duplicate itself. Mark this one a duplicate of its original.",
			)
		}
		if (any(sql, "SELECT 1 FROM tasks WHERE original = ?", id)) {
			throw refusal("IsOriginal")
		}
	},
	follow: (task, field, to) => {
		const id = String(task["id"])
		if (field === "parent" && to !== null) {
			// it and what's below it show their new top's project; moved to the top, it keeps the one it showed
			sql.run(
				`UPDATE tasks SET project = ? WHERE id IN (${BELOW})`,
				projectUnder(sql, String(to)),
				id,
			)
			return
		}
		if (field === "project") {
			sql.run(
				`UPDATE tasks SET project = ? WHERE id IN (${BELOW}) AND id != ?`,
				to === null ? null : String(to),
				id,
				id,
			)
			return
		}
		if (field === "archived") {
			sql.run(
				to === true
					? `UPDATE tasks SET archived = 1, archived_with = ? WHERE archived = 0 AND id IN (${BELOW}) AND id != ?`
					: `UPDATE tasks SET archived = 0, archived_with = NULL WHERE archived_with = ? AND id IN (${BELOW})`,
				id,
				id,
				...(to === true ? [id] : []),
			)
			return
		}
		if (field !== "original") {
			return
		}
		if (to === null) {
			sql.run(
				"UPDATE tasks SET status = COALESCE(status_before, 'backlog'), status_before = NULL WHERE id = ?",
				String(task["id"]),
			)
		} else if (task["original"] === null) {
			sql.run(
				"UPDATE tasks SET status_before = status, status = 'duplicate' WHERE id = ?",
				String(task["id"]),
			)
		}
	},
	hasChildren: (id) =>
		any(sql, "SELECT 1 FROM tasks WHERE original = ? OR parent = ? LIMIT 1", id, id),
})

export const makeTasks = (sql: Sql, records: Records) => {
	const type = taskType(sql)
	const read = (id: string): Task | undefined => {
		const [row] = rows(
			sql,
			Row,
			"SELECT id, number, title, description, status, priority, assignee, project, original, parent, delegate, archived, created_at AS createdAt, updated_at AS updatedAt FROM tasks WHERE id = ?",
			id,
		)
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
	}
	const existing = (id: string): Task => {
		const task = read(id)
		if (task === undefined) {
			throw refusal("NotFound")
		}
		return task
	}
	const insert = (task: NewTask, number: number, at: number) => {
		const fields = {
			id: task.id,
			title: task.title,
			description: task.description ?? "",
			status: task.status ?? "backlog",
			priority: task.priority ?? "none",
			assignee: task.assignee ?? null,
			project: task.project ?? null,
			parent: task.parent ?? null,
		}
		if (!Schema.is(NewTask)(task)) {
			throw refusal("BadInput")
		}
		if (fields.parent !== null) {
			if (fields.project !== null) {
				throw refusal(
					"NotAllowedHere",
					"A subtask shows its top task's project: leave the project out.",
				)
			}
			checkParent(sql, null, fields.parent)
			fields.project = projectUnder(sql, fields.parent)
		}
		type.check?.("status", fields.status)
		type.check?.("project", fields.project)
		type.check?.("assignee", fields.assignee)
		if (read(task.id) !== undefined) {
			throw refusal("IdTaken")
		}
		sql.run(
			`INSERT INTO tasks (id, number, title, description, status, priority, assignee, project, parent, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			fields.id,
			number,
			fields.title,
			fields.description,
			fields.status,
			fields.priority,
			fields.assignee,
			fields.project,
			fields.parent,
			at,
			at,
		)
		return fields
	}
	const nextNumber = (): number => {
		sql.run(
			"INSERT INTO counters (name, last) VALUES ('task', 1) ON CONFLICT (name) DO UPDATE SET last = last + 1",
		)
		return (
			rows(
				sql,
				Schema.Struct({ last: Schema.Int }),
				"SELECT last FROM counters WHERE name = 'task'",
			)[0]?.last ?? 1
		)
	}

	return {
		/**
		 * Files a task with the next number. One filed by an agent its person
		 * doesn't trust starts in triage whatever status it asked for, so a person
		 * sorts it before it counts as work. A trusted agent that has read outside
		 * text writes outside but files as usual. Imports don't file.
		 */
		file: (task: NewTask, actor: Actor, key: string): Task =>
			existing(
				records.once(key, () => {
					const filed = actor.untrusted === true ? { ...task, status: "triage" as const } : task
					const fields = insert(filed, nextNumber(), actor.at)
					records.created("task", task.id, fields, actor, key)
					return task.id
				}),
			),

		/**
		 * Brings in a task with the number it had. One already here (the same
		 * id) is left as it is, so importing twice adds nothing. A number
		 * someone else holds is refused, and costs the other rows nothing.
		 */
		import: (task: ImportedTask, actor: Actor, key: string) => {
			const { number, oldKey, filedAt, ...rest } = task
			if (read(task.id) !== undefined) {
				return { task: existing(task.id), added: false }
			}
			return sql.atomically(() => {
				if (number !== undefined && any(sql, "SELECT 1 FROM tasks WHERE number = ?", number)) {
					throw refusal("IdTaken", `Another task already has the number ${number}.`)
				}
				const fields = insert(rest, number ?? nextNumber(), filedAt)
				if (number !== undefined) {
					sql.run(
						"INSERT INTO counters (name, last) VALUES ('task', ?) ON CONFLICT (name) DO UPDATE SET last = MAX(last, excluded.last)",
						number,
					)
				}
				if (oldKey !== undefined) {
					sql.run("UPDATE tasks SET old_key = ? WHERE id = ?", oldKey.toUpperCase(), task.id)
				}
				records.created("task", task.id, fields, { ...actor, at: filedAt }, key)
				return { task: existing(task.id), added: true }
			})
		},

		/** Changes one field; see `Records.edit`. */
		edit: (
			id: string,
			field: typeof TaskField.Type,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Task =>
			existing(
				records.once(key, () => {
					// Delegating a task nobody is assigned: whoever delegates takes it on, as a
					// change of its own first, so undoing the delegation leaves them responsible.
					if (field === "delegate" && to !== null && existing(id).assignee === null) {
						records.edit(
							"task",
							id,
							"assignee",
							null,
							actor.for ?? actor.by,
							actor,
							`${key}:assignee`,
						)
					}
					records.edit("task", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Erases an archived task for good: its row, its words in search, what
		 * its history lines held, and its thread. Only a person may. Refused as
		 * HasChildren while subtasks or duplicates still point at it.
		 */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeTask", actor)
			records.once(key, () => {
				records.purge("task", id, actor, key)
				return id
			})
		},

		get: (id: string) => read(id),
		/** The task's own subtasks, archived ones left out, in the order they were filed. */
		subtasksOf: (id: string): ReadonlyArray<Subtask> =>
			rows(
				sql,
				Subtask,
				"SELECT id, number, title, status FROM tasks WHERE parent = ? AND archived = 0 ORDER BY number",
				id,
			),
		/** The tasks marked duplicates of this one, oldest first. */
		duplicatesOf: (id: string): ReadonlyArray<TaskRef> =>
			rows(
				sql,
				TaskRef,
				"SELECT id, number, title FROM tasks WHERE original = ? ORDER BY number",
				id,
			),
		byNumber: (number: number): Task | undefined => {
			const [row] = rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM tasks WHERE number = ?",
				number,
			)
			return row === undefined ? undefined : read(row.id)
		},

		/** A page of tasks: newest first, oldest first (triage), or in the board's order. */
		list: (
			filter: TaskFilter,
			page: {
				readonly order?: "newest" | "oldest" | "board"
				readonly after?: string
				readonly take: number
			},
		): Page<TaskListed> => {
			const { where, binds } = whereOf(filter, prefixHere(sql))
			const board = page.order === "board"
			if (page.after !== undefined) {
				const [status, priority, number] = page.after.split(":").map(Number)
				if (board) {
					where.push("(status_rank, priority_rank, -number) > (?, ?, ?)")
					binds.push(status ?? 0, priority ?? 0, -(number ?? 0))
				} else {
					where.push(page.order === "oldest" ? "number > ?" : "number < ?")
					binds.push(number ?? 0)
				}
			}
			const found = rows(
				sql,
				Ranked,
				`SELECT ${LISTED}, status_rank AS statusRank, priority_rank AS priorityRank, projects.title AS projectTitle
				FROM tasks LEFT JOIN projects ON projects.id = tasks.project
				${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`}
				ORDER BY ${board ? "status_rank, priority_rank, number DESC" : page.order === "oldest" ? "number" : "number DESC"} LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = found.slice(0, page.take)
			const last = held.at(-1)
			// the page's own subtask counts, one look-up by parent for the whole page
			const progress = new Map(
				rows(
					sql,
					Progress,
					`SELECT parent, COUNT(*) AS total, COALESCE(SUM(status = 'done'), 0) AS done FROM tasks
					WHERE parent IN (SELECT value FROM json_each(?)) AND archived = 0 GROUP BY parent`,
					JSON.stringify(held.map((row) => row.id)),
				).map((row) => [row.parent, row]),
			)
			return {
				entries: held.map(({ statusRank: _s, priorityRank: _p, archived, ...row }) => ({
					...row,
					archived: archived === 1,
					subtasks: progress.get(row.id)?.total ?? 0,
					subtasksDone: progress.get(row.id)?.done ?? 0,
				})),
				cursor:
					found.length > page.take && last !== undefined
						? `${last.statusRank}:${last.priorityRank}:${last.number}`
						: null,
			}
		},

		/** How many tasks a filter finds, by status. */
		counts: (filter: TaskFilter): Readonly<Record<string, number>> => {
			const { where, binds } = whereOf(filter, prefixHere(sql))
			return Object.fromEntries(
				rows(
					sql,
					Schema.Struct({ status: Schema.String, total: Schema.Int }),
					`SELECT tasks.status, COUNT(*) AS total FROM tasks ${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`} GROUP BY tasks.status`,
					...binds,
				).map((row) => [row.status, row.total]),
			)
		},
	}
}
export type Tasks = ReturnType<typeof makeTasks>
