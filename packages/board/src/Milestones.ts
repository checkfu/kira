import { Schema } from "effect"
import { placeBetween } from "./Body.ts"
import { openProject } from "./ProjectOpen.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Day, Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Milestones: the steps of a project, each with a name and a day it is meant to be done by, and the
// issues of that project that belong to it. A milestone is a record like any other: made, renamed,
// moved and archived with a line of history, and undone like any. Archiving one is how it is deleted:
// its issues keep their column, and an archived milestone, or one of another project, reads as none,
// so deleting and undoing are one flag on one row.

/** MILESTONE_NAME_MOST: the longest a milestone's name may be. */
export const MILESTONE_NAME_MOST = 80
/** MILESTONES_A_PROJECT: the most live milestones one project keeps. */
const MILESTONES_A_PROJECT = 50

export const MilestoneName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(MILESTONE_NAME_MOST),
)

/** The place text of a milestone: one that sorts, as `placeBetween` makes it. */
const Position = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

const MilestoneFields = {
	name: MilestoneName,
	/** The day it is meant to be done by, as a project's target is kept, or null. */
	target: Schema.NullOr(Day),
	position: Position,
}

export const Milestone = Schema.Struct({
	id: Id,
	project: Id,
	name: MilestoneName,
	target: Schema.NullOr(Day),
	position: Position,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
})
export type Milestone = typeof Milestone.Type

export const NewMilestone = Schema.Struct({
	id: Id,
	project: Id,
	name: MilestoneName,
	target: Schema.optional(Schema.NullOr(Day)),
})
export type NewMilestone = typeof NewMilestone.Type

export const MilestoneField = Schema.Literals(["name", "target", "position", "archived"])
export type MilestoneField = typeof MilestoneField.Type

/** A milestone with how far along it is: its issues that are not archived, and how many are done. */
export const MilestoneListed = Schema.Struct({
	...Milestone.fields,
	issues: Schema.Int,
	done: Schema.Int,
})
export type MilestoneListed = typeof MilestoneListed.Type

type Placed = Pick<Milestone, "id" | "project" | "position">

// as SQLite compares text, not as a language sorts it
const compared = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The order the board lists milestones in: by project, then by place, then by id. */
export const inPlace = (a: Placed, b: Placed) =>
	compared(a.project, b.project) || compared(a.position, b.position) || compared(a.id, b.id)

/** The place that puts a milestone before another of `list`, its project's in order (null: last). */
export const placeBefore = (
	list: ReadonlyArray<Placed>,
	id: string,
	before: string | null,
): string | undefined => {
	const others = list.filter((each) => each.id !== id)
	const at = before === null ? others.length : others.findIndex((each) => each.id === before)
	return at < 0
		? undefined
		: placeBetween(others.slice(0, at).at(-1)?.position ?? "", others.at(at)?.position ?? null)
}

const Row = Schema.Struct({
	id: Id,
	project: Id,
	name: Schema.String,
	target: Schema.NullOr(Schema.Int),
	position: Schema.String,
	archived: Schema.Literals([0, 1]),
	createdAt: Schema.Int,
})
const COLUMNS = "id, project, name, target, position, archived, created_at AS createdAt"
const shaped = (row: typeof Row.Type): Milestone => ({
	...row,
	archived: row.archived === 1,
})

const ListedRow = Schema.Struct({ ...Row.fields, issues: Schema.Int, done: Schema.Int })
const LISTED = `SELECT milestones.id, milestones.project, milestones.name, milestones.target, milestones.position, milestones.archived,
	milestones.created_at AS createdAt, COUNT(issues.id) AS issues, COALESCE(SUM(issues.status = 'done'), 0) AS done
FROM milestones LEFT JOIN issues
	ON issues.milestone = milestones.id AND issues.project = milestones.project AND issues.archived = 0
WHERE (milestones.project = ? OR ? IS NULL) AND milestones.archived = 0
GROUP BY milestones.id ORDER BY milestones.project, milestones.position, milestones.id`

const nameIsFree = (sql: Sql, project: string, name: string, except: string) => {
	if (
		any(
			sql,
			"SELECT 1 FROM milestones WHERE project = ? AND lower(name) = lower(?) AND archived = 0 AND id <> ?",
			project,
			name,
			except,
		)
	) {
		throw refusal("NameTaken", `This project already has a milestone named ${name}.`)
	}
}

export const milestoneType = (sql: Sql): RecordType => ({
	name: "milestone",
	table: "milestones",
	fields: MilestoneFields,
	// two live milestones of a project never share a name, whatever its case
	checkChange: (milestone, field, to) => {
		const id = String(milestone["id"])
		const project = String(milestone["project"])
		if (field === "name" && typeof to === "string" && milestone["archived"] === 0) {
			nameIsFree(sql, project, to, id)
		}
		if (field === "archived" && to === false) {
			nameIsFree(sql, project, String(milestone["name"]), id)
		}
	},
})

export const makeMilestones = (sql: Sql, records: Records) => {
	const read = (id: string): Milestone | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM milestones WHERE id = ?`, id)
		return row === undefined ? undefined : shaped(row)
	}
	const existing = (id: string): Milestone => {
		const milestone = read(id)
		if (milestone === undefined) {
			throw refusal("NotFound", "There's no milestone like that.")
		}
		return milestone
	}
	return {
		get: read,

		/** The ids of every milestone a project has had, deleted or not. */
		everOf: (project: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM milestones WHERE project = ?",
				project,
			).map(({ id }) => id),

		/**
		 * A project's live milestones in the order it keeps them, each with how far along it is;
		 * every project's when none is named.
		 */
		of: (project: string | null = null): ReadonlyArray<MilestoneListed> =>
			rows(sql, ListedRow, LISTED, project, project).map((row) => ({
				...shaped(row),
				issues: row.issues,
				done: row.done,
			})),

		/** A project's live milestone with this name, whatever its case. */
		named: (project: string, name: string): Milestone | undefined => {
			const [row] = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM milestones WHERE project = ? AND lower(name) = lower(?) AND archived = 0`,
				project,
				name.trim(),
			)
			return row === undefined ? undefined : shaped(row)
		},

		/** Makes a milestone, last among its project's. */
		create: (milestone: NewMilestone, actor: Actor, key: string): Milestone =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewMilestone)(milestone)) {
						throw refusal(
							"BadInput",
							`A milestone needs a name of ${MILESTONE_NAME_MOST} characters at most.`,
						)
					}
					openProject(sql, milestone.project, "There's no project like that.")
					if (read(milestone.id) !== undefined) {
						throw refusal("IdTaken")
					}
					nameIsFree(sql, milestone.project, milestone.name, milestone.id)
					const [live] = rows(
						sql,
						Schema.Struct({ count: Schema.Int }),
						"SELECT COUNT(*) AS count FROM milestones WHERE project = ? AND archived = 0",
						milestone.project,
					)
					if ((live?.count ?? 0) >= MILESTONES_A_PROJECT) {
						throw refusal(
							"TooMany",
							`A project keeps ${MILESTONES_A_PROJECT} milestones at most. Delete one first.`,
						)
					}
					const [last] = rows(
						sql,
						Schema.Struct({ position: Schema.String }),
						"SELECT position FROM milestones WHERE project = ? ORDER BY position DESC LIMIT 1",
						milestone.project,
					)
					const position = placeBetween(last?.position ?? "", null)
					const target = milestone.target ?? null
					sql.run(
						"INSERT INTO milestones (id, project, name, target, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
						milestone.id,
						milestone.project,
						milestone.name,
						target,
						position,
						actor.at,
						actor.at,
					)
					records.created(
						"milestone",
						milestone.id,
						{ name: milestone.name, target, position },
						actor,
						key,
					)
					return milestone.id
				}),
			),

		/** Renames a milestone, moves its day or its place, or archives it (deletes it) or brings it back. */
		edit: (
			id: string,
			field: MilestoneField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Milestone =>
			existing(
				records.once(key, () => {
					existing(id)
					records.edit("milestone", id, field, was, to, actor, key)
					return id
				}),
			),
	}
}
export type Milestones = ReturnType<typeof makeMilestones>
