import { Effect, Schema } from "effect"
import { digestOf } from "./TextDigest.ts"
import { TABLE_ROWS } from "./Imports.ts"
import { BotId } from "./Bots.ts"
import { personOnly } from "./People.ts"
import { mayReadChange, readerOf } from "./Channels.ts"
import { stands } from "./Records.ts"
import type { Records } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { any, rows, tryOut } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Change, Door as DoorName, Id, dayOf, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

const DAY = 86_400_000

/** A day, as "2026-12-11", in UTC. */
export const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))

/** Whether words name a day: written as one, and in the calendar. */
const isDay = (day: string): boolean =>
	Schema.is(Day)(day) && !Number.isNaN(Date.parse(`${day}T00:00:00.000Z`))

/** When a day starts, or nothing if it isn't a day. */
const startOf = (day: string): number => {
	if (!isDay(day)) {
		throw refusal("BadInput", "A day reads like 2026-12-11.")
	}
	return Date.parse(`${day}T00:00:00.000Z`)
}

/**
 * The record a change is on, as a person finds it: a message's, an update's, a link's or an
 * attachment's is the record it sits on, an automation run's its automation. Null once it's
 * erased, or for a record with no place of its own.
 */
export const Home = Schema.Struct({
	type: Schema.Literals([
		"issue",
		"project",
		"channel",
		"doc",
		"row",
		"table",
		"automation",
		"code_session",
		"cycle",
		"dashboard",
		"label",
		"skill",
		"shared_note",
		"template",
		"hosted_bot",
	]),
	id: Schema.String,
	/** the issue's number, as in KIR-12; null for a project or a channel */
	number: Schema.NullOr(Schema.Int),
	title: Schema.String,
	/**
	 * What the home is, as a line names it: its type, a doc's kind ("design", "whiteboard"), or
	 * "direct" for a direct conversation. A board from before it says none.
	 */
	kind: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	/** the table a row is in, which its title names; null for anything else */
	table: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type Home = typeof Home.Type

/** A line of a session, with the issue or project it is on. */
export const SessionLine = Schema.Struct({
	...Change.fields,
	home: Schema.NullOr(Home),
	/** whether it still stands: not put back by anyone, and not itself an undo, so Undo can still take it */
	standing: Schema.Boolean,
	/** whether no undo can put it back, such as an automation's saved version: it is neither standing nor put back */
	fixed: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** whether its record is erased: only then is a line with no home "erased since". A board from before it says not */
	gone: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type SessionLine = typeof SessionLine.Type

const Placed = Schema.Struct({
	id: Schema.String,
	type: Schema.String,
	home: Schema.String,
})

/**
 * A bot's session: everything one connected bot changed in one day
 * (UTC). Nothing is stored for it. A session is its lines of history, so a
 * call after midnight is in a new one and an ended one can take nothing more.
 */
export const Session = Schema.Struct({
	bot: BotId,
	/** What the bot's app is called ("Claude"), whoever connected it. */
	client: Schema.NullOr(Schema.String),
	day: Day,
	/** The person the bot acted for. */
	for: Schema.NullOr(Schema.String),
	/** How many changes it made, its own undos among them. */
	changes: Schema.Int,
	/** How many of them still stand: not put back, and not themselves an undo. */
	standing: Schema.Int,
	first: Schema.Int,
	last: Schema.Int,
	/** A person has looked it over, and it has changed nothing since. */
	reviewed: Schema.Boolean,
	/**
	 * What it was handed from outside the team that day, by the record's name, or
	 * null. After that, what it wrote is stamped outside.
	 */
	readOutside: Schema.NullOr(Schema.String),
})
export type Session = typeof Session.Type

const SessionRow = Schema.Struct({ ...Session.fields, day: Schema.Int, reviewed: Schema.Int })

/** How one line of an undo ended, or would. */
const UndoLine = Schema.Struct({
	seq: Schema.Int,
	/** reverted: put back. conflict: the field has changed since. cannot: nothing can put it back. */
	outcome: Schema.Literals(["reverted", "conflict", "cannot"]),
	/** Why not, in the board's words; null when reverted. */
	why: Schema.NullOr(Schema.String),
})
type UndoLine = typeof UndoLine.Type

/** An undo of many changes: how many were put back, how many left, and each line's end. */
export const UndoRun = Schema.Struct({
	undone: Schema.Int,
	left: Schema.Int,
	lines: Schema.Array(UndoLine),
})
export type UndoRun = typeof UndoRun.Type

/**
 * A record's changes that still stand: neither undone nor an undo. One whose undo was itself undone
 * stands again.
 */
const standingOf = (history: ReadonlyArray<Change>): ReadonlyArray<Change> => {
	const undone = new Set<number>()
	// the newest first: whether an undo stands is known before the line it undid is met
	for (const line of history.toSorted((a, b) => b.seq - a.seq)) {
		if (line.undoes !== null && !undone.has(line.seq)) {
			undone.add(line.undoes)
		}
	}
	return history.filter((line) => line.undoes === null && !undone.has(line.seq))
}

/**
 * What puts a line back: the board's own undo, which puts back a whiteboard's step shape by shape
 * and a doc that moved on block by block before it falls back to the line's fields (KIR-1362).
 */
export interface PutsBack {
	readonly history: Records["history"]
	readonly undo: (seq: number, actor: Actor, key: string) => object
}

/** Puts back each of these lines on its own, in the order given, and says how each ended. */
export const undoLines = (
	putsBack: PutsBack,
	standing: ReadonlyArray<Change>,
	actor: Actor,
	key: string,
	/** the key each line's undo is written under */
	keyOf: (line: Change, at: number) => string = (line) => `${key}:${line.seq}`,
): UndoRun => {
	const lines = standing.map((line, at): UndoLine => {
		try {
			// a table row someone has changed since it was made stays: taking back its making would take their words too
			if (
				line.type === "row" &&
				line.field === "created" &&
				standingOf(putsBack.history("row", line.record)).some((later) => later.seq > line.seq)
			) {
				throw refusal("Changed", "Changed since it was made, so it stays.")
			}
			putsBack.undo(line.seq, actor, keyOf(line, at))
			return { seq: line.seq, outcome: "reverted", why: null }
		} catch (error) {
			if (!isRefused(error)) {
				throw error
			}
			return {
				seq: line.seq,
				outcome: error.tag === "Changed" ? "conflict" : "cannot",
				why: error.message,
			}
		}
	})
	const undone = lines.filter((line) => line.outcome === "reverted").length
	return { undone, left: lines.length - undone, lines }
}

/**
 * A set of changes undone together: what one caller (a member, a bot)
 * made in a window, through one door if given (an import's), or what an
 * earlier group undo put back, named by that undo's key.
 */
export const UndoGroup = Schema.Union([
	Schema.Struct({
		by: Schema.optional(Schema.String),
		door: Schema.optional(DoorName),
		from: Schema.Int,
		until: Schema.Int,
	}),
	Schema.Struct({ undo: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)) }),
	/** everything one run of an automation changed that still stands, by whichever bot it acted as */
	Schema.Struct({ run: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)) }),
	/** everything one import brought in that still stands, or one batch of the rows it brought into a table */
	Schema.Struct({
		import: Id,
		batch: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
	}),
])
export type UndoGroup = typeof UndoGroup.Type

const ReviewedGroup = Schema.Struct({ group: UndoGroup, revision: Schema.String })
export const GroupPreview = Schema.Struct({ reviewed: ReviewedGroup, run: UndoRun })
export type GroupPreview = typeof GroupPreview.Type

export const GroupAction = Schema.Union([
	Schema.Struct({ reviewed: ReviewedGroup }),
	Schema.Struct({ undo: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)) }),
	Schema.Struct({ rows: Id }),
])
export type GroupAction = typeof GroupAction.Type

const GroupReceipt = Schema.Struct({
	target: Schema.String,
	result: Schema.fromJsonString(UndoRun),
})
const groupKey = (actor: Actor, key: string) => JSON.stringify(["group", actor.by, key])
const normalized = (group: UndoGroup) => JSON.stringify(group, Object.keys(group).toSorted())

/**
 * How a record that sits on another is placed: the record it sits on, by its own kind. Each is
 * its own statement, never a UNION of them: a compound SELECT may have at most
 * MAX_COMPOUND_TERMS (5) terms on the Durable Object.
 */
const PLACED: ReadonlyArray<{ readonly kind: string; readonly select: string }> = [
	{ kind: "message", select: "SELECT id, home_type AS type, home FROM messages" },
	{ kind: "update", select: "SELECT id, 'project' AS type, project AS home FROM updates" },
	{ kind: "link", select: "SELECT id, source_type AS type, source AS home FROM links" },
	{ kind: "milestone", select: "SELECT id, 'project' AS type, project AS home FROM milestones" },
	{ kind: "attachment", select: "SELECT id, home_type AS type, home FROM attachments" },
	{ kind: "file", select: "SELECT id, home_type AS type, home FROM files" },
	{ kind: "pin", select: "SELECT id, 'channel' AS type, channel AS home FROM channel_pins" },
	{ kind: "suggestion", select: "SELECT id, 'doc' AS type, doc AS home FROM suggestions" },
	{
		kind: "code_comment",
		select: "SELECT id, 'code_session' AS type, session AS home FROM code_comments",
	},
	{
		kind: "automation_run",
		select: "SELECT id, 'automation' AS type, automation AS home FROM automation_runs",
	},
]

/**
 * How each place is read, by its type, up to the ids it is read for. Each is its own statement,
 * never a UNION of them: eight terms broke every session's changes on the Durable Object, whose
 * cap is MAX_COMPOUND_TERMS (5).
 */
const HOMES: ReadonlyArray<{ readonly type: string; readonly select: string }> = [
	{
		type: "issue",
		select: "SELECT 'issue' AS type, id, number, title, 'issue' AS kind FROM issues WHERE id IN",
	},
	{
		type: "project",
		select:
			"SELECT 'project' AS type, id, NULL AS number, title, 'project' AS kind FROM projects WHERE id IN",
	},
	// a direct conversation's stored title is only its id: it is named by its people, and is "direct"
	{
		type: "channel",
		select: `SELECT 'channel' AS type, id, NULL AS number,
			CASE WHEN direct IS NULL THEN title ELSE COALESCE((SELECT group_concat(name, ', ') FROM (
				SELECT people.name AS name FROM channel_members JOIN people ON people.email = channel_members.person
				WHERE channel_members.channel = channels.id ORDER BY people.name)), title) END AS title,
			CASE WHEN direct IS NULL THEN 'channel' ELSE 'direct' END AS kind
			FROM channels WHERE id IN`,
	},
	{
		type: "doc",
		select: "SELECT 'doc' AS type, id, NULL AS number, title, kind FROM docs WHERE id IN",
	},
	{
		type: "row",
		select: `SELECT 'row' AS type, data_rows.id AS id, NULL AS number, data_tables.title AS title, 'row' AS kind, data_tables.id AS "table"
			FROM data_rows JOIN data_tables ON data_tables.id = data_rows.table_id WHERE data_rows.id IN`,
	},
	{
		type: "table",
		select:
			"SELECT 'table' AS type, id, NULL AS number, title, 'table' AS kind FROM data_tables WHERE id IN",
	},
	{
		type: "automation",
		select:
			"SELECT 'automation' AS type, id, NULL AS number, title, 'automation' AS kind FROM automations WHERE id IN",
	},
	{
		type: "code_session",
		select:
			"SELECT 'code_session' AS type, id, NULL AS number, title, 'code_session' AS kind FROM code_sessions WHERE id IN",
	},
	{
		type: "cycle",
		select:
			"SELECT 'cycle' AS type, id, NULL AS number, name AS title, 'cycle' AS kind FROM cycles WHERE id IN",
	},
	{
		type: "dashboard",
		select:
			"SELECT 'dashboard' AS type, id, NULL AS number, title, 'dashboard' AS kind FROM dashboards WHERE id IN",
	},
	// these have no page of their own: a change on one is under its name alone
	{
		type: "label",
		select:
			"SELECT 'label' AS type, id, NULL AS number, name AS title, 'label' AS kind FROM labels WHERE id IN",
	},
	{
		type: "skill",
		select:
			"SELECT 'skill' AS type, id, NULL AS number, name AS title, 'skill' AS kind FROM skills WHERE id IN",
	},
	{
		type: "shared_note",
		select:
			"SELECT 'shared_note' AS type, id, NULL AS number, path AS title, 'shared_note' AS kind FROM shared_notes WHERE id IN",
	},
	{
		type: "template",
		select:
			"SELECT 'template' AS type, id, NULL AS number, name AS title, 'template' AS kind FROM issue_templates WHERE id IN",
	},
	{
		type: "hosted_bot",
		select:
			"SELECT 'hosted_bot' AS type, bot AS id, NULL AS number, name AS title, 'hosted_bot' AS kind FROM hosted_bots WHERE bot IN",
	},
]

/** The records that are their own place: a change on one is under it. */
const OWN_PLACE = new Set([
	"issue",
	"project",
	"channel",
	"doc",
	"row",
	"table",
	"automation",
	"code_session",
	"cycle",
	"dashboard",
	"label",
	"skill",
	"shared_note",
	"template",
	"hosted_bot",
])

/** The ids of one type among `of`, each once. */
const idsOf = (type: string, of: ReadonlyArray<{ readonly type: string; readonly id: string }>) => [
	...new Set(of.flatMap((each) => (each.type === type ? [each.id] : []))),
]

/**
 * Change lines with the issue or project each is on. Homes are read a set at a
 * time: one read for the messages, updates and links the lines name, and one
 * for their issues and projects, however many lines there are.
 */
export const linesWithHomes = (
	sql: Sql,
	records: Pick<Records, "present" | "canPutBack">,
	lines: ReadonlyArray<Change>,
	stands: (seq: number) => boolean,
): ReadonlyArray<SessionLine> => {
	// one statement a type, and none for a type no line names: a compound SELECT may have at most
	// MAX_COMPOUND_TERMS (5) terms on the Durable Object, so the types are never joined by UNION
	const named = lines.map((line) => ({ type: line.type, id: line.record }))
	// a message's, an update's, a link's, an attachment's place: the record it sits on; a run's
	// is its automation
	const placed = new Map(
		PLACED.flatMap(({ kind, select }) => {
			const ids = idsOf(kind, named)
			return ids.length === 0
				? []
				: rows(
						sql,
						Placed,
						`${select} WHERE id IN (SELECT value FROM json_each(?))`,
						JSON.stringify(ids),
					).map((row) => [`${kind}:${row.id}`, { type: row.type, id: row.home }] as const)
		}),
	)
	const placeOf = (type: string, id: string) =>
		OWN_PLACE.has(type) ? { type, id } : placed.get(`${type}:${id}`)
	const places = lines.flatMap((line) => {
		const place = placeOf(line.type, line.record)
		return place === undefined ? [] : [place]
	})
	const homes = new Map<string, Home>(
		HOMES.flatMap(({ type, select }) => {
			const ids = idsOf(type, places)
			return ids.length === 0
				? []
				: rows(sql, Home, `${select} (SELECT value FROM json_each(?))`, JSON.stringify(ids)).map(
						(home) => [`${home.type}:${home.id}`, home] as const,
					)
		}),
	)
	const homed = lines.map((line) => {
		const place = placeOf(line.type, line.record)
		return {
			line,
			home: place === undefined ? null : (homes.get(`${place.type}:${place.id}`) ?? null),
		}
	})
	// a line with no home is erased since only when its own record is: read once a type
	const homeless = [
		...new Set(homed.flatMap(({ line, home }) => (home === null ? [line.type] : []))),
	]
	const present = new Map(
		homeless.map((type) => [
			type,
			records.present(
				type,
				homed.flatMap(({ line, home }) =>
					home === null && line.type === type ? [line.record] : [],
				),
			),
		]),
	)
	return homed.map(({ line, home }) => ({
		...line,
		home,
		standing: stands(line.seq),
		fixed: !records.canPutBack(line),
		gone: home === null && present.get(line.type)?.has(line.record) !== true,
	}))
}

export const makeUndoGroups = (sql: Sql, records: Records, putsBack: PutsBack) => {
	/** The group's standing lines the caller may read: a direct conversation's are its members' alone. */
	const standing = (group: UndoGroup, actor: Actor) => {
		if ("import" in group && !any(sql, "SELECT 1 FROM imports WHERE id = ?", group.import)) {
			throw refusal("NotFound", "There is no such import.")
		}
		if ("run" in group && !any(sql, "SELECT 1 FROM automation_runs WHERE id = ?", group.run)) {
			throw refusal("NotFound", "There is no such run.")
		}
		return records
			.standingIn("undo" in group ? { undo: groupKey(actor, group.undo) } : group)
			.filter((line) => mayReadChange(sql, line.seq, readerOf(sql, actor)))
	}
	const apply = (group: UndoGroup, actor: Actor, key: string): GroupPreview => {
		const lines = standing(group, actor)
		const run = undoLines(
			putsBack,
			lines,
			"import" in group ? { ...actor, door: "import" } : actor,
			key,
		)
		const revision = digestOf(JSON.stringify([actor.by, normalized(group), lines, run]))
		return { reviewed: { group, revision }, run }
	}
	return {
		run: (action: GroupAction, actor: Actor, key: string): UndoRun => {
			personOnly("UndoGroup", actor)
			return sql.atomically(() => {
				const prior = rows(
					sql,
					GroupReceipt,
					"SELECT target,result FROM group_undos WHERE person = ? AND key = ?",
					actor.by,
					key,
				)[0]
				const group =
					"reviewed" in action
						? action.reviewed.group
						: "undo" in action
							? { undo: action.undo }
							: { import: action.rows }
				const revision = "reviewed" in action ? action.reviewed.revision : null
				const target = JSON.stringify([normalized(group), revision])
				if (prior !== undefined) {
					if (prior.target !== target) {
						throw refusal("IdTaken")
					}
					const reader = readerOf(sql, actor)
					if (!prior.result.lines.every((line) => mayReadChange(sql, line.seq, reader))) {
						throw refusal("NotFound")
					}
					return prior.result
				}
				if (
					"rows" in action &&
					!any(
						sql,
						"SELECT 1 FROM imports WHERE id = ? AND source = ? AND state IN ('done','failed','stopped')",
						action.rows,
						TABLE_ROWS,
					)
				) {
					throw refusal("NotAllowedHere", "Stop the row import before undoing it.")
				}
				const result = apply(group, actor, groupKey(actor, key))
				if (revision !== null && result.reviewed.revision !== revision) {
					throw refusal("Changed", "These changes have moved on. Review them again before undoing.")
				}
				sql.run(
					"INSERT INTO group_undos (person,key,target,result) VALUES (?,?,?,?)",
					actor.by,
					key,
					target,
					JSON.stringify(result.run),
				)
				return result.run
			})
		},
		plan: (group: UndoGroup, actor: Actor): GroupPreview => {
			personOnly("UndoGroup", actor)
			return tryOut(sql, () => apply(group, actor, `plan:group:${actor.at}`))
		},
		/**
		 * What a group undo would take, oldest first: the same lines its plan
		 * and run go through, each with its home. All of them still stand.
		 */
		changes: (group: UndoGroup, actor: Actor): ReadonlyArray<SessionLine> => {
			personOnly("UndoGroup", actor)
			return linesWithHomes(sql, records, standing(group, actor).toReversed(), () => true)
		},
	}
}

export const makeSessions = (sql: Sql, records: Records, putsBack: PutsBack) => {
	/** Puts back each standing line, the newest first, and says how each ended. */
	const run = (bot: string, day: string, actor: Actor, key: string): UndoRun => {
		const start = startOf(day)
		return undoLines(putsBack, records.standingBy(bot, start, start + DAY), actor, key)
	}
	return {
		/** Bots' sessions, the latest first. */
		list: (take: number): ReadonlyArray<Session> =>
			rows(
				sql,
				SessionRow,
				`SELECT c.by AS bot, (SELECT client FROM bots WHERE bots.id = c.by) AS client, c.at / ${DAY} AS day, MAX(c.on_behalf) AS "for", COUNT(*) AS changes,
				SUM(c.undoes IS NULL AND c.field != 'purged'
					AND ${stands("c")}) AS standing,
				MIN(c.at) AS first, MAX(c.at) AS last,
				COALESCE((SELECT r.through FROM session_reviews AS r
					WHERE r.bot = c.by AND r.day = c.at / ${DAY}), -1) >= MAX(c.at) AS reviewed,
				(SELECT m.why FROM session_marks AS m WHERE m.bot = c.by
					AND m.day = strftime('%Y-%m-%d', (c.at / ${DAY}) * 86400, 'unixepoch')) AS readOutside
			FROM changes AS c WHERE c.kind = 'agent'
			GROUP BY c.by, c.at / ${DAY} ORDER BY day DESC, last DESC LIMIT ?`,
				take,
			).map((row) => ({ ...row, day: dayOf(row.day * DAY), reviewed: row.reviewed === 1 })),

		/** How many coding sessions this bot started that day, and times it said something to one: counted together. */
		codeStarted: (bot: string, day: string): number => {
			const start = startOf(day)
			return (
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					`SELECT COUNT(*) AS count FROM changes
				WHERE by = ? AND at >= ? AND at < ? AND type = 'code_session' AND field IN ('created', 'said')`,
					bot,
					start,
					start + DAY,
				)[0]?.count ?? 0
			)
		},

		/**
		 * What a session changed, in the order it did, each line with the issue or
		 * project it is on, and whether it still stands: only the lines its reader may read.
		 */
		changes: (bot: string, day: string, actor: Actor): ReadonlyArray<SessionLine> => {
			const start = startOf(day)
			const reader = readerOf(sql, actor)
			const lines = records.madeBy(bot, start, start + DAY, reader)
			const standing = new Set(records.standingBy(bot, start, start + DAY).map((line) => line.seq))
			return linesWithHomes(sql, records, lines, (seq) => standing.has(seq))
		},

		/**
		 * Marks a session looked over, as far as its last change now, or takes
		 * the mark off. Only a person may; it is a note, not history.
		 */
		review: (bot: string, day: string, on: boolean, actor: Actor): void => {
			personOnly("ReviewSession", actor)
			const start = startOf(day)
			const [last] = rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT MAX(at) AS at FROM changes WHERE kind = 'agent' AND by = ? AND at >= ? AND at < ?",
				bot,
				start,
				start + DAY,
			)
			if (last === undefined || last.at === null) {
				throw refusal("NotFound")
			}
			if (!on) {
				sql.run("DELETE FROM session_reviews WHERE bot = ? AND day = ?", bot, start / DAY)
				return
			}
			sql.run(
				`INSERT INTO session_reviews (bot, day, through, by, at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT DO UPDATE SET through = excluded.through, by = excluded.by, at = excluded.at`,
				bot,
				start / DAY,
				last.at,
				personFor(actor),
				actor.at,
			)
		},

		/**
		 * Puts back everything a session changed that still stands, the newest
		 * first. Each change is put back on its own: one that can't be (the field
		 * has moved on since) is left, and its line says why. Only a person may.
		 */
		undo: (bot: string, day: string, actor: Actor, key: string): UndoRun => {
			personOnly("UndoSession", actor)
			return run(bot, day, actor, key)
		},

		/**
		 * What undoing a session would do, line by line, without doing it: the
		 * undo itself is run and then taken back whole, so the plan is what the
		 * run would be if nothing changes in between. Only a person may.
		 */
		plan: (bot: string, day: string, actor: Actor): UndoRun => {
			personOnly("UndoSession", actor)
			return tryOut(sql, () => run(bot, day, actor, `plan:${bot}:${day}:${actor.at}`))
		},
	}
}
