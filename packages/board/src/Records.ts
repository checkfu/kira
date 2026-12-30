import { readable } from "./Channels.ts"
import type { RecordTypeName } from "./Channels.ts"
import { Schema } from "effect"
import { COPIED_OUTSIDE, COPIED_STILL, putBackOutside, withCopied } from "./CopiedWords.ts"
import { batchKeys, importKeys, importOfKey } from "./Imports.ts"
import { refusal } from "./Refused.ts"
import { any, historyOf, rows, stored, Value } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Change, ViaRun } from "./Values.ts"
import type { Actor, ChangeOffered } from "./Values.ts"
import type { Line } from "./Notices.ts"

/** Some lines of history, oldest first, and whether more remain in the requested direction. */
interface Lines {
	readonly lines: ReadonlyArray<Change>
	readonly more: boolean
}

/**
 * What every record type shares: a row in its own table, fields changed one
 * at a time, and one line in `changes` for each change. History, undo, safe
 * retries and purge are written here once, for issues, projects and whatever
 * comes next.
 *
 * A record's table has at least: id, archived, created_at, updated_at, and
 * one column per field, named as the field.
 */
export interface RecordType {
	/** The type's name in `changes`: "issue". Each has a row in HISTORY_IN_A_DIRECT. */
	readonly name: RecordTypeName
	readonly table: string
	/** The column that names a record, where it is not `id`: a bot's row is named by `bot`. */
	readonly key?: string
	/** The fields a caller may change, each with what it accepts. */
	readonly fields: { readonly [field: string]: Schema.Codec<Value> }
	/**
	 * A check that needs other rows (the project exists). Throws Refused. `back` is true when an
	 * undo puts back a value the record held: what was there may have been put away since.
	 */
	readonly check?: (field: string, value: Value, back?: boolean) => void
	/** A check that needs the record as it is (a duplicate's status stays). Throws Refused. */
	readonly checkChange?: (record: Row, field: string, to: Value, back?: boolean) => void
	/**
	 * What follows a field's change in the same transaction, unrecorded: the
	 * change's own line is its history, and undoing it runs this again.
	 */
	readonly follow?: (record: Row, field: string, to: Value, actor: Actor) => void
	/**
	 * A field whose change can still be undone once it has moved on: `over` answers the value
	 * that puts back what one line changed while keeping what came after it (a design's canvas,
	 * part by part) and how many parts it left as they are, or undefined when none of it can be
	 * put back. Without it, such an undo is refused as Changed.
	 */
	readonly undoOver?: {
		readonly field: string
		readonly over: (
			record: Row,
			was: Value,
			now: Value,
			key: string,
		) => { readonly to: Value; readonly left: number } | undefined
	}
	/**
	 * Whether what an undo of a field needs is still kept, for a field whose words or shapes are kept
	 * beside the row (a doc's text, a canvas). `held` is what the column holds now. Undefined for
	 * every other field: that one can go back while it holds what the line set.
	 */
	readonly stillKept?: (
		id: string,
		field: string,
		from: Value,
		to: Value,
		held: Value,
	) => boolean | undefined
	/**
	 * Why no undo may move a field this way, where a person must see what they allow as they allow
	 * it; undefined where one may. It is asked before an undo is offered, and again as it is done.
	 */
	readonly notByUndo?: (field: string, from: Value, to: Value) => string | undefined
	/** Columns only the server sets, through `set`: facts it learned, such as a run's id. */
	readonly facts?: ReadonlyArray<string>
	/** What is written of a record that its row has no column for, through `noted`: no undo puts it back. */
	readonly notes?: ReadonlyArray<string>
	/**
	 * Its records are never put away: they have no such column, or are ended another way (an
	 * approval is revoked, an app disconnected). So no undo takes back that one was made.
	 */
	readonly neverPutAway?: true
	/** What an undo of a record's making does where it is never put away, if anything: the fact that ends it. */
	readonly undoEnds?: { readonly field: string; readonly from: string; readonly to: string }
	/**
	 * Who may change a record, such as only its owner. Checked on every
	 * change and undo with the field, and on a purge with "purged"; `undoing` says the change puts
	 * back one the actor may undo, and `to` is what the field becomes. Throws Refused.
	 */
	readonly mayChange?: (
		record: Row,
		actor: Actor,
		field: string,
		undoing?: boolean,
		to?: Value,
	) => void
	/**
	 * The fields an archived record still takes, besides coming back: a channel's name, so one
	 * whose name a live channel has taken can be renamed and then restored (KIR-1391).
	 */
	readonly archivedTakes?: ReadonlyArray<string>
	/**
	 * The records of this type that live on a record of another type, such
	 * as an issue's messages: purging that record erases them with it.
	 */
	readonly belongingTo?: (typeName: string, id: string) => ReadonlyArray<string>
	/**
	 * Asked of what would go with a purged record, once all else that goes is gone: whether something
	 * that stays still shows it. It then belongs to that, and is not erased.
	 */
	readonly keptByAnother?: (id: string) => boolean
	/** What still points at the record, said as a refusal: a purge is refused while anything does. */
	readonly heldBy?: (id: string) => string | undefined
	/**
	 * A field whose value has parts (a row's cells): a change of it writes the whole value to its
	 * column, while its line holds only the parts that moved, before and after. Undoing a line
	 * puts back all of its parts, through `revert`, the others as they are; when one of its parts
	 * has moved since, the undo is refused as Changed, as an undo of any field is.
	 */
	readonly parts?: {
		readonly field: string
		/**
		 * The value with a line's parts put back, and the parts it puts back as a line of its own;
		 * undefined when one of them has moved since.
		 */
		readonly revert: (
			record: Row,
			was: Value,
			now: Value,
		) => { readonly full: Value; readonly was: Value; readonly now: Value } | undefined
	}
}

const Row = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null]))
/** A record's row as stored, column by column. */
export type Row = typeof Row.Type

const JsonText = Schema.fromJsonString(Schema.Json)
/**
 * What a change made only because another was made has in the key of its line: the other's key,
 * then this, then the other's field. Its line's `along` is that field.
 */
export const TAKEN_ALONG = ":along:"

/**
 * What the line of a row added with others has in its key: the first one's key, which is the
 * command's own, then this and its place. The rows one command added are undone together.
 */
export const ADDED_WITH = ":added-with:"

const GRID = "grid"
export const gridKey = (actor: Actor, key: string) =>
	JSON.stringify([GRID, actor.by, actor.for, key])
// The caller's paste key may itself contain ADDED_WITH. Only the suffix outside the JSON array groups rows.
const gridOf = (key: string | undefined) => {
	if (!key?.startsWith(`["${GRID}","`)) {
		return undefined
	}
	const end = key.lastIndexOf('"]')
	return end === -1 ? undefined : key.slice(0, end + 2)
}

/** The rows one command added, as its history has them: how many, and the lines nothing has undone. */
interface AddedWith {
	readonly all: number
	readonly standing: ReadonlyArray<Change>
}

const ChangeRow = Schema.Struct({
	...Change.fields,
	was: Schema.NullOr(JsonText),
	now: Schema.NullOr(JsonText),
	outside: Schema.fromJsonString(Schema.Boolean),
	run: Schema.NullOr(Schema.fromJsonString(ViaRun)),
})
/** A record, and the run it was made in. */
const MadeInRun = Schema.Struct({ record: Schema.String, run: Schema.fromJsonString(ViaRun) })
/** A line, and whether it still stands. */
const StandingRow = Schema.Struct({ ...ChangeRow.fields, standing: Schema.Int })
/**
 * Whether nothing has put a line of history back, as SQL over the line's table alias. An undo that was
 * itself undone (a redo) puts nothing back, and so on up: a line is undone again only after it stands
 * again, so the newest undo of each line decides, and the line stands when their chain is even.
 */
export const stands = (line: string): string =>
	`(NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = ${line}.seq) OR (
		WITH RECURSIVE undos(seq, n) AS (
			SELECT (SELECT MAX(u.seq) FROM changes AS u WHERE u.undoes = ${line}.seq), 1
			UNION ALL SELECT (SELECT MAX(u.seq) FROM changes AS u WHERE u.undoes = undos.seq), n + 1
			FROM undos WHERE undos.seq IS NOT NULL
		) SELECT MAX(n) % 2 = 0 FROM undos WHERE seq IS NOT NULL))`

// Only taking a row away hides its docs and discussion. A group runs newest first,
// so content put away by that same undo no longer counts when it reaches the row.
// The grid also rejects a stale step after any later archive or restore.
const rowChanged = (undo: "grid" | "group") => `(
	EXISTS (
		SELECT 1 FROM changes AS later
		WHERE later.type = 'row' AND later.record = c.record AND later.seq > c.seq
		AND (${undo === "grid" ? "later.field = 'archived' OR " : ""}(later.undoes IS NULL AND ${stands("later")}))
	) OR ((c.field = 'created' OR c.now = 'false') AND (
		EXISTS (SELECT 1 FROM docs WHERE home = 'row:' || c.record AND archived = 0)
		OR EXISTS (SELECT 1 FROM messages WHERE home_type = 'row' AND home = c.record
			AND archived = 0 AND placeholder = 0)
	))
)`

const CHANGE = `seq, type, record, field, was, now, by, kind, on_behalf AS for, door, at, undoes, CASE WHEN outside = 1 OR (field = 'created' AND json_array_length(now, '$.${COPIED_OUTSIDE}') > 0) THEN 'true' ELSE 'false' END AS outside, CASE WHEN instr(key, '${TAKEN_ALONG}') > 0 THEN substr(key, instr(key, '${TAKEN_ALONG}') + ${TAKEN_ALONG.length}) END AS along, (SELECT json_object('id', made.id, 'number', made.number, 'automation', made.automation, 'title', automations.title) FROM automation_runs AS made JOIN automations ON automations.id = made.automation WHERE made.id = via_run) AS run FROM changes`
const DoorReceipt = Schema.Struct({
	person: Schema.String,
	command: Schema.String,
	target: Schema.String,
})
const Touched = Schema.Struct({ type: Schema.String, record: Schema.String })
/** A field's latest line, as `amend` weighs it. */
const Amendable = Schema.Struct({
	seq: Schema.Int,
	key: Schema.String,
	was: Schema.NullOr(Schema.String),
	by: Schema.String,
	for: Schema.NullOr(Schema.String),
	door: Schema.String,
	at: Schema.Int,
	outside: Schema.Int,
	run: Schema.NullOr(Schema.String),
	/** it is an undo, or something has undone it */
	settled: Schema.Int,
})

/**
 * What a record type may say of itself. Never who may see its records: every member reads every
 * record, and what is a person's own (their notices, their views) lives outside history. A type
 * that says more is refused when the board is made (Boundaries.test.ts plants one).
 */
const RECORD_TYPE_SAYS: ReadonlySet<string> = new Set([
	"name",
	"table",
	"key",
	"fields",
	"check",
	"checkChange",
	"follow",
	"undoOver",
	"stillKept",
	"notByUndo",
	"facts",
	"notes",
	"neverPutAway",
	"undoEnds",
	"mayChange",
	"archivedTakes",
	"belongingTo",
	"keptByAnother",
	"heldBy",
	"parts",
] satisfies ReadonlyArray<keyof RecordType>)

/**
 * What a file posted with a message has in the key of its line: its message's own key, then this,
 * then its place among the message's files. `lastOwn` reads it back to tell such a line from a
 * file attached by itself.
 */
export const postedWith = ":file:"

/** The one thing an undo asked for inside it keeps to. */
export interface Inside {
	readonly type: "doc" | "table" | "row"
	readonly id: string
}

const Present = Schema.Struct({ id: Schema.String })

/** The column that names a type's records. */
const keyOf = (type: RecordType): string => type.key ?? "id"

const AtRow = Schema.Struct({ at: Schema.NullOr(Schema.Int) })
const SeqRow = Schema.Struct({ seq: Schema.Int })
/** What a record's column holds now. */
const HeldRow = Schema.Struct({
	id: Schema.String,
	value: Schema.Union([Schema.String, Schema.Finite, Schema.Null]),
})
const FieldRow = Schema.Struct({ field: Schema.String })
const rowKeys = "(key = ? OR (key >= ? AND key < ?)) AND type = 'row'"
const rowRange = (key: string) =>
	[key, `${key}${ADDED_WITH}`, `${key}${ADDED_WITH.slice(0, -1)};`] as const
const CreatedRow = Schema.Struct({ record: Schema.String, now: Schema.NullOr(JsonText) })
const RecordRow = Schema.Struct({ record: Schema.String })
const KeyRow = Schema.Struct({ key: Schema.String })
const SeqUndoneRow = Schema.Struct({ seq: Schema.Int, undone: Schema.Int })
/** What an undo of a line does: the field it moves, and from what to what. */
interface WayBack {
	readonly field: string
	readonly from: Value
	readonly to: Value
}
const PulseRow = Schema.Struct({ pulse: Schema.Int })

/** Whose lines, of which time: one bot's, and where it acts for many people only those `for` one, or for nobody. */
export interface ChangesOf {
	readonly by: string
	readonly from: number
	readonly until: number
	readonly for?: string
}

export const makeRecords = (
	sql: Sql,
	types: ReadonlyArray<RecordType>,
	/** Hears every line of history as it is written, in its transaction: who it concerns hears of it. */
	tell: (line: Line) => void = () => undefined,
) => {
	for (const type of types) {
		const more = Object.keys(type).filter((key) => !RECORD_TYPE_SAYS.has(key))
		if (more.length > 0) {
			throw new Error(
				`The ${type.name} type says ${more.join(", ")}: a type never says who sees it.`,
			)
		}
	}
	const typeOf = (name: string): RecordType => {
		const type = types.find((candidate) => candidate.name === name)
		if (type === undefined) {
			throw refusal("NotFound")
		}
		return type
	}
	const existing = (type: RecordType, id: string): Row => {
		const [found] = rows(sql, Row, `SELECT * FROM ${type.table} WHERE ${keyOf(type)} = ?`, id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	/** What a field takes; nothing for one the type does not have, "constructor" among them. */
	const schemaOf = (type: RecordType, field: string) =>
		field === "archived"
			? Schema.Boolean
			: Object.hasOwn(type.fields, field)
				? type.fields[field]
				: undefined
	const accepted = (type: RecordType, field: string, value: Value, back = false) => {
		const ends = back && type.undoEnds?.field === field ? type.undoEnds : undefined
		const schema = ends === undefined ? schemaOf(type, field) : Schema.Literal(ends.to)
		if (schema === undefined || !Schema.is(schema)(value)) {
			throw refusal("BadInput", `That can't be the ${field} of a ${type.name}.`)
		}
		type.check?.(field, value, back)
	}
	/** `putBack` is the change whose `was` this line brings back, if it does: its mark comes with it. */
	const record = (
		key: string,
		type: RecordType,
		id: string,
		field: string,
		was: Schema.Json,
		now: Schema.Json,
		actor: Actor,
		undoes: number | null,
		putBack: number | null = undoes,
	) => {
		const parts = type.parts?.field === field
		const outside =
			actor.outside === true ||
			(putBack !== null &&
				putBackOutside(sql, type.name, id, field, putBack, JSON.stringify(now), parts))
		sql.run(
			`INSERT INTO changes (key, type, record, field, was, now, by, kind, on_behalf, door, at, undoes, outside, via_run)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
			outside ? 1 : 0,
			actor.run ?? null,
		)
		tell({
			key,
			type: type.name,
			record: id,
			field,
			was,
			now,
			actor,
			...(undoes === null ? {} : { undoes }),
		})
	}
	interface ChangeWays {
		/** the change whose `was` this one brings back, if it does */
		readonly putBack?: number | null
		/** the caller has done already what follows the field (`RecordType.follow`) */
		readonly followed?: boolean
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
		{ putBack = undoes, followed = false }: ChangeWays = {},
	) => {
		accepted(type, field, to, undoes !== null)
		const before = existing(type, id)
		type.mayChange?.(before, actor, field, undoes !== null, to)
		if (before["archived"] === 1 && field !== "archived" && !type.archivedTakes?.includes(field)) {
			throw refusal("Archived")
		}
		if (before[field] !== stored(was)) {
			throw refusal("Changed")
		}
		const no = undoes === null ? undefined : type.notByUndo?.(field, was, to)
		if (no !== undefined) {
			throw refusal("NotAllowedHere", no)
		}
		// a set to what is there changes nothing: no line, nothing that waits for a change starts
		if (undoes === null && putBack === null && before[field] === stored(to)) {
			return
		}
		type.checkChange?.(before, field, to, undoes !== null)
		sql.run(
			`UPDATE ${type.table} SET "${field}" = ?, updated_at = ? WHERE ${keyOf(type)} = ?`,
			stored(to),
			actor.at,
			id,
		)
		if (!followed) {
			type.follow?.(before, field, to, actor)
		}
		record(key, type, id, field, was, to, actor, undoes, putBack)
	}
	/**
	 * Changes a field with parts (see `RecordType.parts`): the column takes `full`, and the line
	 * holds only `was` and `now`, the parts that moved. The caller has checked each part was as
	 * its caller saw it.
	 */
	const changeParts = (
		type: RecordType,
		id: string,
		field: string,
		full: Value,
		was: Value,
		now: Value,
		actor: Actor,
		key: string,
		undoes: number | null,
	) => {
		if (type.parts?.field !== field) {
			throw refusal("BadInput", `The ${field} of a ${type.name} has no parts.`)
		}
		accepted(type, field, full)
		const before = existing(type, id)
		type.mayChange?.(before, actor, field, undoes !== null, full)
		if (before["archived"] === 1) {
			throw refusal("Archived")
		}
		type.checkChange?.(before, field, full)
		sql.run(
			`UPDATE ${type.table} SET "${field}" = ?, updated_at = ? WHERE ${keyOf(type)} = ?`,
			stored(full),
			actor.at,
			id,
		)
		type.follow?.(before, field, full, actor)
		record(key, type, id, field, was, now, actor, undoes)
	}
	/** Deletes a record's row and what its history lines held. */
	const erase = (from: RecordType, id: string) => {
		sql.run(`DELETE FROM ${from.table} WHERE ${keyOf(from)} = ?`, id)
		sql.run("DELETE FROM amended WHERE type = ? AND record = ?", from.name, id)
		sql.run(
			"UPDATE changes SET was = NULL, now = NULL WHERE type = ? AND record = ?",
			from.name,
			id,
		)
	}
	/** The record a key touched: by its line, or by a line a later amend replaced. */
	const ranBefore = (key: string) =>
		rows(sql, Touched, "SELECT type, record FROM changes WHERE key = ?", key)[0] ??
		rows(sql, Touched, "SELECT type, record FROM amended WHERE key = ?", key)[0]

	/**
	 * Changes a field as `change` does, but folds the change into the field's
	 * latest line when that line is the same caller's and at most `window`
	 * old: the line is replaced by one from what the field was before it to
	 * `to`, so a run of saves is one line of history and one undo.
	 *
	 * This is the only place a line of history is deleted. What it keeps:
	 * - only the field's latest line is replaced, and only the same caller's:
	 *   same actor, same person behind it, same door, same outside mark, same automation run;
	 * - never an undo, and never a line something has undone;
	 * - the replaced line's key still answers when sent again (`ranBefore`),
	 *   until the field's next line that is not an amend;
	 * - a run that ends where it began leaves no line, and its key answers too.
	 *
	 * `from` says what the window is counted from: the line's last change ("last", so a run
	 * goes on as long as its saves keep coming), or when its run began ("began", so a run is
	 * at most `window` long and writing on begins another). A "began" line keeps the time its
	 * run began; the record still says it changed now.
	 *
	 * `followed` says the caller has done already what follows the field (`RecordType.follow`).
	 *
	 * Answers with the key of the line it replaced, if it replaced one.
	 */
	const amend = (
		type: RecordType,
		id: string,
		field: string,
		was: Value,
		to: Value,
		actor: Actor,
		key: string,
		window: number,
		from: "last" | "began" = "last",
		followed = false,
	): string | null => {
		const [last] = rows(
			sql,
			Amendable,
			`SELECT c.seq, c.key, c.was, c.by, c.on_behalf AS "for", c.door, c.at, c.outside, c.via_run AS run,
				c.undoes IS NOT NULL OR EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq) AS settled
			FROM changes AS c WHERE c.type = ? AND c.record = ? AND c.field = ? ORDER BY c.seq DESC LIMIT 1`,
			type.name,
			id,
			field,
		)
		const began =
			last === undefined || last.was === null
				? undefined
				: Schema.decodeOption(Schema.fromJsonString(Value))(last.was)
		// A bot's turn is one line: one its person starts after (a message, a new chat, a task or
		// watch that wakes it) begins another, so an undo takes back that turn and no other. A
		// turn moves its chat's updated_at; an agent with no chat here keeps the window alone.
		const turn =
			actor.kind === "agent" && actor.for !== null
				? (rows(
						sql,
						AtRow,
						"SELECT MAX(updated_at) AS at FROM code_sessions WHERE bot = ? AND owner = ?",
						actor.by,
						actor.for,
					)[0]?.at ?? null)
				: null
		if (
			last === undefined ||
			began === undefined ||
			began._tag !== "Some" ||
			last.settled === 1 ||
			last.by !== actor.by ||
			last.for !== actor.for ||
			last.door !== actor.door ||
			last.outside !== (actor.outside === true ? 1 : 0) ||
			last.run !== (actor.run ?? null) ||
			actor.at < last.at ||
			actor.at - last.at > window ||
			(turn !== null && last.at < turn)
		) {
			// a new run: the keys of the last one need answering no longer
			sql.run(
				"DELETE FROM amended WHERE type = ? AND record = ? AND field = ?",
				type.name,
				id,
				field,
			)
			change(type, id, field, was, to, actor, key, null, { followed })
			return null
		}
		accepted(type, field, to)
		const before = existing(type, id)
		type.mayChange?.(before, actor, field, false, to)
		if (before["archived"] === 1 && field !== "archived" && !type.archivedTakes?.includes(field)) {
			throw refusal("Archived")
		}
		if (before[field] !== stored(was)) {
			throw refusal("Changed")
		}
		const remember = (replaced: string) =>
			sql.run(
				"INSERT OR IGNORE INTO amended (key, type, record, field) VALUES (?, ?, ?, ?)",
				replaced,
				type.name,
				id,
				field,
			)
		remember(last.key)
		sql.run("DELETE FROM changes WHERE seq = ?", last.seq)
		sql.run(
			`UPDATE ${type.table} SET "${field}" = ? WHERE ${keyOf(type)} = ?`,
			stored(began.value),
			id,
		)
		if (stored(began.value) === stored(to)) {
			// back where the run began: nothing changed after all, and no line says it did
			type.checkChange?.(before, field, to)
			sql.run(`UPDATE ${type.table} SET updated_at = ? WHERE ${keyOf(type)} = ?`, actor.at, id)
			if (!followed) {
				type.follow?.(before, field, to, actor)
			}
			remember(key)
		} else if (from === "began") {
			// the line says when its run began, and the record when it changed
			change(type, id, field, began.value, to, { ...actor, at: last.at }, key, null, { followed })
			sql.run(`UPDATE ${type.table} SET updated_at = ? WHERE ${keyOf(type)} = ?`, actor.at, id)
		} else {
			change(type, id, field, began.value, to, actor, key, null, { followed })
		}
		return last.key
	}

	/**
	 * What an undo of a line does. A record's creation is undone by putting the record away, or by
	 * what its type says ends it, and a field its type keeps goes back to what it was. Undefined for
	 * a line no undo puts back, whatever has happened since: a fact, something kept beside the row,
	 * or the making of a record that is never put away and that no undo ends. The undo itself, what is
	 * offered to be undone and what is counted as standing all ask here.
	 */
	const wayBack = (line: Change): WayBack | undefined => {
		const type = types.find((candidate) => candidate.name === line.type)
		if (type === undefined || line.field === "purged") {
			return undefined
		}
		if (line.field === "created") {
			return type.neverPutAway === true
				? type.undoEnds
				: { field: "archived", from: false, to: true }
		}
		const kept =
			line.field === "archived"
				? type.neverPutAway !== true
				: type.parts?.field === line.field || Object.hasOwn(type.fields, line.field)
		return kept && Schema.is(Value)(line.was) && Schema.is(Value)(line.now)
			? { field: line.field, from: line.now, to: line.was }
			: undefined
	}
	/** Whether an undo can put a line back. An erased record's lines hold nothing, and none can. */
	const canPutBack = (line: Change): boolean =>
		wayBack(line) !== undefined && !(line.was === null && line.now === null)

	/**
	 * Lines, each with whether an undo of it is offered: one can put it back, nothing has already,
	 * its record is not put away, and what it set is still there. Who may do it, and what else has to
	 * hold (a name still free), the undo says when it is asked.
	 */
	const withUndo = <Line extends Change>(
		lines: ReadonlyArray<Line>,
	): ReadonlyArray<Line & Pick<ChangeOffered, "undo">> => {
		const able = lines.filter(canPutBack)
		const standing = new Set(
			rows(
				sql,
				SeqRow,
				`SELECT seq FROM changes AS c WHERE seq IN (SELECT value FROM json_each(?)) AND ${stands("c")}`,
				JSON.stringify(able.map((line) => line.seq)),
			).map((row) => row.seq),
		)
		const asks = able.flatMap((line) => {
			const way = standing.has(line.seq) ? wayBack(line) : undefined
			return way === undefined ? [] : [{ line, way, type: typeOf(line.type) }]
		})
		const offered = new Set<number>()
		// one read for each field of each type, however many lines there are
		for (const group of Map.groupBy(
			asks,
			({ type, way }) => `${type.name}:${way.field}`,
		).values()) {
			const [first] = group
			if (first === undefined) {
				continue
			}
			const { type } = first
			const { field } = first.way
			const whilePutAway =
				type.neverPutAway === true ||
				field === "archived" ||
				type.archivedTakes?.includes(field) === true
			const now = new Map(
				rows(
					sql,
					HeldRow,
					`SELECT ${keyOf(type)} AS id, "${field}" AS value FROM ${type.table}
					WHERE ${keyOf(type)} IN (SELECT value FROM json_each(?))${whilePutAway ? "" : " AND archived = 0"}`,
					JSON.stringify(group.map(({ line }) => line.record)),
				).map((row) => [row.id, row.value]),
			)
			for (const { line, way } of group) {
				const held = now.get(line.record)
				const stillThere =
					held !== undefined &&
					(type.stillKept?.(line.record, field, way.from, way.to, held) ??
						(type.undoOver?.field === field ||
							(type.parts?.field === field
								? type.parts.revert({ [field]: held }, way.to, way.from) !== undefined
								: held === stored(way.from))))
				if (stillThere && type.notByUndo?.(field, way.from, way.to) === undefined) {
					offered.add(line.seq)
				}
			}
		}
		return lines.map((line) => ({ ...line, undo: offered.has(line.seq) }))
	}

	const lineToUndo = (seq: number, actor: Actor) => {
		const [line] = rows(
			sql,
			StandingRow,
			`SELECT ${stands("c")} AS standing, ${CHANGE} AS c WHERE c.seq = ?`,
			seq,
		)
		if (line === undefined) {
			throw refusal("NotFound")
		}
		const way = wayBack(line)
		if (way === undefined) {
			throw refusal("CannotUndo")
		}
		const type = typeOf(line.type)
		if (line.standing === 0) {
			// A missing record or a refusal of who may change it still takes precedence.
			const record = existing(type, line.record)
			type.mayChange?.(record, actor, way.field, true, way.to)
			throw refusal("Changed", "That has been undone already.")
		}
		return { line, type, way }
	}

	/**
	 * Puts back what one change changed, as a new change, so an undo can be
	 * undone. Refused if the field has moved on since. A record's creation
	 * is undone by archiving it.
	 */
	const undo = (
		seq: number,
		actor: Actor,
		key: string,
	): { readonly type: string; readonly record: string; readonly left?: number } =>
		sql.atomically(() => {
			const before = ranBefore(key)
			if (before !== undefined) {
				return before
			}
			const { line, type, way } = lineToUndo(seq, actor)
			let left = 0
			const { field, from, to } = way
			const record = existing(type, line.record)
			const current = record[field]
			if (type.parts?.field === field) {
				const back = type.parts.revert(record, to, from)
				if (back === undefined) {
					throw refusal("Changed")
				}
				changeParts(type, line.record, field, back.full, back.was, back.now, actor, key, seq)
			} else if (
				type.undoOver?.field === field &&
				current !== undefined &&
				current !== stored(from)
			) {
				// moved on since: put back what this line changed, keeping what came after
				const over = type.undoOver.over(record, to, from, key)
				if (over === undefined) {
					throw refusal("Changed")
				}
				change(type, line.record, field, current, over.to, actor, key, seq)
				left = over.left
			} else {
				change(type, line.record, field, from, to, actor, key, seq)
			}
			// what was left as it is, because someone changed it since, is said: never taken quietly
			return left > 0
				? { type: line.type, record: line.record, left }
				: { type: line.type, record: line.record }
		})

	/**
	 * The lines of one type, or of any, a command wrote under one key, `key` and `key:added-with:n`:
	 * one alone when it wrote one. `standing` are those nothing has undone, newest first.
	 */
	const madeWith = (type: string | null, key: string | undefined): AddedWith => {
		const first = gridOf(key) ?? key?.split(ADDED_WITH)[0]
		if (first === undefined) {
			return { all: 0, standing: [] }
		}
		const found = rows(
			sql,
			SeqUndoneRow,
			// a key range, so the unique key index reads it
			`SELECT seq, NOT ${stands("c")} AS undone
			FROM changes AS c WHERE (key = ?1 OR (key >= ?2 AND key < ?3))
				AND (?4 IS NULL OR type = ?4) ORDER BY seq DESC`,
			first,
			`${first}${ADDED_WITH}`,
			`${first}${ADDED_WITH.slice(0, -1)};`,
			type,
		)
		return {
			all: found.length,
			standing: found.flatMap((each) =>
				each.undone === 1 ? [] : rows(sql, ChangeRow, `SELECT ${CHANGE} WHERE seq = ?`, each.seq),
			),
		}
	}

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
		doorReceipt: (key: string) =>
			rows(
				sql,
				DoorReceipt,
				"SELECT person, command, target FROM door_unchanged WHERE key = ?",
				key,
			)[0],
		noteDoorResult: <A>(
			key: string,
			person: string,
			command: string,
			target: string,
			work: () => A,
		): A =>
			sql.atomically(() => {
				const answer = work()
				// A design revision alone cannot distinguish two proposed edits under one key.
				if (command === "DesignChange" || ranBefore(key) === undefined) {
					sql.run(
						"INSERT INTO door_unchanged(key, person, command, target) VALUES (?, ?, ?, ?)",
						key,
						person,
						command,
						target,
					)
				}
				return answer
			}),

		/** The place in history of its newest line, and of every one before it; 0 for none. */
		lastLine: (): number =>
			rows(sql, SeqRow, "SELECT COALESCE(MAX(seq), 0) AS seq FROM changes")[0]?.seq ?? 0,

		/**
		 * Writes the first line of a record whose row the caller has just inserted. `copied` names
		 * the fields whose words were copied from outside (see CopiedWords.ts); "created" among
		 * them marks the whole line, as if an untrusted writer had filed it.
		 */
		created: (
			typeName: string,
			id: string,
			shown: { readonly [field: string]: Schema.Json },
			actor: Actor,
			key: string,
			copied: ReadonlyArray<string> = [],
		) =>
			record(
				key,
				typeOf(typeName),
				id,
				"created",
				null,
				withCopied(shown, copied),
				copied.includes("created") ? { ...actor, outside: true } : actor,
				null,
			),

		/**
		 * Writes the line of a change a record holds beside its own row, such as who was in a
		 * channel when channels could be private: the caller has made the change in its own
		 * table, in this transaction. No column of the record moves, and no undo puts it back.
		 */
		noted: (
			typeName: string,
			id: string,
			field: string,
			was: Schema.Json,
			now: Schema.Json,
			actor: Actor,
			key: string,
		) => {
			const type = typeOf(typeName)
			if (type.notes?.includes(field) !== true) {
				throw new Error(`The ${type.name} type has no ${field} among what is noted of it.`)
			}
			existing(type, id)
			record(key, type, id, field, was, now, actor, null)
		},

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

		/**
		 * Sets a field back to what it was before the change `seq`, as a change of its own and no
		 * undo of one: going back to an earlier version. The words keep the mark they had then.
		 */
		setBack: (
			typeName: string,
			id: string,
			field: string,
			was: Value,
			to: Value,
			seq: number,
			actor: Actor,
			key: string,
		) => change(typeOf(typeName), id, field, was, to, actor, key, null, { putBack: seq }),

		/**
		 * Sets a field to a value it had before, as `setBack` does, for a caller that knows the value
		 * and not the change it was replaced by: the newest that did. One it never had is an edit.
		 */
		bringBack: (
			typeName: string,
			id: string,
			field: string,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		) => {
			const [left] = rows(
				sql,
				SeqRow,
				"SELECT seq FROM changes WHERE type = ? AND record = ? AND field = ? AND was = ? ORDER BY seq DESC LIMIT 1",
				typeName,
				id,
				field,
				JSON.stringify(to),
			)
			change(typeOf(typeName), id, field, was, to, actor, key, null, { putBack: left?.seq ?? null })
		},

		/** Changes some parts of a field with parts; see `changeParts` above. */
		editParts: (
			typeName: string,
			id: string,
			field: string,
			full: Value,
			was: Value,
			now: Value,
			actor: Actor,
			key: string,
		) => changeParts(typeOf(typeName), id, field, full, was, now, actor, key, null),

		/** Changes one field, folding it into the caller's own latest line of it; see `amend` above. */
		amend: (
			typeName: string,
			id: string,
			field: string,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
			window: number,
			from: "last" | "began" = "last",
			followed = false,
		) => amend(typeOf(typeName), id, field, was, to, actor, key, window, from, followed),

		/** Puts back one change; see `undo` above. */
		undo,

		/** Whether an undo can put a line back at all: see `canPutBack` above. */
		canPutBack,

		/** Lines, each with whether an undo of it is offered: see `withUndo` above. */
		withUndo,

		/**
		 * Undoes a line in part: the field goes from what it is to `to`, as a line that says
		 * which one it undoes. For a field whose value has parts (a doc's body), where what
		 * the line did is put back part by part and the rest is left as it is.
		 */
		undoneTo: (seq: number, was: Value, to: Value, actor: Actor, key: string) => {
			const { line, type } = lineToUndo(seq, actor)
			change(type, line.record, line.field, was, to, actor, key, seq)
		},

		/**
		 * The person's own latest change made on a screen since `since` that
		 * nothing has put back, and that is not itself an undo: what Ctrl+Z
		 * puts back. Imported and restored changes, and bots', are never it.
		 *
		 * A file that was posted with a message is not a change of its own here: the message is.
		 * Putting the message back takes its files out of sight with it, and putting it back again
		 * returns them; taken one file at a press, the first press left the message standing with a
		 * file gone. Such a file's line is known by its key (`postedWith`).
		 *
		 * A doc's typing is one line a sitting, dated when the sitting began: while it is the doc's
		 * latest, typing since `since` makes it count, though the sitting began before.
		 *
		 * With `inside`, only a change to that record counts, and not its making or its restoring:
		 * undo inside a design never takes the design itself away, and does bring it back when its
		 * person has just archived it there. Inside a table a change to any
		 * of its rows counts too, their making and archiving with it, but not the first column it
		 * was given: a table is made with one, by a call of its own. A message on the record counts
		 * too, its posting and resolving with it: the comments are on its page.
		 */
		lastOwn: (by: string, since: number, inside?: Inside): Change | undefined =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} AS c
				 WHERE by = ? AND kind = 'person' AND door = 'screen'
				   AND (at >= ? OR (
				     c.type = 'doc' AND c.field = 'body'
				     AND c.seq = (
				       SELECT MAX(l.seq) FROM changes AS l
				       WHERE l.type = 'doc' AND l.record = c.record AND l.field = 'body'
				     )
				     AND EXISTS (SELECT 1 FROM docs AS d WHERE d.id = c.record AND d.updated_at >= ?)
				   ))
				   AND undoes IS NULL AND field != 'purged'
				   AND (? IS NULL OR (
				     c.type = ? AND c.record = ? AND c.field != 'created'
				     AND NOT (c.field = 'archived' AND (c.now = 'false' OR EXISTS (
				       SELECT 1 FROM changes AS l
				       WHERE l.type = c.type AND l.record = c.record AND l.field = c.field AND l.seq > c.seq
				     )))
				     AND NOT (c.type = 'table' AND c.field = 'fields' AND c.seq = (
				       SELECT MIN(f.seq) FROM changes AS f
				       WHERE f.type = c.type AND f.record = c.record AND f.field = c.field
				     ))
				   ) OR (
				     ? = 'table' AND c.type = 'row' AND EXISTS (
				       SELECT 1 FROM data_rows AS r WHERE r.id = c.record AND r.table_id = ?
				     )
				   ) OR (
				     c.type = 'message' AND EXISTS (
				       SELECT 1 FROM messages AS m WHERE m.id = c.record AND m.home_type = ? AND m.home = ?
				     )
				   ))
				   AND ${stands("c")}
				   AND NOT (
				     c.type = 'file' AND c.field = 'created' AND instr(c.key, ?) > 0
				     AND EXISTS (
				       SELECT 1 FROM changes AS m
				       WHERE m.key = substr(c.key, 1, instr(c.key, ?) - 1)
				         AND m.type = 'message' AND m.field = 'created'
				     )
				   )
				 ORDER BY seq DESC LIMIT 1`,
				by,
				since,
				since,
				inside?.type ?? null,
				inside?.type ?? null,
				inside?.id ?? null,
				inside?.type ?? null,
				inside?.id ?? null,
				inside?.type ?? null,
				inside?.id ?? null,
				postedWith,
				postedWith,
			)[0],

		/**
		 * The fields of a record whose words are from outside: the latest
		 * change to each was written by a bot its person doesn't trust.
		 * "created" stands for what the record was made with. A person's later
		 * change to the field, or their undo, takes it over.
		 */
		outside: (typeName: string, id: string): ReadonlyArray<string> =>
			historyOf(sql, [typeName], () =>
				rows(
					sql,
					FieldRow,
					`SELECT c.field AS field, c.seq AS seq FROM changes AS c
				 WHERE c.type = ? AND c.record = ? AND c.outside = 1
				   AND c.seq = (SELECT MAX(seq) FROM changes WHERE type = c.type AND record = c.record AND field = c.field)
				 UNION ALL SELECT w.value AS field, c.seq AS seq ${COPIED_STILL} AND c.type = ? AND c.record = ?
				 ORDER BY seq`,
					typeName,
					id,
					typeName,
					id,
				).map((row) => row.field),
			),

		/**
		 * The automation run each of these records was made in, for those a run made: what its
		 * "created" line names (KIR-1388). One read for a whole thread.
		 */
		madeInRuns: (typeName: string, ids: ReadonlyArray<string>): ReadonlyMap<string, ViaRun> =>
			historyOf(
				sql,
				[typeName],
				() =>
					new Map(
						rows(
							sql,
							MadeInRun,
							`SELECT c.record, json_object('id', made.id, 'number', made.number, 'automation', made.automation, 'title', automations.title) AS run
					 FROM changes AS c
					 JOIN automation_runs AS made ON made.id = c.via_run
					 JOIN automations ON automations.id = made.automation
					 WHERE c.type = ? AND c.field = 'created' AND c.record IN (SELECT value FROM json_each(?))`,
							typeName,
							JSON.stringify(ids),
						).map((row) => [row.record, row.run]),
					),
			),

		/**
		 * Which of these records hold words from outside: one of their fields'
		 * latest change was written by an untrusted bot. One read for a
		 * whole thread.
		 */
		outsideAmong: (typeName: string, ids: ReadonlyArray<string>): ReadonlySet<string> =>
			historyOf(
				sql,
				[typeName],
				() =>
					new Set(
						rows(
							sql,
							RecordRow,
							`SELECT DISTINCT c.record FROM changes AS c
					 WHERE c.type = ? AND c.record IN (SELECT value FROM json_each(?))
					   AND c.outside = 1 AND c.field != 'archived'
					   AND c.seq = (SELECT MAX(seq) FROM changes WHERE type = c.type AND record = c.record AND field = c.field)
					 UNION SELECT c.record AS record ${COPIED_STILL}
					   AND c.type = ? AND c.record IN (SELECT value FROM json_each(?))`,
							typeName,
							JSON.stringify(ids),
							typeName,
							JSON.stringify(ids),
						).map((row) => row.record),
					),
			),

		/**
		 * The latest changes one caller made from a moment until another, newest first, each with
		 * whether it still stands. Only those `reader` may read.
		 */
		latestBy: (
			by: string,
			from: number,
			until: number,
			reader: string,
			take: number,
		): ReadonlyArray<Change & { readonly standing: boolean }> =>
			rows(
				sql,
				StandingRow,
				`SELECT undoes IS NULL AND field != 'purged' AND ${stands("changes")} AS standing, ${CHANGE}
				 WHERE by = ? AND at >= ? AND at < ? AND ${readable.change()}
				 ORDER BY at DESC, seq DESC LIMIT ?`,
				by,
				from,
				until,
				reader,
				take,
			).map((line) => ({ ...line, standing: line.standing === 1 && canPutBack(line) })),

		/**
		 * The changes one caller made in that time that still stand: nothing has put them back, and
		 * they are not undos themselves. Newest first, the order to put them back in. Only what its own
		 * calls changed: an automation's run that runs as it changes things as the run, which its run
		 * page undoes.
		 */
		standingCalledBy: (by: string, from: number, until: number): ReadonlyArray<Change> =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} AS c
				 WHERE by = ? AND at >= ? AND at < ? AND undoes IS NULL AND field != 'purged' AND via_run IS NULL
				   AND ${stands("c")}
				 ORDER BY seq DESC`,
				by,
				from,
				until,
			).filter(canPutBack),

		/** Whether an automation's run made this line, whoever it ran as. */
		madeByRun: (seq: number): boolean =>
			any(sql, "SELECT 1 FROM changes WHERE seq = ? AND via_run IS NOT NULL", seq),

		/**
		 * The changes of a group that still stand, the newest first: what one caller made through one door in a
		 * window, what an automation's run made, or what an earlier group undo put back (its key).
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
				| { readonly import: string; readonly batch?: number | undefined }
				| { readonly run: string },
		): ReadonlyArray<Change> =>
			("run" in group
				? rows(
						sql,
						ChangeRow,
						`SELECT ${CHANGE} AS c
						 WHERE via_run = ? AND undoes IS NULL AND field != 'purged'
						   AND ${stands("c")}
						 ORDER BY seq DESC`,
						group.run,
					)
				: "import" in group
					? rows(
							sql,
							ChangeRow,
							// a key range, so the unique key index reads it
							`SELECT ${CHANGE} AS c
						 WHERE key >= ?1 AND key < ?2 AND undoes IS NULL AND field != 'purged'
						   AND ${stands("c")}
						 ORDER BY seq DESC`,
							...(group.batch === undefined
								? importKeys(group.import)
								: batchKeys(group.import, group.batch)),
						)
					: "undo" in group
						? rows(
								sql,
								ChangeRow,
								`SELECT ${CHANGE} AS c
						 WHERE key >= ?1 || ':' AND key < ?1 || ';' AND undoes IS NOT NULL
						   AND ${stands("c")}
						 ORDER BY seq DESC`,
								group.undo,
							)
						: rows(
								sql,
								ChangeRow,
								`SELECT ${CHANGE} AS c
						 WHERE at >= ?1 AND at < ?2 AND (?3 IS NULL OR by = ?3) AND (?4 IS NULL OR door = ?4)
						   AND undoes IS NULL AND field != 'purged'
						   AND ${stands("c")}
						 ORDER BY seq DESC`,
								group.from,
								group.until,
								group.by ?? null,
								group.door ?? null,
							)
			).filter(canPutBack),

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
				`UPDATE ${type.table} SET "${field}" = ?, updated_at = ? WHERE ${keyOf(type)} = ?`,
				stored(to),
				actor.at,
				id,
			)
			type.follow?.(before, field, to, actor)
			record(key, type, id, field, before[field] ?? null, to, actor, null)
		},

		/** Which of these records of one type are still there, in one read: an erased one is not. */
		present: (typeName: string, ids: ReadonlyArray<string>): ReadonlySet<string> =>
			new Set(
				rows(
					sql,
					Present,
					`SELECT ${keyOf(typeOf(typeName))} AS id FROM ${typeOf(typeName).table} WHERE ${keyOf(typeOf(typeName))} IN (SELECT value FROM json_each(?))`,
					JSON.stringify(ids),
				).map((row) => row.id),
			),

		/**
		 * The lines of every row one command added, or put back or away again, with the line given:
		 * its own alone when it was one row. `standing` are those nothing has undone, newest first.
		 */
		addedWith: (seq: number) => {
			const [line] = rows(
				sql,
				KeyRow,
				"SELECT key FROM changes WHERE seq = ? AND type = 'row' AND field IN ('created', 'archived')",
				seq,
			)
			return {
				...madeWith("row", line?.key),
				grid: gridOf(line?.key) !== undefined,
				import: line === undefined ? undefined : importOfKey(line.key),
			}
		},
		/** The lines of every issue one press changed together (a bulk edit), with the line given. */
		editedWith: (seq: number): AddedWith =>
			madeWith(
				"issue",
				rows(sql, KeyRow, "SELECT key FROM changes WHERE seq = ? AND type = 'issue'", seq)[0]?.key,
			),
		/** The lines of a cycle's close: it, and every issue it moved. */
		closedWith: (seq: number): AddedWith =>
			madeWith(
				null,
				rows(sql, KeyRow, "SELECT key FROM changes WHERE seq = ? AND type = 'cycle'", seq)[0]?.key,
			),
		/**
		 * The lines that go back with the line given whoever asks, as half of them would be a place
		 * nobody chose: a doc's move, its place and its project; the parts of a table's view or column
		 * one command changed; and every line one undo wrote, which is what a redo undoes.
		 */
		wholeOf: (seq: number): AddedWith => {
			const [line] = rows(
				sql,
				Schema.Struct({ key: Schema.String, type: Schema.String, undid: Schema.Int }),
				`SELECT key, type, undoes IS NOT NULL AS undid FROM changes
				WHERE seq = ? AND (undoes IS NOT NULL OR (type = 'doc' AND field IN ('home', 'project'))
					OR (type = 'table' AND field IN ('fields', 'views')))`,
				seq,
			)
			return madeWith(line === undefined || line.undid === 1 ? null : line.type, line?.key)
		},
		/**
		 * A move writes consecutive lines. Never pull a missing half into a group undo.
		 * Older group undos wrote separate keys, so follow each line back to the move itself.
		 */
		movedWith: (line: Change, next: Change | undefined): Change | undefined => {
			if (line.type !== "doc" || (line.field !== "home" && line.field !== "project")) {
				return undefined
			}
			const field = line.field === "home" ? "project" : "home"
			const [first, second] = rows(
				sql,
				KeyRow,
				`WITH RECURSIVE source(line, key, undoes) AS (
					SELECT seq, key, undoes FROM changes WHERE seq IN (?, ?)
					UNION ALL
					SELECT s.line, c.key, c.undoes FROM source AS s JOIN changes AS c ON c.seq = s.undoes
				) SELECT key FROM source WHERE undoes IS NULL ORDER BY line DESC`,
				line.seq,
				next?.type === "doc" && next.record === line.record && next.field === field
					? next.seq
					: null,
			)
			if (first === undefined) {
				return undefined
			}
			const suffix = `${ADDED_WITH}1`
			const other = first.key.endsWith(suffix)
				? first.key.slice(0, -suffix.length)
				: first.key + suffix
			if (second?.key === other) {
				return next
			}
			if (
				any(
					sql,
					"SELECT 1 FROM changes WHERE key = ? AND type = 'doc' AND record = ? AND field = ?",
					other,
					line.record,
					field,
				)
			) {
				throw refusal("Changed", "Only part of this document move is in the group.")
			}
			return undefined
		},
		/** The first line a command wrote under its key: the key's own, or, were that refused, the next. */
		firstUnder: (key: string): Change | undefined =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} WHERE key = ? OR (key >= ? AND key < ?) ORDER BY seq LIMIT 1`,
				...rowRange(key),
			)[0],

		/** The rows a command wrote under its key, in the order it did: one, or all it added. */
		rowsUnder: (key: string): ReadonlyArray<string> =>
			rows(
				sql,
				RecordRow,
				`SELECT record FROM changes WHERE ${rowKeys} ORDER BY seq`,
				...rowRange(key),
			).map((each) => each.record),
		rowChangedSince: (seq: number) =>
			any(sql, `SELECT 1 FROM changes AS c WHERE c.seq = ? AND ${rowChanged("group")}`, seq),
		/** Replaying a grid paste follows just the rows the preceding step actually changed. */
		gridRowsUnder: (key: string, table: string, actor: Actor) =>
			rows(
				sql,
				Schema.Struct({
					record: Schema.String,
					seq: Schema.Int,
					undoes: Schema.NullOr(Schema.Int),
					changed: Schema.Int,
				}),
				`SELECT record, seq, undoes, ${rowChanged("grid")} AS changed
				FROM changes AS c WHERE ${rowKeys} AND c.by = ? AND c.on_behalf IS ?
				AND (field = 'created' OR (field = 'archived' AND undoes IS NOT NULL))
				AND EXISTS (SELECT 1 FROM data_rows WHERE id = c.record AND table_id = ?)
				ORDER BY seq`,
				...rowRange(key),
				actor.by,
				actor.for,
				table,
			),
		createdRowsUnder: (key: string) =>
			rows(
				sql,
				CreatedRow,
				`SELECT record,now FROM changes WHERE ${rowKeys} AND field='created' ORDER BY seq`,
				...rowRange(key),
			),

		/** The line a command wrote under its key, if one. */
		lineUnder: (key: string): Change | undefined =>
			rows(sql, ChangeRow, `SELECT ${CHANGE} WHERE key = ?`, key)[0],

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
			of?: ChangesOf,
			/** Lines the reader may not see, held back: a clause over \`changes\` with its binds. */
			held?: { readonly where: string; readonly binds: ReadonlyArray<string> },
		): ReadonlyArray<Change> => {
			const where = `${of === undefined ? "" : `AND by = ? AND at >= ? AND at < ?${of.for === undefined ? "" : ` AND ("for" IS NULL OR "for" = ?)`}`} ${held === undefined ? "" : `AND ${held.where}`}`
			const scope = [
				...(of === undefined
					? []
					: [of.by, of.from, of.until, ...(of.for === undefined ? [] : [of.for])]),
				...(held?.binds ?? []),
			]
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
			historyOf(sql, [typeName], () =>
				rows(
					sql,
					ChangeRow,
					`SELECT ${CHANGE} WHERE type = ? AND record = ? ORDER BY seq`,
					typeName,
					id,
				),
			),

		/**
		 * The next lines after a position, or the latest before it. Of what imports brought in,
		 * the first line across the whole history stands for all, even when it is off this page.
		 */
		historyPage: (
			of: ReadonlyArray<{ readonly type: string; readonly record: string }>,
			edge: { readonly before: number | null } | { readonly after: number },
			take: number,
		): Lines => {
			const forward = "after" in edge
			// For one record, changes_record already has the order. Joining json_each would sort its whole history.
			const theirs =
				of.length === 1
					? `SELECT seq, door FROM changes
						WHERE type = json_extract(?1, '$[0].type') AND record = json_extract(?1, '$[0].record')`
					: `SELECT line.seq, line.door FROM json_each(?1) AS part JOIN changes AS line
						ON line.type = json_extract(part.value, '$.type') AND line.record = json_extract(part.value, '$.record')`
			const found = rows(
				sql,
				ChangeRow,
				`WITH theirs AS (${theirs})
				SELECT ${CHANGE} WHERE seq IN (
					SELECT seq FROM theirs WHERE ${forward ? "seq > ?2" : "(?2 IS NULL OR seq < ?2)"}
						AND (door != 'import' OR seq = (SELECT MIN(seq) FROM theirs WHERE door = 'import'))
					ORDER BY seq ${forward ? "ASC" : "DESC"} LIMIT ?3
				) ORDER BY seq`,
				JSON.stringify(of),
				forward ? edge.after : edge.before,
				take + 1,
			)
			return {
				lines: forward ? found.slice(0, take) : found.slice(-take),
				more: found.length > take,
			}
		},

		/** The newest line before one that changed any of these fields of a record, if one did. */
		lineBefore: (
			typeName: string,
			id: string,
			fields: ReadonlyArray<string>,
			before: number,
		): Change | undefined =>
			rows(
				sql,
				ChangeRow,
				`SELECT ${CHANGE} WHERE type = ? AND record = ? AND seq < ?
					AND field IN (SELECT value FROM json_each(?)) ORDER BY seq DESC LIMIT 1`,
				typeName,
				id,
				before,
				JSON.stringify(fields),
			)[0],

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
			const held = type.heldBy?.(id)
			if (held !== undefined) {
				throw refusal("HasChildren", held)
			}
			// what lives on it goes with it, and what lives on that: its words stay nowhere
			// found first, erased after: one kind may find its own through another's rows
			// (a file on a message of this issue), which must still be there to be found
			const belongings = new Map<string, readonly [RecordType, string]>()
			const find = (from: RecordType, home: string): void => {
				for (const other of types) {
					for (const belonging of other.belongingTo?.(from.name, home) ?? []) {
						const named = `${other.name}:${belonging}`
						if (!belongings.has(named)) {
							belongings.set(named, [other, belonging])
							find(other, belonging)
						}
					}
				}
			}
			find(type, id)
			const all = [...belongings.values()]
			for (const [other, belonging] of all) {
				if (other.keptByAnother === undefined) {
					erase(other, belonging)
				}
			}
			record(key, type, id, "purged", null, null, actor, null)
			erase(type, id)
			for (const [other, belonging] of all) {
				if (other.keptByAnother?.(belonging) === false) {
					erase(other, belonging)
				}
			}
		},

		/**
		 * A number that grows with every change and every beat. A screen holding
		 * an older one reads again. It is no position in history: only "newer".
		 */
		pulse: (): number =>
			rows(
				sql,
				PulseRow,
				"SELECT COALESCE((SELECT MAX(seq) FROM changes), 0) + (SELECT count FROM beats) AS pulse",
			)[0]?.pulse ?? 0,

		/** Moves the pulse for a reading only: how a session's agent stands. A change goes through records. */
		beat: (): void => sql.run("UPDATE beats SET count = count + 1"),
	}
}
export type Records = ReturnType<typeof makeRecords>
