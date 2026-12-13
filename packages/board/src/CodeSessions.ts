import { Effect, Schema, SchemaTransformation } from "effect"
import type { HomeType } from "./Messages.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { Email, Id } from "./Values.ts"
import type { Actor, Page } from "./Values.ts"

/** What a session is called: its first words, until someone renames it. */
export const CodeTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(200),
)

/** What its coding agent is asked first, when the person wrote it in Kira. */
export const CodePrompt = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000))

/**
 * Sessions once ran in a terminal on a person's own machine too. Nothing starts one there now,
 * but the rows stay and still read: what follows names what such a row holds.
 */

/** The machine an old session ran on: the id its connector made. */
export const MachineId = Schema.String.check(Schema.isPattern(/^machine_[0-9a-f]{32}$/u))

/** The coding tools a person ran on their own machine, with their own login. */
export const MachineHarness = Schema.Literals(["claude-code", "codex"])
export type MachineHarness = typeof MachineHarness.Type

/** The terminal an old session ran in, as its machine named it: "t7". */
export const TerminalAddress = Schema.String.check(Schema.isPattern(/^[a-z0-9._-]{1,64}$/u))

/** The agent that runs a session on the agents' host, on the workspace's model keys. */
export const HOSTED_HARNESS = "pi"

/** Which coding agent runs a session: the host's; an old session, a person's own tool on their machine. */
export const CodeHarness = Schema.Literals([HOSTED_HARNESS, ...MachineHarness.literals])
export type CodeHarness = typeof CodeHarness.Type

/**
 * What is said where a session or a bot is asked for and this workspace has no host: what is
 * missing and what to set, since on a new board whoever reads it is whoever runs it.
 */
export const NO_HOST =
	"This workspace has no agents' host. Whoever runs it sets CHECKFU_URL and CHECKFU_API_KEY and deploys again; the README says how."

/** What leaves Kira for the host when a hosted session starts: said wherever one is started or agreed to. */
export const SENT_TO_HOST =
	"What is asked is sent to the agents' host, and with a project its description and the titles of up to 200 of its issues."

/**
 * What a session with a repository may do there, said wherever one is started
 * or agreed to: a yes allows it. Kira does not know whether the host holds a
 * credential for the repository, so it says no more than that it might.
 */
export const pushesTo = (repo: string): string => {
	const name = repo.slice("https://github.com/".length)
	return `It works on a copy of ${name}, on a branch of its own, and can push that branch if the host holds a credential for the repository.`
}

/**
 * What a session in a project with vaults gets, said wherever one is started
 * or agreed to. The host keeps what is in them, so it says how many, and that
 * with a repository a token among them lets the session open a pull request.
 */
export const secretsFrom = (vaults: number, repo: string | null): string =>
	`It gets the secrets saved in ${vaults === 1 ? "1 vault" : `${vaults} vaults`} on the host${
		repo === null
			? ""
			: `, and with a GitHub token among them it can open a pull request on ${repo.slice("https://github.com/".length)}`
	}.`

/** The branch a session pushes its work to: its own, never the repository's default. */
export const branchOf = (session: string): string => `kira/${session}`

/** The model a hosted session runs on, as the host names it. */
export const CodeModel = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** The host's run of a session: one session is one run. */
export const HostedRun = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** Why the host did not start a run: it said no, or it could not be reached in time. */
/**
 * Why a run on the host did not start: the host said no, could not be
 * reached, or the project names an environment or vault the host no longer has.
 */
export const HostedStartFailed = Schema.Literals(["refused", "unreachable", "settings"])
export type HostedStartFailed = typeof HostedStartFailed.Type

/** What the owner may change, one field at a time. */
export const CodeSessionFields = {
	title: CodeTitle,
	project: Schema.NullOr(Id),
}
export const CodeSessionField = Schema.Literals(["title", "project", "archived", "reviewed"])
export type CodeSessionField = typeof CodeSessionField.Type

/** How a session's coding agent stands, as the row keeps it: at work, waiting on its person, idle, or ended. */
export const CodeState = Schema.Literals(["working", "waiting", "idle", "ended"])
export type CodeState = typeof CodeState.Type

/** Why a machine could not start an old session: one word it picked. */
export const CodeStartFailed = Schema.Literals(["tool_missing", "folder_missing", "other"])
export type CodeStartFailed = typeof CodeStartFailed.Type

/** How a running session's coding agent stands: every word of `CodeState` but the last. */
export const CodeStanding = Schema.Literals(["working", "waiting", "idle"])
export type CodeStanding = typeof CodeStanding.Type

/**
 * Why a session ended, said once when it does and never again: it finished its work, failed
 * (its run went away on the host), was stopped by its owner, ran out of budget, ran out of
 * time, or was refused.
 */
export const EndedWhy = Schema.Literals([
	"finished",
	"failed",
	"stopped",
	"at_budget",
	"timed_out",
	"refused",
])
export type EndedWhy = typeof EndedWhy.Type

/**
 * A session's life as answers have always carried it: one variant for everything on the host,
 * with a boolean and a nullable inside it, and two for the terminals sessions once had on a
 * person's machine. Kept as the shape on the wire so a page and a server of different ages
 * read each other; nothing but `CodeLife` below reads it.
 */
const WireLife = Schema.Union([
	Schema.TaggedStruct("Starting", {}),
	Schema.TaggedStruct("NotStarted", { why: Schema.Union([CodeStartFailed, HostedStartFailed]) }),
	Schema.TaggedStruct("Hosted", {
		run: HostedRun,
		ended: Schema.Boolean,
		standing: Schema.NullOr(CodeStanding),
	}),
	Schema.TaggedStruct("Running", {
		terminal: TerminalAddress,
		standing: Schema.NullOr(CodeStanding),
	}),
	Schema.TaggedStruct("Ended", { terminal: TerminalAddress }),
])
type WireLife = typeof WireLife.Type

/**
 * Where a session is in its life, each state its own variant, decided here and nowhere else:
 *
 * - `Starting`: it waits for its run on the agents' host.
 * - `NotStarted`: the host could not start it, and why. Its owner may try again.
 * - `Started`: it has its run; the server has not yet seen how its agent stands.
 * - `Working`, `Waiting`, `Idle`: how its agent stood when the server last saw: at work,
 *   waiting on its person, or at rest. The host alone knows how it stands now.
 * - `Ended`: the host said its run is over. Why is the session's `endedWhy`.
 * - `Retired`: it ran in a terminal on a person's machine, which Kira no longer reaches.
 *   Nothing more happens to it.
 */
const Life = Schema.Union([
	Schema.TaggedStruct("Starting", {}),
	Schema.TaggedStruct("NotStarted", { why: Schema.Union([CodeStartFailed, HostedStartFailed]) }),
	Schema.TaggedStruct("Started", { run: HostedRun }),
	Schema.TaggedStruct("Working", { run: HostedRun }),
	Schema.TaggedStruct("Waiting", { run: HostedRun }),
	Schema.TaggedStruct("Idle", { run: HostedRun }),
	Schema.TaggedStruct("Ended", { run: HostedRun }),
	Schema.TaggedStruct("Retired", { terminal: Schema.NullOr(TerminalAddress) }),
])
type Life = typeof Life.Type

/** A session with its run, by how its agent stands; `Started` before any standing is seen. */
const placed = (run: string, standing: CodeStanding | null): Life => {
	switch (standing) {
		case null: {
			return { _tag: "Started", run } as const
		}
		case "working": {
			return { _tag: "Working", run } as const
		}
		case "waiting": {
			return { _tag: "Waiting", run } as const
		}
		case "idle": {
			return { _tag: "Idle", run } as const
		}
	}
}

const fromWire = (wire: WireLife): Life => {
	switch (wire._tag) {
		case "Starting":
		case "NotStarted": {
			return wire
		}
		case "Hosted": {
			return wire.ended ? { _tag: "Ended", run: wire.run } : placed(wire.run, wire.standing)
		}
		// no machine holds a terminal any more: one that ran and one that ended read the same
		case "Running":
		case "Ended": {
			return { _tag: "Retired", terminal: wire.terminal }
		}
	}
}

const toWire = (life: Life): WireLife => {
	switch (life._tag) {
		case "Starting":
		case "NotStarted": {
			return life
		}
		case "Started": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: null }
		}
		case "Working": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: "working" }
		}
		case "Waiting": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: "waiting" }
		}
		case "Idle": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: "idle" }
		}
		case "Ended": {
			return { _tag: "Hosted", run: life.run, ended: true, standing: null }
		}
		// the wire has no word for a machine's session that never had a terminal but "it didn't start"
		case "Retired": {
			return life.terminal === null
				? { _tag: "NotStarted", why: "other" }
				: { _tag: "Ended", terminal: life.terminal }
		}
	}
}

export const CodeLife = WireLife.pipe(
	Schema.decodeTo(Life, SchemaTransformation.transform({ decode: fromWire, encode: toWire })),
)
export type CodeLife = Life

/** The run of a session that has one, whether or not it is over; null for one that has none. */
export const runIn = (life: CodeLife): string | null => ("run" in life ? life.run : null)

/** How a session's agent stood when the server last saw; null when it has no run going or none was seen. */
export const standingIn = (life: CodeLife): CodeStanding | null => {
	switch (life._tag) {
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "waiting"
		}
		case "Idle": {
			return "idle"
		}
		case "Starting":
		case "NotStarted":
		case "Started":
		case "Ended":
		case "Retired": {
			return null
		}
	}
}

/** Whether its run is going on the host: started, and not over. */
export const isLive = (life: CodeLife): boolean => {
	switch (life._tag) {
		case "Started":
		case "Working":
		case "Waiting":
		case "Idle": {
			return true
		}
		case "Starting":
		case "NotStarted":
		case "Ended":
		case "Retired": {
			return false
		}
	}
}

/** Its run while that run is going on the host; null before it has one and once it is over. */
export const liveRunIn = (life: CodeLife): string | null => (isLive(life) ? runIn(life) : null)

/** Whether nothing more will happen in it: its run is over, or it ran where Kira no longer reaches. */
export const isOver = (life: CodeLife): boolean => life._tag === "Ended" || life._tag === "Retired"

/** A life in the one word a row keeps for it; null before any is kept. */
export const stateIn = (life: CodeLife): CodeState | null => {
	switch (life._tag) {
		case "Starting":
		case "Started": {
			return null
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "waiting"
		}
		case "Idle": {
			return "idle"
		}
		case "NotStarted":
		case "Ended":
		case "Retired": {
			return "ended"
		}
	}
}

/**
 * The life a row's columns hold. One on the host: `checkfu` is its run, `state` how it stands
 * or that it ended, `failure` why it never got a run. One with `machine` set is from when
 * sessions ran on a person's machine: retired, unless that machine said it could not start it.
 */
const lifeOf = (stored: {
	readonly machine: string | null
	readonly terminal: string | null
	readonly state: CodeState | null
	readonly startFailed: CodeStartFailed | null
	readonly checkfu: string | null
	readonly failure: HostedStartFailed | null
}): CodeLife => {
	if (stored.machine !== null) {
		return stored.terminal === null && stored.state === "ended"
			? { _tag: "NotStarted", why: stored.startFailed ?? "other" }
			: { _tag: "Retired", terminal: stored.terminal }
	}
	if (stored.checkfu === null) {
		return stored.failure === null
			? { _tag: "Starting" }
			: { _tag: "NotStarted", why: stored.failure }
	}
	return stored.state === "ended"
		? { _tag: "Ended", run: stored.checkfu }
		: placed(stored.checkfu, stored.state)
}

/**
 * A coding session. It runs on the agents' host. One from before ran in a
 * terminal on its owner's machine with their own coding tool: then `machine`
 * is set and there is no model. Kira holds what it is for and whose it is, never what happened
 * in it. Its prompt, if it has one, is what its agent is asked first.
 */
export const CodeSession = Schema.Struct({
	id: Id,
	owner: Email,
	...CodeSessionFields,
	/** Null when its terminal was opened bare. */
	prompt: Schema.NullOr(CodePrompt),
	harness: CodeHarness,
	/** The machine an old session ran on; null for every session on the agents' host. */
	machine: Schema.NullOr(MachineId),
	/** The model it runs on, on the host; null for the host's first, and on a machine, where the person's own tool picks. */
	model: Schema.NullOr(CodeModel),
	/** Where it is in its life. */
	life: CodeLife,
	/** The message that asked for it, when an agent started it for one that named it; null otherwise, or once that message is purged. */
	askedIn: Schema.NullOr(Schema.String),
	/** The issue it works on, when it was started from one; null otherwise. */
	issue: Schema.NullOr(Id),
	/** Whether its person has looked over what it did, once it ended (ReviewedOnlyOnceEnded). */
	reviewed: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Why it ended, once it has; null before, and for one that ended before Kira kept why. */
	endedWhy: Schema.NullOr(EndedWhy).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type CodeSession = typeof CodeSession.Type

/** A session as the Code list shows it: no prompt. */
export const CodeSessionListed = CodeSession.mapFields(({ prompt: _, ...fields }) => ({
	...fields,
	/** Not started yet because its person already has all their runs going: queued for one to end. */
	waitsForSlot: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
}))
export type CodeSessionListed = typeof CodeSessionListed.Type

/** A session to run on the agents' host. */
export const NewHostedSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	project: Schema.optional(Schema.NullOr(Id)),
	prompt: CodePrompt,
	/** Left out, the host's first model. */
	model: Schema.optional(CodeModel),
	/** The issue it works on: the board checks it and tells the session of it (Board.ts). */
	issue: Schema.optional(Schema.NullOr(Id)),
})
export type NewHostedSession = typeof NewHostedSession.Type

export const CodeSessionFilter = Schema.Struct({
	/** Everyone's sessions, not only the caller's own. */
	everyone: Schema.optional(Schema.Boolean),
	/** Archived sessions too. */
	archived: Schema.optional(Schema.Boolean),
	project: Schema.optional(Schema.NullOr(Id)),
	/** Only the sessions that work on this issue. */
	issue: Schema.optional(Id),
})
export type CodeSessionFilter = typeof CodeSessionFilter.Type

/** A session as its row holds it: its life in three columns. */
const stored = ({ life: _, ...fields }: typeof CodeSession.fields) => ({
	...fields,
	terminal: Schema.NullOr(TerminalAddress),
	state: Schema.NullOr(CodeState),
	startFailed: Schema.NullOr(CodeStartFailed),
	checkfu: Schema.NullOr(HostedRun),
	failure: Schema.NullOr(HostedStartFailed),
	archived: Flag,
	reviewed: Flag,
})
const Row = Schema.Struct(stored(CodeSession.fields))
const ListedRow = Schema.Struct((({ prompt: _, ...fields }) => fields)(stored(CodeSession.fields)))

const COLUMNS =
	"id, owner, title, project, harness, machine, model, checkfu, failure, terminal, state, start_failed AS startFailed, asked_in AS askedIn, issue, ended_why AS endedWhy, reviewed, archived, created_at AS createdAt, updated_at AS updatedAt"

/** Something said to a hosted session that waits for the host. */
const Unsaid = Schema.Struct({
	id: Schema.String,
	session: Schema.String,
	text: Schema.String,
	at: Schema.Int,
})
export type Unsaid = typeof Unsaid.Type

/** How long something said waits for the host before it is dropped: steering goes stale. */
export const SAY_WAITS = 60 * 60 * 1000

const HOUR = 60 * 60 * 1000

/**
 * How long a run on the host may stand one way before it is ended (ActiveHasADeadline): an hour
 * at work, a day waiting on its person, an hour idle. At work or waiting it ran out of time;
 * idle, it had finished. A run not seen to stand any way yet counts as at work.
 */
export const DEADLINES: Readonly<
	Record<CodeStanding, { readonly after: number; readonly why: EndedWhy }>
> = {
	working: { after: HOUR, why: "timed_out" },
	waiting: { after: 24 * HOUR, why: "timed_out" },
	idle: { after: HOUR, why: "finished" },
}

/** The deadline of a run standing this way since `since`: when it is due, and why it would end. */
export const deadlineOf = (standing: CodeStanding | null, since: number) => {
	const rule = DEADLINES[standing ?? "working"]
	return { due: since + rule.after, why: rule.why }
}

/** How many runs one person may have going on the host at once: more wait for one to end. */
export const HOSTED_SLOTS = 3
/** How many waiting sessions one look reads, the oldest first, to share out the free slots. */
const WAITING_LOOKED_AT = 200
/** A hosted session asked for, whose run the host has not been asked to start yet, nor failed to. */
const WAITS_TO_START =
	"bot IS NULL AND machine IS NULL AND checkfu IS NULL AND failure IS NULL AND archived = 0 AND prompt IS NOT NULL"

/** A run on the host that has not ended, whose deadline the clock checks with the host. */
const RUNS_ON_THE_HOST = `bot IS NULL AND machine IS NULL AND checkfu IS NOT NULL AND state IS NOT 'ended'`
/** When such a run is due, in SQL: since its row last moved, by how it stands. */
const DUE_SQL = `updated_at + CASE state WHEN 'waiting' THEN ${DEADLINES.waiting.after} ELSE ${HOUR} END`

/** Whom a change is for: the person, or the person an agent acts for. */
const personOf = (actor: Actor): string => actor.for ?? actor.by

/**
 * A session's seat, when a bot started it from a message: that bot, the thread the message is in
 * (its first message), and the person it is for. Null for a person's own, and for one asked in no
 * message.
 */
const seatOf = (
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
const ownedBy = (owner: Value, actor: Actor) => {
	if (owner !== personOf(actor)) {
		throw refusal("NotYours")
	}
}

export const codeSessionType = (sql: Sql): RecordType => ({
	name: "code_session",
	table: "code_sessions",
	fields: { ...CodeSessionFields, reviewed: Schema.Boolean },
	facts: ["terminal", "checkfu", "failure", "said", "unsent", "ended_why", "asked_by", "thread"],
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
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
	},
	// looked over only once it is over: a session that ran, and ended
	checkChange: (before, field, to) => {
		if (
			field === "reviewed" &&
			to === true &&
			!(before["state"] === "ended" && (before["checkfu"] !== null || before["terminal"] !== null))
		) {
			throw refusal("BadInput", "A session is looked over once it has ended.")
		}
	},
})

/** A row as a session: every row has a life. */
const sessionOf = <R extends typeof ListedRow.Type>({
	terminal,
	state,
	startFailed,
	checkfu,
	failure,
	...row
}: R) => {
	const life = lifeOf({ machine: row.machine, terminal, state, startFailed, checkfu, failure })
	return [{ ...row, life, archived: row.archived === 1, reviewed: row.reviewed === 1 }]
}
export const makeCodeSessions = (sql: Sql, records: Records) => {
	const type = codeSessionType(sql)
	const read = (id: string): CodeSession | undefined => {
		const [row] = rows(
			sql,
			Row,
			`SELECT ${COLUMNS}, prompt FROM code_sessions WHERE id = ? AND bot IS NULL`,
			id,
		)
		return row === undefined ? undefined : sessionOf(row)[0]
	}
	const existing = (id: string): CodeSession => {
		const session = read(id)
		if (session === undefined) {
			throw refusal("NotFound")
		}
		return session
	}
	/**
	 * The hosted sessions waiting to start, oldest first, shared out by free slots: a person
	 * has HOSTED_SLOTS runs going at most, and theirs past that are queued until one ends.
	 * Tending starts the ready ones; screens say which are queued. One walk, so both agree.
	 */
	const allot = () => {
		const free = new Map<string, number>()
		const ready: Array<typeof Row.Type> = []
		const queued = new Set<string>()
		for (const row of rows(
			sql,
			Row,
			`SELECT ${COLUMNS}, prompt FROM code_sessions WHERE ${WAITS_TO_START}
			ORDER BY created_at, id LIMIT ?`,
			WAITING_LOOKED_AT,
		)) {
			const left = free.get(row.owner) ?? HOSTED_SLOTS - slotsTaken(row.owner)
			free.set(row.owner, left - 1)
			if (left > 0) {
				ready.push(row)
			} else {
				queued.add(row.id)
			}
		}
		return { ready, queued }
	}

	/** How many of a person's runs are going on the host: ended or not yet started ones are not. */
	const slotsTaken = (owner: string): number =>
		rows(
			sql,
			Schema.Struct({ taken: Schema.Int }),
			`SELECT COUNT(*) AS taken FROM code_sessions WHERE owner = ? AND ${RUNS_ON_THE_HOST}`,
			owner,
		)[0]?.taken ?? 0
	/**
	 * The session holding a seat now: not archived, not ended, not refused its start. A seat holds
	 * one session at a time (OneSessionPerSeat): asked again there, the bot reaches that one.
	 */
	const seated = (actor: Actor, askedIn: string | null): CodeSession | undefined => {
		const seat = seatOf(sql, actor, askedIn)
		if (seat === null) {
			return undefined
		}
		const [found] = rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			`SELECT id FROM code_sessions
			WHERE thread = ? AND asked_by = ? AND owner = ? AND bot IS NULL AND archived = 0
				AND state IS NOT 'ended' AND failure IS NULL AND start_failed IS NULL
			ORDER BY created_at DESC, id DESC LIMIT 1`,
			seat.thread,
			seat.askedBy,
			personOf(actor),
		)
		return found === undefined ? undefined : read(found.id)
	}
	/**
	 * Whether something may be said to a session now, refused in words if not:
	 * only by its owner or their bot, only to a run on the host that has started
	 * and not ended.
	 */
	const sayable = (id: string, actor: Actor): void => {
		const found = existing(id)
		if (found.owner !== personOf(actor)) {
			throw refusal(
				"NotYours",
				"Only the person who started this session, or their bots, say anything to it.",
			)
		}
		if (found.archived) {
			throw refusal("Archived")
		}
		if (found.machine !== null) {
			throw refusal(
				"BadInput",
				"This session ran on a person's machine: nothing more is said to it.",
			)
		}
		if (runIn(found.life) === null) {
			throw refusal("BadInput", "This session has no run yet. Say it once it has started.")
		}
		if (found.life._tag === "Ended") {
			throw refusal("BadInput", "This session has ended.")
		}
	}
	/** A fact about a hosted session's run, recorded once: what the host said. */
	const learned = (
		id: string,
		field: "checkfu" | "failure",
		to: string,
		actor: Actor,
		key: string,
	) =>
		existing(
			records.once(key, () => {
				const session = existing(id)
				ownedBy(session.owner, actor)
				if (session.archived) {
					throw refusal("Archived")
				}
				if (session.machine !== null) {
					throw refusal("BadInput")
				}
				const run = runIn(session.life)
				if (run !== null) {
					if (field === "checkfu" && run === to) {
						return id
					}
					throw refusal("IdTaken", "This session's run has already started.")
				}
				// Every failed start is recorded, the same reason again too: each is an attempt.
				records.set("code_session", id, field, to, actor, key)
				if (field === "checkfu" && session.life._tag === "NotStarted") {
					records.set("code_session", id, "failure", null, actor, `${key}:cleared`)
				}
				return id
			}),
		)

	return {
		/** The session a bot asked in this message's thread for its person already holds, if any. */
		seated,
		/**
		 * Starts a session on the agents' host, for the caller's person. Started
		 * again with the same id, it answers with the session; someone else's id
		 * is refused. The server then asks the host for a run and records what it
		 * answered (see `attach` and `fail`).
		 */
		host: (
			session: NewHostedSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewHostedSession)(session)) {
						throw refusal("BadInput")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					// asked again in a seat that holds a session: that one, not a second
					const sitting = seated(actor, askedIn)
					if (sitting !== undefined) {
						return sitting.id
					}
					const seat = seatOf(sql, actor, askedIn)
					const project = session.project ?? null
					type.check?.("project", project)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, asked_in, asked_by, thread, issue, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						personOf(actor),
						session.title,
						session.prompt,
						project,
						HOSTED_HARNESS,
						session.model ?? null,
						askedIn,
						seat?.askedBy ?? null,
						seat?.thread ?? null,
						session.issue ?? null,
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project,
							harness: HOSTED_HARNESS,
							model: session.model ?? null,
							...(session.issue === undefined || session.issue === null
								? {}
								: { issue: session.issue }),
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/** Its run started on the host: one run, never another. */
		attach: (id: string, run: string, actor: Actor, key: string): CodeSession =>
			learned(id, "checkfu", run, actor, key),

		/** Its run did not start. Each failed attempt is a line of history; the session may be started again. */
		fail: (id: string, failure: HostedStartFailed, actor: Actor, key: string): CodeSession =>
			learned(id, "failure", failure, actor, key),

		/**
		 * The host said a session's run is over. A reading, as a machine's word
		 * on its terminal is: kept on the session, no line of history. Said
		 * again it changes nothing. Only of a hosted session that has its run.
		 */
		finished: (id: string, at: number, why: EndedWhy): CodeSession => {
			const session = existing(id)
			if (runIn(session.life) === null) {
				throw refusal(
					"BadInput",
					"Only a session with a run on the host can be said to have ended.",
				)
			}
			if (session.life._tag !== "Ended") {
				records.beat()
				// why it ended is said this once: ended, it stays ended for the reason it first gave
				sql.run(
					"UPDATE code_sessions SET state = 'ended', ended_why = ?, updated_at = ? WHERE id = ?",
					why,
					at,
					id,
				)
			}
			return existing(id)
		},

		/**
		 * How a hosted session's agent stands, as the server saw it on the host:
		 * a reading, as `finished` is. Kept on the session with its time, no
		 * line of history; said again it changes nothing. Only the server says
		 * it, and only of a hosted session whose run has not ended.
		 */
		/**
		 * The soonest a run on the host may be past its deadline, by when its row last moved; null
		 * with none running. The host then says how its run truly stands (see `overdue`).
		 */
		nextDeadline: (): number | null =>
			rows(
				sql,
				Schema.Struct({ due: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(${DUE_SQL}) AS due FROM code_sessions WHERE ${RUNS_ON_THE_HOST}`,
			)[0]?.due ?? null,

		/** Runs on the host whose deadline has come by `now`, as far as the board knows: the oldest first. */
		overdue: (now: number, take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt FROM code_sessions
				WHERE ${RUNS_ON_THE_HOST} AND ${DUE_SQL} <= ?
				ORDER BY updated_at, id LIMIT ?`,
				now,
				take,
			).flatMap(sessionOf),

		/**
		 * The host said its run last moved at `at`: its deadline counts from then. A reading, as
		 * `stood` is; never earlier than the row already says.
		 */
		heard: (id: string, at: number): void => {
			sql.run(
				`UPDATE code_sessions SET updated_at = ? WHERE id = ? AND ${RUNS_ON_THE_HOST} AND updated_at < ?`,
				at,
				id,
				at,
			)
		},

		stood: (id: string, standing: CodeStanding, at: number): CodeSession => {
			const session = existing(id)
			if (!isLive(session.life)) {
				throw refusal(
					"BadInput",
					"Only a session with a run on the host that has not ended stands some way.",
				)
			}
			if (standingIn(session.life) !== standing) {
				records.beat()
				sql.run("UPDATE code_sessions SET state = ?, updated_at = ? WHERE id = ?", standing, at, id)
			}
			return existing(id)
		},

		/**
		 * The hosted sessions that wait for a run: started, with no run and no
		 * failed start, the oldest first. Whoever holds the board asks the host
		 * for each one's run; one whose start failed waits for `retry` instead.
		 */
		unstarted: (take: number): ReadonlyArray<CodeSession> =>
			allot().ready.slice(0, take).flatMap(sessionOf),

		/**
		 * The sessions whose run is going on the host, the longest unmoved first: what whoever
		 * holds the board asks the host about, to keep how each stands.
		 */
		live: (take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt FROM code_sessions
				WHERE ${RUNS_ON_THE_HOST} ORDER BY updated_at, id LIMIT ?`,
				take,
			).flatMap(sessionOf),

		/** Whether a session waits to start because its person already has all their runs going. */
		waitsForSlot: (id: string): boolean => allot().queued.has(id),

		/** How many of a person's runs are going on the host now: of HOSTED_SLOTS. */
		slotsTaken: (owner: string): number => slotsTaken(owner),

		/**
		 * Something said to a hosted session's agent after it started, by its
		 * owner's bot: kept only until whoever holds the board sends it to the
		 * host. Its history says who said something and when, never what.
		 */
		say: (
			session: string,
			say: { readonly id: string; readonly text: string },
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					sayable(session, actor)
					sql.run(
						"INSERT INTO code_says (id, session, text, at) VALUES (?, ?, ?, ?)",
						say.id,
						session,
						say.text,
						actor.at,
					)
					records.set("code_session", session, "said", actor.at, actor, key)
					return session
				}),
			),

		sayable,

		/** What waits to be sent to the host, the oldest first, with when it was said. */
		unsaid: (take: number): ReadonlyArray<Unsaid> =>
			rows(
				sql,
				Unsaid,
				"SELECT id, session, text, at FROM code_says ORDER BY at, id LIMIT ?",
				take,
			),

		/** The host took it: it is gone from the board. */
		sent: (say: string): void => {
			sql.run("DELETE FROM code_says WHERE id = ?", say)
		},

		/**
		 * It will not be sent: it waited too long for the host, or its session
		 * ended or went. Gone from the board, with a line in the session's
		 * history that something said was not sent, if the session is still there.
		 */
		dropped: (say: string, actor: Actor): void => {
			const [row] = rows(
				sql,
				Unsaid,
				"SELECT id, session, text, at FROM code_says WHERE id = ?",
				say,
			)
			if (row === undefined) {
				return
			}
			records.once(`unsent:${say}`, () => {
				sql.run("DELETE FROM code_says WHERE id = ?", say)
				if (read(row.session) !== undefined) {
					records.set("code_session", row.session, "unsent", actor.at, actor, `unsent:${say}`)
				}
				return say
			})
		},

		/**
		 * Its owner starts its run again after a failed start: the failure is
		 * put away, so the session waits for a run as a new one does.
		 */
		retry: (id: string, actor: Actor, key: string): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("Archived")
			}
			if (session.machine !== null) {
				throw refusal("BadInput", "This session ran on a machine: nothing starts it again.")
			}
			if (runIn(session.life) !== null) {
				throw refusal("IdTaken", "This session's run has already started.")
			}
			if (session.life._tag !== "NotStarted" || session.prompt === null) {
				throw refusal("BadInput", "This session is still starting.")
			}
			records.once(key, () => {
				records.set("code_session", id, "failure", null, actor, key)
				return id
			})
			return existing(id)
		},

		/**
		 * The sessions asked for in a thread's messages, oldest first, each with
		 * the message it was asked in: what a thread shows under that message.
		 * Archived sessions are left out, as they are from every list.
		 */
		askedInThread: (
			homeType: HomeType,
			home: string,
		): ReadonlyArray<{ readonly message: string; readonly session: string }> =>
			rows(
				sql,
				Schema.Struct({ message: Schema.String, session: Schema.String }),
				`SELECT asked_in AS message, id AS session FROM code_sessions
				WHERE archived = 0 AND bot IS NULL
					AND asked_in IN (SELECT id FROM messages WHERE home_type = ? AND home = ?)
				ORDER BY created_at, id`,
				homeType,
				home,
			),

		/** Renames, moves, archives or restores; see `Records.edit`. Only its owner. */
		edit: (
			id: string,
			field: CodeSessionField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					records.edit("code_session", id, field, was, to, actor, key)
					return id
				}),
			),

		get: (id: string) => read(id),

		/** A page of sessions, newest first: one person's, or everyone's when `owner` is null. */
		list: (
			owner: string | null,
			filter: CodeSessionFilter,
			page: { readonly after?: string; readonly take: number },
		): Page<CodeSessionListed> => {
			// a chat with a bot is a session too, shown with its bot rather than among Code's
			const where: Array<string> = ["bot IS NULL"]
			const binds: Array<Bind> = []
			if (owner !== null) {
				where.push("owner = ?")
				binds.push(owner)
			}
			if (filter.archived !== true) {
				where.push("archived = 0")
			}
			if (filter.project === null) {
				where.push("project IS NULL")
			} else if (filter.project !== undefined) {
				where.push("project = ?")
				binds.push(filter.project)
			}
			if (filter.issue !== undefined) {
				where.push("issue = ?")
				binds.push(filter.issue)
			}
			if (page.after !== undefined) {
				const [at, ...id] = page.after.split(":")
				where.push("(created_at, id) < (?, ?)")
				binds.push(Number(at), id.join(":"))
			}
			const listed = rows(
				sql,
				ListedRow,
				`SELECT ${COLUMNS} FROM code_sessions WHERE ${where.join(" AND ")}
				ORDER BY created_at DESC, id DESC LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = listed.slice(0, page.take)
			const last = held.at(-1)
			const { queued } = allot()
			const sessions: ReadonlyArray<Omit<CodeSessionListed, "waitsForSlot">> =
				held.flatMap(sessionOf)
			return {
				entries: sessions.map((session) => ({ ...session, waitsForSlot: queued.has(session.id) })),
				cursor:
					listed.length > page.take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
			}
		},
	}
}
export type CodeSessions = ReturnType<typeof makeCodeSessions>
