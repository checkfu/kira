import { Effect, Schema } from "effect"
import { NewIssue } from "./Issues.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** How many templates a workspace keeps: a short list to start an issue from, not a library. */
export const TEMPLATES_A_WORKSPACE = 30

/**
 * What a template fills in on a new issue: any of its fields, as an issue is filed with them. The
 * title is the one a new issue starts with (a person finishes it), and may be left out.
 */
const TemplateFields = Schema.Struct({
	...NewIssue.mapFields(
		({ id: _id, title: _title, parent: _parent, due: _due, ...fields }) => fields,
	).fields,
	/** not trimmed: a start such as "Bug: " is finished by whoever files it */
	title: Schema.optional(Schema.String.check(Schema.isMaxLength(256))),
	/** whoever is on triage when an issue is filed from it is its assignee; `assignee` is then left out */
	assigneeOnTriage: Schema.optional(Schema.Boolean),
})
type TemplateFields = typeof TemplateFields.Type

/** A template as it is read: its name, its fields, and who made it and when. */
export const IssueTemplate = Schema.Struct({
	id: Id,
	name: Title,
	...TemplateFields.fields,
	assigneeOnTriage: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	createdBy: Schema.String,
	createdAt: Schema.Int,
})
export type IssueTemplate = typeof IssueTemplate.Type

/** A template to keep: the name and fields, under an id the caller chose. */
export const NewIssueTemplate = Schema.Struct({
	id: Id,
	name: Title,
	...TemplateFields.fields,
})
export type NewIssueTemplate = typeof NewIssueTemplate.Type

const Row = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	fields: Schema.String,
	createdBy: Schema.String,
	createdAt: Schema.Int,
})
const decodeFields = Schema.decodeUnknownOption(Schema.fromJsonString(TemplateFields))

/** Whether the workspace keeps as many live templates as it may. */
const full = (sql: Sql): boolean =>
	any(
		sql,
		"SELECT 1 FROM issue_templates WHERE archived = 0 LIMIT 1 OFFSET ?",
		TEMPLATES_A_WORKSPACE - 1,
	)

/** Refused when a live template other than `id` has this name, whatever its case or spaces at its ends: named as it is written. */
const nameIsFree = (sql: Sql, name: string, id: string): void => {
	const [there] = rows(
		sql,
		Schema.Struct({ name: Schema.String }),
		"SELECT name FROM issue_templates WHERE archived = 0 AND id != ? AND lower(trim(name)) = lower(trim(?))",
		id,
		name,
	)
	if (there !== undefined) {
		throw refusal(
			"NameTaken",
			`There's already a template named ${there.name.trim()}${there.name.trim() === name.trim() ? "" : " (names ignore case)"}. Use it, or pick another name.`,
		)
	}
}

const tooMany = () =>
	refusal(
		"TooMany",
		`This workspace has ${TEMPLATES_A_WORKSPACE} templates, which is the most it can keep. Remove one first.`,
	)

/**
 * A template is a record of history (a removal is an archive, undone like any): what a caller
 * changes is whether it is archived, which every record has, so it holds no field of its own.
 * Bringing one back, by Restore or an undo, makes room for it and keeps its name its own, as saving does.
 */
export const templateType = (sql: Sql): RecordType => ({
	name: "template",
	table: "issue_templates",
	fields: {},
	checkChange: (record, field, to) => {
		if (field !== "archived" || to !== false) {
			return
		}
		if (full(sql)) {
			throw tooMany()
		}
		const name = typeof record.name === "string" ? record.name : ""
		nameIsFree(sql, name, typeof record.id === "string" ? record.id : "")
	},
})

/**
 * A template as an issue is filed from it at a moment: one kept as "on triage" names whoever is on
 * triage then, and leaves the assignee to whoever files when nobody is.
 */
export const forFiling = (template: IssueTemplate, onTriage: string | null): IssueTemplate => {
	if (!template.assigneeOnTriage) {
		return template
	}
	const { assignee: _assignee, ...rest } = template
	return onTriage === null ? rest : { ...rest, assignee: onTriage }
}

const COLUMNS = "id, name, fields, created_by AS createdBy, created_at AS createdAt"

/**
 * The workspace's templates: a short list of issues to start from, which every member reads and
 * any may add or remove, as the workspace is open; so may an agent acting for a member. Making
 * one and removing one are lines of history, and a removal is undone.
 */
export const makeIssueTemplates = (sql: Sql, records: Records) => {
	/** The templates not removed, oldest first. A row that can't be read is left out. */
	const of = (): ReadonlyArray<IssueTemplate> =>
		rows(
			sql,
			Row,
			`SELECT ${COLUMNS} FROM issue_templates WHERE archived = 0 ORDER BY created_at, rowid`,
		).flatMap((row) => {
			const fields = decodeFields(row.fields)
			return fields._tag === "Some"
				? [
						{
							id: row.id,
							name: row.name,
							...fields.value,
							assigneeOnTriage: fields.value.assigneeOnTriage ?? false,
							createdBy: row.createdBy,
							createdAt: row.createdAt,
						},
					]
				: []
		})
	return {
		/** Keeps a template. Sent again with the same key or id, it changes nothing. */
		save: (template: NewIssueTemplate, actor: Actor, key: string): void => {
			records.once(key, () => {
				if (any(sql, "SELECT 1 FROM issue_templates WHERE id = ?", template.id)) {
					return template.id
				}
				if (full(sql)) {
					throw tooMany()
				}
				nameIsFree(sql, template.name, template.id)
				const { id, name, ...fields } = template
				sql.run(
					"INSERT INTO issue_templates (id, name, fields, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
					id,
					name,
					JSON.stringify(fields),
					actor.by,
					actor.at,
					actor.at,
				)
				records.created("template", id, { name }, actor, key)
				return id
			})
		},
		/** Removes a template: any member's, since the list is the workspace's. An undo brings it back. */
		remove: (id: string, actor: Actor, key: string): void => {
			records.once(key, () => {
				records.edit("template", id, "archived", false, true, actor, key)
				return id
			})
		},
		/** Brings a removed template back, if the workspace has room for it. */
		restore: (id: string, actor: Actor, key: string): void => {
			records.once(key, () => {
				records.edit("template", id, "archived", true, false, actor, key)
				return id
			})
		},
		/** The live templates that a text names: its id, or its name whatever its case. */
		named: (text: string): ReadonlyArray<IssueTemplate> => {
			const wanted = text.trim().toLowerCase()
			const live = of()
			const byId = live.filter((template) => template.id === text.trim())
			return byId.length > 0
				? byId
				: live.filter((template) => template.name.toLowerCase() === wanted)
		},
		of,
	}
}
