import { Option, Schema } from "effect"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { personOnly } from "./People.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Labels: words an issue carries beside its status and priority, such as "Bug" or "Design", each
// with a colour. The workspace keeps one list of them; an issue holds the ids of its own, and a list
// is filtered and grouped by them. A label is a record like any other: made, renamed, recoloured
// and archived with a line of history, and undone like any.

/**
 * The colours a label may have, by name: the tones a choice is drawn in on every screen, each in
 * its light and dark.
 */
export const LabelColor = Schema.Literals([
	"gray",
	"red",
	"orange",
	"yellow",
	"green",
	"blue",
	"indigo",
	"purple",
])
export type LabelColor = typeof LabelColor.Type

/** LABEL_NAME_MOST: the longest a label's name may be. */
export const LABEL_NAME_MOST = 40
/** LABELS_ON_AN_ISSUE: the most labels one issue carries. */
export const LABELS_ON_AN_ISSUE = 20

export const LabelName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(LABEL_NAME_MOST),
)

const LabelFields = { name: LabelName, color: LabelColor }

export const Label = Schema.Struct({
	id: Id,
	...LabelFields,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
})
export type Label = typeof Label.Type

export const NewLabel = Schema.Struct({
	id: Id,
	name: LabelName,
	/** Gray when left out. */
	color: Schema.optional(LabelColor),
})
export type NewLabel = typeof NewLabel.Type

export const LabelField = Schema.Literals(["name", "color", "archived"])
export type LabelField = typeof LabelField.Type

const readLabelIds = Schema.decodeOption(
	Schema.fromJsonString(
		Schema.Array(Id).check(
			Schema.isMaxLength(LABELS_ON_AN_ISSUE),
			Schema.makeFilter((ids) => ids.every((id, at) => at === 0 || (ids[at - 1] ?? "") < id)),
		),
	),
)

/**
 * An issue's labels as its column holds them and a change of them is written: the ids, as JSON,
 * sorted and each once, so the same set is always the same text and an undo compares like with like.
 */
export const LabelIds = Schema.String.check(
	Schema.makeFilter((text) => Option.isSome(readLabelIds(text))),
)

/** The text an issue's labels are written as: the ids, sorted, each once. */
export const labelIdsText = (ids: ReadonlyArray<string>): string =>
	JSON.stringify([...new Set(ids)].toSorted())

const readIds = Schema.decodeOption(Schema.fromJsonString(Schema.Array(Schema.String)))

/** The ids an issue's labels column holds. */
export const labelIdsOf = (text: string): ReadonlyArray<string> =>
	Option.getOrElse(readIds(text), () => [])

const Row = Schema.Struct({
	id: Id,
	name: Schema.String,
	color: LabelColor,
	archived: Schema.Literals([0, 1]),
	createdAt: Schema.Int,
})
const COLUMNS = "id, name, color, archived, created_at AS createdAt"
const shaped = (row: typeof Row.Type): Label => ({ ...row, archived: row.archived === 1 })

/** Refused when a live label other than `except` has this name, whatever its case: named as it is written. */
const nameIsFree = (sql: Sql, name: string, except: string) => {
	const [there] = rows(
		sql,
		Schema.Struct({ name: Schema.String }),
		"SELECT name FROM labels WHERE lower(name) = lower(?) AND archived = 0 AND id <> ?",
		name,
		except,
	)
	if (there !== undefined) {
		throw refusal(
			"NameTaken",
			`There's already a label named ${there.name}${there.name === name ? "" : " (names ignore case)"}.`,
		)
	}
}

export const labelType = (sql: Sql): RecordType => ({
	name: "label",
	table: "labels",
	fields: LabelFields,
	// two live labels never share a name, whatever its case: a rename, or bringing one back
	checkChange: (label, field, to) => {
		const id = String(label["id"])
		if (field === "name" && typeof to === "string" && label["archived"] === 0) {
			nameIsFree(sql, to, id)
		}
		if (field === "archived" && to === false) {
			nameIsFree(sql, String(label["name"]), id)
		}
	},
	// the workspace's list is kept by its people: a bot makes a label (LabelCreate at the door) and
	// puts labels on issues, but renames, recolours and archives none; it takes back one it made, as
	// an undo of its own change (KIR-1386)
	mayChange: (_, actor, field, undoing) => {
		if (!(undoing === true && field === "archived")) {
			personOnly("Label", actor)
		}
	},
})

export const makeLabels = (sql: Sql, records: Records) => {
	const read = (id: string): Label | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM labels WHERE id = ?`, id)
		return row === undefined ? undefined : shaped(row)
	}
	const existing = (id: string): Label => {
		const label = read(id)
		if (label === undefined) {
			throw refusal("NotFound", "There's no label like that.")
		}
		return label
	}
	return {
		get: read,

		/** The workspace's labels by name; archived ones too when asked. */
		list: (archived = false): ReadonlyArray<Label> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM labels ${archived ? "" : "WHERE archived = 0"} ORDER BY lower(name), id`,
			).map(shaped),

		/** The live label with this name, whatever its case. */
		named: (name: string): Label | undefined => {
			const [row] = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM labels WHERE lower(name) = lower(?) AND archived = 0`,
				name.trim(),
			)
			return row === undefined ? undefined : shaped(row)
		},

		/** Makes a label, a person or a bot for its person (the door); its name is free among the live ones. */
		create: (label: NewLabel, actor: Actor, key: string): Label =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewLabel)(label)) {
						throw refusal(
							"BadInput",
							`A label needs a name of ${LABEL_NAME_MOST} characters at most, and one of the colours.`,
						)
					}
					nameIsFree(sql, label.name, label.id)
					if (read(label.id) !== undefined) {
						throw refusal("IdTaken")
					}
					const color = label.color ?? "gray"
					sql.run(
						"INSERT INTO labels (id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
						label.id,
						label.name,
						color,
						actor.at,
						actor.at,
					)
					records.created("label", label.id, { name: label.name, color }, actor, key)
					return label.id
				}),
			),

		/** Renames or recolours a label, or archives or restores it. Only a person may. */
		edit: (
			id: string,
			field: LabelField,
			was: string | boolean,
			to: string | boolean,
			actor: Actor,
			key: string,
		): Label =>
			existing(
				records.once(key, () => {
					records.edit("label", id, field, was, to, actor, key)
					return id
				}),
			),
	}
}
export type Labels = ReturnType<typeof makeLabels>
