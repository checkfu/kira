import { Schema } from "effect"
import { NewIssue } from "./Issues.ts"
import { personOnly } from "./People.ts"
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
export const TemplateFields = Schema.Struct({
	...NewIssue.mapFields(
		({ id: _id, title: _title, parent: _parent, due: _due, ...fields }) => fields,
	).fields,
	/** not trimmed: a start such as "Bug: " is finished by whoever files it */
	title: Schema.optional(Schema.String.check(Schema.isMaxLength(256))),
})
export type TemplateFields = typeof TemplateFields.Type

/** A template as it is read: its name, its fields, and who made it and when. */
export const IssueTemplate = Schema.Struct({
	id: Id,
	name: Title,
	...TemplateFields.fields,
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

/**
 * The workspace's templates: a short list of issues to start from, which every member reads and
 * any may add or remove, as the workspace is open. Plain rows outside history, like saved views;
 * only a person makes or removes one, an agent reads them.
 */
export const makeIssueTemplates = (sql: Sql) => ({
	/** Keeps a template. Sent again with the same id, it changes nothing. */
	save: (template: NewIssueTemplate, actor: Actor): void => {
		personOnly("Template", actor)
		if (any(sql, "SELECT 1 FROM issue_templates WHERE id = ?", template.id)) {
			return
		}
		if (any(sql, "SELECT 1 FROM issue_templates LIMIT 1 OFFSET ?", TEMPLATES_A_WORKSPACE - 1)) {
			throw refusal(
				"TooMany",
				`This workspace has ${TEMPLATES_A_WORKSPACE} templates, which is the most it can keep. Remove one first.`,
			)
		}
		const { id, name, ...fields } = template
		sql.run(
			"INSERT INTO issue_templates (id, name, fields, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
			id,
			name,
			JSON.stringify(fields),
			actor.by,
			actor.at,
		)
	},
	/** Removes a template: any member's, since the list is the workspace's. */
	remove: (id: string, actor: Actor): void => {
		personOnly("Template", actor)
		if (!any(sql, "SELECT 1 FROM issue_templates WHERE id = ?", id)) {
			throw refusal("NotFound")
		}
		sql.run("DELETE FROM issue_templates WHERE id = ?", id)
	},
	/** Every template, oldest first. A row that can't be read is left out. */
	of: (): ReadonlyArray<IssueTemplate> =>
		rows(
			sql,
			Row,
			"SELECT id, name, fields, created_by AS createdBy, created_at AS createdAt FROM issue_templates ORDER BY created_at, rowid",
		).flatMap((row) => {
			const fields = decodeFields(row.fields)
			return fields._tag === "Some"
				? [
						{
							id: row.id,
							name: row.name,
							...fields.value,
							createdBy: row.createdBy,
							createdAt: row.createdAt,
						},
					]
				: []
		}),
})
