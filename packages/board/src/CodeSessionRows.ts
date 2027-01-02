import type { CodeStanding, EndedWhy } from "./CodeSessionTypes.ts"
import {
	CodeSession,
	CodeSessionFields,
	CodeStartFailed,
	CodeState,
	HostedRun,
	HostedStartFailed,
	lifeOf,
	modeOf,
} from "./CodeSessionTypes.ts"
import {
	AgentBegins,
	AgentOptions,
	SHOWN_MOST,
	SessionPlace,
	SessionShown,
	SessionWork,
	StandingDetail,
	TerminalAddress,
} from "./MachineWords.ts"
import { FILES_BACK } from "./FilesBack.ts"
import { reposIn } from "./ProjectRepos.ts"
import type { RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { KeptWithColumn } from "./SentWith.ts"
import { SessionBase } from "./SessionBase.ts"
import { SETTING } from "./SettingChanged.ts"
import { SpendLimit } from "./SpendLimits.ts"
import { Flag, any, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { Option, Schema } from "effect"

/** A session as its row holds it: its life in three columns, and its mode in two flags. */
const stored = ({
	life: _,
	mode: __,
	forked: ___,
	goesOn: ____,
	...fields
}: typeof CodeSession.fields) => ({
	...fields,
	terminal: Schema.NullOr(TerminalAddress),
	state: Schema.NullOr(CodeState),
	startFailed: Schema.NullOr(CodeStartFailed),
	checkfu: Schema.NullOr(HostedRun),
	failure: Schema.NullOr(HostedStartFailed),
	startWords: Schema.NullOr(Schema.String),
	archived: Flag,
	reviewed: Flag,
	pinned: Flag,
	fromApp: Flag,
	/** as JSON */
	base: Schema.NullOr(Schema.String),
	repos: Schema.NullOr(Schema.String),
	planning: Flag,
	askOnly: Flag,
	forkedFrom: Schema.NullOr(Schema.String),
	forkedAt: Schema.NullOr(Schema.Int),
	continues: Schema.NullOr(Schema.String),
	continuesHere: Flag,
	/** as JSON, both */
	doing: Schema.NullOr(Schema.String),
	place: Schema.NullOr(Schema.String),
})

export const Row = Schema.Struct({ ...stored(CodeSession.fields), sentWith: KeptWithColumn })

export const ListedRow = Schema.Struct(
	(({ prompt: _, sentWith: __, ...fields }) => fields)(stored(CodeSession.fields)),
)

/**
 * Read from what its machine last said of the setup (CodeSetup.ts), while it has not started and is
 * not to end. One that failed waits until its owner answered for that run; one that asks, until its
 * machine says it goes on.
 */
const SETUP_WAITS = `CASE WHEN terminal IS NULL AND state IS NULL AND end_asked_at IS NULL AND json_valid(setup)
	THEN CASE json_extract(setup, '$._tag')
		WHEN 'Asks' THEN 'asks'
		WHEN 'Failed' THEN CASE WHEN json_valid(setup_answer) AND json_extract(setup_answer, '$.run') = json_extract(setup, '$.run') THEN NULL ELSE 'failed' END
	END END AS setupWaits`

export const COLUMNS = `${SETUP_WAITS}, id, owner, title, project, harness, machine, agent_name AS agentName, model, checkfu, failure, failure_words AS startWords, terminal, state, start_failed AS startFailed, asked_in AS askedIn, issue, ended_why AS endedWhy, end_asked_at AS endAskedAt, plan_done AS planDone, plan_all AS planAll, standing_detail AS doing, reviewed, pinned, planning, ask_only AS askOnly, forked_from AS forkedFrom, forked_at AS forkedAt, continues, continues_here AS continuesHere, started_by AS startedBy, base, repos, place, asks, leeway_next AS nextLeeway, model_next AS nextModel, spend_limit, spend_limit_sent AS limitSent, effort, limit_stop AS limitStop, (SELECT not_before FROM code_waiting WHERE session = code_sessions.id AND not_before IS NOT NULL) AS resumesAt, EXISTS (SELECT 1 FROM chat_app_sessions WHERE session = code_sessions.id) AS fromApp, archived, created_at AS createdAt, updated_at AS updatedAt`

/** Something said to a hosted session that waits for the host. */
export const Unsaid = Schema.Struct({
	id: Schema.String,
	session: Schema.String,
	text: Schema.String,
	at: Schema.Int,
})

export type Unsaid = typeof Unsaid.Type

/** How long something said waits for the host before it is dropped: steering goes stale. */
export const SAY_WAITS = 60 * 60 * 1000

const HOUR = 60 * 60 * 1000

const DAY = 24 * HOUR

/**
 * How long a run on the host sits idle before it is said to be asleep. Nothing is written when it
 * does: asleep is idle for this long, and the host keeps its machine and files all the while. It
 * stops taking one of its person's slots, and a message wakes it.
 */
export const ASLEEP_AFTER = HOUR

/** Whether a run that has stood this way since `since` is asleep at `now`: idle for ASLEEP_AFTER. */
export const isAsleep = (standing: CodeStanding | null, since: number, now: number): boolean =>
	standing === "idle" && now - since >= ASLEEP_AFTER

/**
 * How long a run on the host may stand one way before it is ended (ActiveHasADeadline): an hour
 * at work, a day waiting on its person, 14 days idle (asleep after the first hour, and woken by a
 * message). At work or waiting it ran out of time; idle, it had finished. A run not seen to stand
 * any way yet counts as at work.
 */
export const DEADLINES: Readonly<
	Record<CodeStanding, { readonly after: number; readonly why: EndedWhy }>
> = {
	working: { after: HOUR, why: "timed_out" },
	waiting: { after: 24 * HOUR, why: "timed_out" },
	idle: { after: 14 * DAY, why: "finished" },
}

/**
 * How long a hosted turn that stopped to ask for a yes waits for its person to allow or deny it,
 * from when it stopped: it waits, and tells them it needs them. Unanswered by then, it is stopped.
 */
export const ASK_WAITS = HOUR

/** The deadline of a run standing this way since `since`: when it is due, and why it would end. */
export const deadlineOf = (
	standing: CodeStanding | null,
	since: number,
	/** its project's hours for a run at work, when it sets them: one otherwise */
	hours: number | null = null,
) => {
	const rule = DEADLINES[standing ?? "working"]
	const after = (standing ?? "working") === "working" ? (hours ?? 1) * HOUR : rule.after
	return { due: since + after, why: rule.why }
}

/** How many runs one person may have going on the host at once: more wait for one to end. */
export const HOSTED_SLOTS = 3

/** How many waiting sessions one look reads, the oldest first, to share out the free slots. */
export const WAITING_LOOKED_AT = 200

/** A hosted session asked for, whose run the host has not been asked to start yet, nor failed to. */
export const WAITS_TO_START =
	"bot IS NULL AND machine IS NULL AND checkfu IS NULL AND failure IS NULL AND archived = 0 AND prompt IS NOT NULL"

/** A run on the host that has not ended, whose deadline the clock checks with the host. */
export const RUNS_ON_THE_HOST = `bot IS NULL AND machine IS NULL AND checkfu IS NOT NULL AND state IS NOT 'ended'`

/** Which sessions hold the seat of the bot, person and thread that asked for them. */
export const HOLDS_SEAT =
	"bot IS NULL AND archived = 0 AND state IS NOT 'ended' AND failure IS NULL AND start_failed IS NULL"

/** When such a run is due, in SQL: since its row last moved, by how it stands. */
export const DUE_SQL = `updated_at + CASE state WHEN 'waiting' THEN ${DEADLINES.waiting.after} WHEN 'idle' THEN ${DEADLINES.idle.after} ELSE COALESCE((SELECT session_hours FROM projects WHERE projects.id = code_sessions.project), 1) * ${HOUR} END`

/**
 * A session's seat, when a bot started it from a message: that bot, the thread the message is in
 * (its first message), and the person it is for. Null for a person's own, and for one asked in no
 * message.
 */
export const seatOf = (
	sql: Sql,
	actor: Actor,
	askedIn: string | null,
): { readonly askedBy: string; readonly thread: string } | null => {
	if (askedIn === null || actor.kind !== "agent") {
		return null
	}
	const [found] = rows(
		sql,
		Schema.Struct({ thread: Schema.String }),
		"SELECT COALESCE(parent, id) AS thread FROM messages WHERE id = ?",
		askedIn,
	)
	return found === undefined ? null : { askedBy: actor.by, thread: found.thread }
}

/** Only the person who started a session, or an agent acting for them, may change it. */
export const ownedBy = (owner: Value, actor: Actor) => {
	if (owner !== personFor(actor)) {
		throw refusal("NotYours")
	}
}

/** The line of a session's history an agent's start or stop of a run leaves. */
export const RAN = "run"
/** The line an agent's stop of what it was doing leaves. */
export const STOPPED = "stopped"

export const codeSessionType = (sql: Sql): RecordType => ({
	name: "code_session",
	table: "code_sessions",
	fields: {
		...CodeSessionFields,
		reviewed: Schema.Boolean,
		pinned: Schema.Boolean,
		main: Schema.Boolean,
		spend_limit: Schema.NullOr(SpendLimit),
	},
	facts: ["terminal", "checkfu", "failure", "said", "unsent", "ended_why", "asked_by", "thread"],
	notes: [SETTING, FILES_BACK, RAN, STOPPED],
	check: (field, value, back = false) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND (archived = 0 OR ?)", value, back ? 1 : 0)
		) {
			throw refusal("NotFound", "There is no project like that to put this in.")
		}
	},
	mayChange: (record, actor, field) => {
		ownedBy(record["owner"] ?? null, actor)
		// what a person looked over is theirs to say: not a bot's, even for them
		if (field === "reviewed" && actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person says they have looked a session over.")
		}
		// what is kept at the top of their list is theirs to say, not a bot's, even for them
		if (field === "pinned" && actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person pins a session.")
		}
		// its person's money: no bot gives itself more of it, even for them
		if (field === "spend_limit" && actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person sets how much a session may spend.")
		}
	},
	// looked over only once it is over: a session that ran, and ended
	checkChange: (before, field, to) => {
		// the agent service holds a session to its limit: one on a machine spends its person's own plan
		if (
			field === "spend_limit" &&
			(before["machine"] !== null || before["bot"] !== null || before["state"] === "ended")
		) {
			throw refusal(
				"BadInput",
				"Only a session on the agent service that is still going has a spending limit.",
			)
		}
		// a bot's conversation with a person is put away by Reset, which a new one then replaces: it
		// comes back only while none has been started since
		if (
			field === "main" &&
			to === true &&
			any(
				sql,
				"SELECT 1 FROM code_sessions WHERE bot = ? AND owner = ? AND main = 1 AND id <> ?",
				before["bot"] ?? null,
				before["owner"] ?? null,
				before["id"] ?? null,
			)
		) {
			throw refusal(
				"IdTaken",
				"A new conversation with this bot was started since, so this one stays among the earlier ones.",
			)
		}
		if (field === "archived" && to === true && before["main"] === 1) {
			throw refusal(
				"NotAllowedHere",
				"Reset the conversation instead: it is the bot's one conversation with you.",
			)
		}
		if (
			field === "reviewed" &&
			to === true &&
			!(before["state"] === "ended" && (before["checkfu"] !== null || before["terminal"] !== null))
		) {
			throw refusal("BadInput", "A session is looked over once it has ended.")
		}
	},
	follow: (before, field, to) => {
		// Restore, undo and clearing a failed start can all return a session to its seat.
		// Check the resulting row while the whole change can still roll back.
		if (
			((field === "archived" && to === false) || (field === "failure" && to === null)) &&
			before["thread"] !== null &&
			any(
				sql,
				`SELECT 1 FROM code_sessions WHERE ${HOLDS_SEAT} AND id <> ?1
					AND (thread, asked_by, owner) = (
						SELECT thread, asked_by, owner FROM code_sessions WHERE id = ?1 AND ${HOLDS_SEAT}
					)`,
				before["id"] ?? null,
			)
		) {
			throw refusal(
				"IdTaken",
				"Another coding session is working on this thread. End or archive it before bringing this one back.",
			)
		}
		// a title somebody chose, or put back, stays: no model names the session after that
		if (field === "title") {
			sql.run("UPDATE code_sessions SET title_by = 'person' WHERE id = ?", before["id"] ?? null)
		}
	},
})

/** An archived session that still has something on its machine to end: its agent, a run, its setup. */
export const STILL_THERE = `(
	(end_asked_at IS NOT NULL AND terminal IS NOT NULL AND state IS NOT 'ended')
	OR EXISTS (SELECT 1 FROM code_script_runs r WHERE r.session = code_sessions.id
		AND CASE WHEN json_valid(r.state) THEN json_extract(r.state, '$._tag') END IS NOT 'Over')
	OR (terminal IS NULL AND state IS NOT 'ended' AND CASE WHEN json_valid(setup) THEN json_extract(setup, '$._tag') END IS 'Running')
)`

/** A row as a session: every row has a life. */
const readPlace = Schema.decodeUnknownOption(Schema.fromJsonString(SessionPlace))

export const writePlace = Schema.encodeSync(Schema.fromJsonString(SessionPlace))

/** The place a row keeps; one that cannot be read as a place is none. */
const placeIn = (kept: string | null): SessionPlace | null =>
	kept === null ? null : Option.getOrNull(readPlace(kept))

const readDetail = Schema.decodeUnknownOption(Schema.fromJsonString(StandingDetail))

export const writeDetail = Schema.encodeSync(Schema.fromJsonString(StandingDetail))

/** What a row keeps of how its agent stands, what it asks with it; one that cannot be read is none. */
export const detailIn = (kept: string | null): StandingDetail | null =>
	kept === null ? null : Option.getOrNull(readDetail(kept))

const readBase = Schema.decodeUnknownOption(Schema.fromJsonString(SessionBase))

export const writeBase = Schema.encodeSync(Schema.fromJsonString(SessionBase))

/** Where a row says it starts from; one that cannot be read is none: the project's base branch. */
const baseIn = (kept: string | null): SessionBase | null =>
	kept === null ? null : Option.getOrNull(readBase(kept))

const readOptions = Schema.decodeUnknownOption(Schema.fromJsonString(AgentOptions))

export const writeOptions = Schema.encodeSync(Schema.fromJsonString(AgentOptions))
const writeBegins = Schema.encodeSync(Schema.fromJsonString(AgentBegins))
/** How an agent that works so is written down for another that is to begin as it does. */
export const writeBeginsAs = ({ modes, options }: AgentOptions): string =>
	writeBegins({
		...(modes === null ? {} : { mode: modes.current }),
		set: Object.fromEntries(options.map(({ id, current }) => [id, current])),
	})

/** What a row keeps of what its agent lets its person choose; one that cannot be read is not said. */
export const optionsIn = (kept: string | null): AgentOptions | null =>
	kept === null ? null : Option.getOrNull(readOptions(kept))

export const readWork = Schema.decodeUnknownOption(Schema.fromJsonString(SessionWork))

export const writeWork = Schema.encodeSync(Schema.fromJsonString(SessionWork))

export const readShown = Schema.decodeUnknownOption(Schema.fromJsonString(SessionShown))

export const writeShown = Schema.encodeSync(Schema.fromJsonString(SessionShown))

export { SHOWN_MOST }

/**
 * Where in the workspace's bucket what a session's terminal showed is kept: one key a
 * session, so a later reading replaces the one before. It never leaves the server.
 */
export const shownKey = (id: string) => `terminals/${id}`

export const sessionOf = <R extends typeof ListedRow.Type>({
	terminal,
	state,
	startFailed,
	checkfu,
	failure,
	planning,
	askOnly,
	forkedFrom,
	forkedAt,
	repos,
	continues,
	continuesHere,
	...row
}: R) => {
	const life = lifeOf({ machine: row.machine, terminal, state, startFailed, checkfu, failure })
	const doing = detailIn(row.doing)
	return [
		{
			...row,
			life,
			archived: row.archived === 1,
			fromApp: row.fromApp === 1,
			reviewed: row.reviewed === 1,
			pinned: row.pinned === 1,
			base: baseIn(row.base),
			...reposIn(repos),
			forked:
				forkedFrom === null || forkedAt === null ? null : { session: forkedFrom, at: forkedAt },
			goesOn: continues === null ? null : { session: continues, here: continuesHere === 1 },
			mode: modeOf(planning === 1, askOnly === 1),
			place: placeIn(row.place),
			// what it asks is never in a session as it is read: only `asksTo` puts it there
			doing: doing === null ? null : { ...doing, message: null },
		},
	]
}
