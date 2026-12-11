import { Schema } from "effect"
import { importKeys } from "./Imports.ts"
import { refusal } from "./Refused.ts"
import { rows, stored, Value } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Change } from "./Values.ts"
import type { Actor } from "./Values.ts"
import type { Line } from "./Notices.ts"

/**
 * What every record type shares: a row in its own table, fields changed one
 * at a time, and one line in `changes` for each change. History, undo, safe
 * retries and purge are written here once, for tasks, projects and whatever
 * comes next.
 *
 * A record's table has at least: id, archived, created_at, updated_at, and
 * one column per field, named as the field.
 */
export interface RecordType {
	/** The type's name in `changes`: "task". */
	readonly name: string
	readonly table: string
	/** The fields a caller may change, each with what it accepts. */
	readonly fields: { readonly [field: string]: Schema.Codec<Value> }
	/** A check that needs other rows (the project exists). Throws Refused. */
	readonly check?: (field: string, value: Value) => void
	/** A check that needs the record as it is (a duplicate's status stays). Throws Refused. */
	readonly checkChange?: (record: Row, field: string, to: Value) => void
	/**
	 * What follows a field's change in the same transaction, unrecorded: the
	 * change's own line is its history, and undoing it runs this again.
	 */
	readonly follow?: (record: Row, field: string, to: Value) => void
	/** Columns only the server sets, through `set`: facts it learned, such as a run's id. */
	readonly facts?: ReadonlyArray<string>
	/**
	 * Who may change a record, such as only its owner. Checked on every
	 * change and undo with the field, and on a purge with "purged". Throws Refused.
	 */
	readonly mayChange?: (record: Row, actor: Actor, field: string) => void
	/**
	 * The records of this type that live on a record of another type, such
	 * as a task's messages: purging that record erases them with it.
	 */
	readonly belongingTo?: (typeName: string, id: string) => ReadonlyArray<string>
	/** Whether anything still points at the record: a purge is refused while it does. */
	readonly hasChildren?: (id: string) => boolean
}

const Row = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null]))
/** A record's row as stored, column by column. */
export type Row = typeof Row.Type

const JsonText = Schema.fromJsonString(Schema.Json)
const ChangeRow = Schema.Struct({
	...Change.fields,
	was: Schema.NullOr(JsonText),
	now: Schema.NullOr(JsonText),
	outside: Schema.fromJsonString(Schema.Boolean),
})
const CHANGE =
	"seq, type, record, field, was, now, by, kind, on_behalf AS for, door, at, undoes, CASE outside WHEN 1 THEN 'true' ELSE 'false' END AS outside FROM changes"
const Touched = Schema.Struct({ type: Schema.String, record: Schema.String })

export const makeRecords = (
	sql: Sql,
	types: ReadonlyArray<RecordType>,
	/** Hears every line of history as it is written, in its transaction: who it concerns hears of it. */
	tell: (line: Line) => void = () => undefined,
) => {
	const typeOf = (name: string): RecordType => {
		const type = types.find((candidate) => candidate.name === name)
		if (type === undefined) {
			throw refusal("NotFound")
		}
		return type
	}
	const existing = (type: RecordType, id: string): Row => {
		const [found] = rows(sql, Row, `SELECT * FROM ${type.table} WHERE id = ?`, id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	const accepted = (type: RecordType, field: string, value: Value) => {
		const schema = field === "archived" ? Schema.Boolean : type.fields[field]
		if (schema === undefined || !Schema.is(schema)(value)) {
			throw refusal("BadInput", `That can't be the ${field} of a ${type.name}.`)
		}
		type.check?.(field, value)
	}
	const record = (
		key: string,
		type: RecordType,
		id: string,
		field: string,
		was: Schema.Json,
		now: Schema.Json,
		actor: Actor,
		undoes: number | null,
	) => {
		sql.run(
			`INSERT INTO changes (key, type, record, field, was, now, by, kind, on_behalf, door, at, undoes, outside)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			key,
			type.name,
			id,
			field,
			JSON.stringify(was),
			JSON.stringify(now),
			actor.by,
			actor.kind,
			actor.for,
			actor.door,
			actor.at,
			undoes,
			actor.outside === true ? 1 : 0,
		)
		tell({ key, type: type.name, record: id, field, was, now, actor })
	}
	/** Checks a change may be made, makes it, and writes its line of history. */
	const change = (
		type: RecordType,
		id: string,
		field: string,
		was: Value,
		to: Value,
		actor: Actor,
		key: string,
		undoes: number | null,
	) => {
		accepted(type, field, to)
		const before = existing(type, id)
		type.mayChange?.(before, actor, field)
		if (before["archived"] === 1 && field !== "archived") {
			throw refusal("Archived")
		}
		if (before[field] !== stored(was)) {
			throw refusal("Changed")
		}
		type.checkChange?.(before, field, to)
		sql.run(
			`UPDATE ${type.table} SET "${field}" = ?, updated_at = ? WHERE id = ?`,
			stored(to),
			actor.at,
			id,
		)
		type.follow?.(before, field, to)
		record(key, type, id, field, was, to, actor, undoes)
	}
	/** Deletes a record's row and what its history lines held. */
	const erase = (from: RecordType, id: string) => {
		sql.run(`DELETE FROM ${from.table} WHERE id = ?`, id)
		sql.run(
			"UPDATE changes SET was = NULL, now = NULL WHERE type = ? AND record = ?",
			from.name,
			id,
		)
	}
	const ranBefore = (key: string) =>
		rows(sql, Touched, "SELECT type, record FROM changes WHERE key = ?", key)[0]

	/**
	 * Puts back what one change changed, as a new change, so an undo can be
	 * undone. Refused if the field has moved on since. A record's creation
	 * is undone by archiving it.
	 */
	const undo = (
		seq: number,
		actor: Actor,
		key: string,
	): { readonly type: string; readonly record: string } =>
		sql.atomically(() => {
			const before = ranBefore(key)
			if (before !== undefined) {
				return before
			}
			const [line] = rows(sql, ChangeRow, `SELECT ${CHANGE} WHERE seq = ?`, seq)
			if (line === undefined) {
				throw refusal("NotFound")
			}
			const type = typeOf(line.type)
			if (line.field === "created") {
				change(type, line.record, "archived", false, true, actor, key, seq)
			} else if (
				(line.field === "archived" || line.field in type.fields) &&
				Schema.is(Value)(line.was) &&
				Schema.is(Value)(line.now) &&
				line.field !== "purged"
			) {
				change(type, line.record, line.field, line.now, line.was, actor, key, seq)
			} else {
				throw refusal("CannotUndo")
			}
			return { type: line.type, record: line.record }
		})

	return {
		/**
		 * Runs a command once. Sent again with the same key (a retry after a
		 * timeout), it does nothing and answers with the record the first one
		 * touched. Everything `work` writes is written together or not at all.
		 */
		once: (key: string, work: () => string): string =>
			sql.atomically(() => ranBefore(key)?.record ?? work()),

		/** The record a command with this key touched, if one ran. */
		ran: ranBefore,

		/** Writes the first line of a record whose row the caller has just inserted. */
		created: (typeName: string, id: string, shown: Schema.Json, actor: Actor, key: string) =>
			record(key, typeOf(typeName), id, "created", null, shown, actor, null),

		/**
		 * Changes one field. `was` is what the caller saw: if the field has
		 * changed since, the edit is refused and nothing is overwritten.
		 * Archiving is a change of the field `archived`, so it is undone the same way.
		 */
		edit: (
			typeName: string,
			id: string,
			field: string,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		) => change(typeOf(typeName), id, field, was, to, actor, key, null),

		/** Puts back one change; see `undo` above. */
		undo,

		/**
		 * The person's own latest change made on a screen since `since` that
		 * nothing has put back, and that is not itself an undo: what Ctrl+Z
		 * puts back. Imported and restored changes, and agents', are never it.
		 */
		lastOwn: (by: string, since: number): Change | undefined =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} AS c
				 WHERE by = ? AND kind = 'person' AND door = 'screen' AND at >= ?
				   AND undoes IS NULL AND field != 'purged'
				   AND NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq)
				 ORDER BY seq DESC LIMIT 1`,
				by,
				since,
			)[0],

		/**
		 * The fields of a record whose words are from outside: the latest
		 * change to each was written by an agent its person doesn't trust.
		 * "created" stands for what the record was made with. A person's later
		 * change to the field, or their undo, takes it over.
		 */
		outside: (typeName: string, id: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ field: Schema.String }),
				`SELECT c.field FROM changes AS c
				 WHERE c.type = ? AND c.record = ? AND c.outside = 1
				   AND c.seq = (SELECT MAX(seq) FROM changes WHERE type = c.type AND record = c.record AND field = c.field)
				 ORDER BY c.seq`,
				typeName,
				id,
			).map((row) => row.field),

		/**
		 * Which of these records hold words from outside: one of their fields'
		 * latest change was written by an untrusted agent. One read for a
		 * whole thread.
		 */
		outsideAmong: (typeName: string, ids: ReadonlyArray<string>): ReadonlySet<string> =>
			new Set(
				rows(
					sql,
					Schema.Struct({ record: Schema.String }),
					`SELECT DISTINCT c.record FROM changes AS c
					 WHERE c.type = ? AND c.record IN (SELECT value FROM json_each(?))
					   AND c.outside = 1 AND c.field != 'archived'
					   AND c.seq = (SELECT MAX(seq) FROM changes WHERE type = c.type AND record = c.record AND field = c.field)`,
					typeName,
					JSON.stringify(ids),
				).map((row) => row.record),
			),

		/** Every change one caller made from a moment until another, in order. */
		madeBy: (by: string, from: number, until: number): ReadonlyArray<Change> =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} WHERE by = ? AND at >= ? AND at < ? ORDER BY seq`,
				by,
				from,
				until,
			),

		/**
		 * The changes one caller made in that time that still stand: nothing
		 * has put them back, and they are not undos themselves. Newest first,
		 * the order to put them back in.
		 */
		standingBy: (by: string, from: number, until: number): ReadonlyArray<Change> =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} AS c
				 WHERE by = ? AND at >= ? AND at < ? AND undoes IS NULL AND field != 'purged'
				   AND NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq)
				 ORDER BY seq DESC`,
				by,
				from,
				until,
			),

		/**
		 * The changes of a group that still stand, the newest first, a
		 * thousand at most: what one caller made through one door in a
		 * window, or what an earlier group undo put back (its key).
		 */
		standingIn: (
			group:
				| {
						readonly by?: string | undefined
						readonly door?: string | undefined
						readonly from: number
						readonly until: number
				  }
				| { readonly undo: string }
				| { readonly import: string },
		): ReadonlyArray<Change> =>
			"import" in group
				? rows(
						sql,
						ChangeRow,
						// a key range, so the unique key index reads it
						`SELECT ${CHANGE} AS c
						 WHERE key >= ?1 AND key < ?2 AND undoes IS NULL AND field != 'purged'
						   AND NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq)
						 ORDER BY seq DESC LIMIT 1000`,
						...importKeys(group.import),
					)
				: "undo" in group
					? rows(
							sql,
							ChangeRow,
							`SELECT ${CHANGE} AS c
						 WHERE substr(key, 1, length(?1) + 1) = ?1 || ':' AND undoes IS NOT NULL
						   AND NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq)
						 ORDER BY seq DESC LIMIT 1000`,
							group.undo,
						)
					: rows(
							sql,
							ChangeRow,
							`SELECT ${CHANGE} AS c
						 WHERE at >= ?1 AND at < ?2 AND (?3 IS NULL OR by = ?3) AND (?4 IS NULL OR door = ?4)
						   AND undoes IS NULL AND field != 'purged'
						   AND NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq)
						 ORDER BY seq DESC LIMIT 1000`,
							group.from,
							group.until,
							group.by ?? null,
							group.door ?? null,
						),

		/**
		 * Records a fact the server learned about a record, such as the run that
		 * started for it: a column no caller edits, and that undo leaves alone.
		 * It is written to history like any change, so screens see it.
		 */
		set: (typeName: string, id: string, field: string, to: Value, actor: Actor, key: string) => {
			const type = typeOf(typeName)
			if (type.facts?.includes(field) !== true) {
				throw refusal("BadInput", `The server does not set the ${field} of a ${type.name}.`)
			}
			const before = existing(type, id)
			sql.run(
				`UPDATE ${type.table} SET "${field}" = ?, updated_at = ? WHERE id = ?`,
				stored(to),
				actor.at,
				id,
			)
			record(key, type, id, field, before[field] ?? null, to, actor, null)
		},

		/** One change, by its number. */
		line: (seq: number): Change | undefined =>
			rows(sql, ChangeRow, `SELECT ${CHANGE} WHERE seq = ?`, seq)[0],

		/**
		 * Changes after a position, oldest first, at most `take`: everywhere, or
		 * one caller's in a window. Without a position, the latest `take`.
		 */
		since: (
			after: number | undefined,
			take: number,
			of?: { readonly by: string; readonly from: number; readonly until: number },
		): ReadonlyArray<Change> => {
			const where = of === undefined ? "" : "AND by = ? AND at >= ? AND at < ?"
			const scope = of === undefined ? [] : [of.by, of.from, of.until]
			return after === undefined
				? rows(
						sql,
						ChangeRow,
						`SELECT * FROM (SELECT ${CHANGE} WHERE 1 = 1 ${where} ORDER BY seq DESC LIMIT ?) ORDER BY seq`,
						...scope,
						take,
					)
				: rows(
						sql,
						ChangeRow,
						`SELECT ${CHANGE} WHERE seq > ? ${where} ORDER BY seq LIMIT ?`,
						after,
						...scope,
						take,
					)
		},

		/** A record's history, oldest first. */
		history: (typeName: string, id: string) =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} WHERE type = ? AND record = ? ORDER BY seq`,
				typeName,
				id,
			),

		/**
		 * Erases an archived record: its row, and what its history lines held.
		 * The lines stay, saying who changed which field and when, with no values.
		 */
		purge: (typeName: string, id: string, actor: Actor, key: string) => {
			const type = typeOf(typeName)
			const before = existing(type, id)
			type.mayChange?.(before, actor, "purged")
			if (before["archived"] !== 1) {
				throw refusal("NotArchived")
			}
			if (type.hasChildren?.(id) === true) {
				throw refusal("HasChildren")
			}
			// what lives on it goes with it: its words stay nowhere
			// found first, erased after: one kind may find its own through another's rows
			// (a file on a message of this task), which must still be there to be found
			const belongings = types.flatMap((other) =>
				(other.belongingTo?.(type.name, id) ?? []).map((belonging) => [other, belonging] as const),
			)
			for (const [other, belonging] of belongings) {
				erase(other, belonging)
			}
			record(key, type, id, "purged", null, null, actor, null)
			erase(type, id)
		},

		/** The last change's number. A screen holding an older one reads again. */
		pulse: (): number =>
			rows(
				sql,
				Schema.Struct({ seq: Schema.NullOr(Schema.Int) }),
				"SELECT MAX(seq) AS seq FROM changes",
			)[0]?.seq ?? 0,
	}
}
export type Records = ReturnType<typeof makeRecords>
