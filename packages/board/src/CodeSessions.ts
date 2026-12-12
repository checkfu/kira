import { Schema } from "effect"
import { MachineId } from "./Machines.ts"
import type { Machines } from "./Machines.ts"
import { personOnly } from "./People.ts"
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

/** Which coding agent runs the session: on Checkfu, or in a terminal on a person's machine. */
export const CodeHarness = Schema.Literals(["pi", "claude-code", "codex"])
export type CodeHarness = typeof CodeHarness.Type

/** The model the agent runs on, as Checkfu names it: "claude-sonnet-5-5". */
export const CodeModel = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** What the person asked for, kept so a failed start can be tried again. */
export const CodePrompt = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000))

/** The Checkfu session that runs it: one Kira session is one Checkfu session. */
export const CheckfuId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** Why Checkfu did not start a run: it said no, or it could not be reached in time. */
export const CodeStartFailure = Schema.Literals(["refused", "unreachable"])
export type CodeStartFailure = typeof CodeStartFailure.Type

/** The coding agents a person runs on their own machine, with their own login. */
export const MachineHarness = Schema.Literals(["claude-code", "codex"])
export type MachineHarness = typeof MachineHarness.Type

/** The terminal a session runs in, as its machine names it: "t7". */
export const TerminalAddress = Schema.String.check(Schema.isPattern(/^[a-z0-9._-]{1,64}$/u))

/** What the owner may change, one field at a time. */
export const CodeSessionFields = {
	title: CodeTitle,
	project: Schema.NullOr(Id),
}
export const CodeSessionField = Schema.Literals(["title", "project", "archived"])
export type CodeSessionField = typeof CodeSessionField.Type

/**
 * A coding session. Kira holds what it is for and whose it is. It runs on
 * Checkfu, or in a terminal on its owner's machine: then `machine` is set,
 * and there is no model or Checkfu run. Its prompt, if it has one, is what its agent is asked first.
 */
/**
 * How a session's coding agent stands in its terminal, as its machine last
 * said: at work, waiting on its person (a question, a permission), idle at
 * its prompt, or ended with its terminal.
 */
export const CodeState = Schema.Literals(["working", "waiting", "idle", "ended"])
export type CodeState = typeof CodeState.Type

/**
 * Why a machine could not start a session: its coding tool is not there, the
 * folder it was to start in is not there, or something else. One word the
 * machine picks; nothing it printed is kept.
 */
export const CodeStartFailed = Schema.Literals(["tool_missing", "folder_missing", "other"])
export type CodeStartFailed = typeof CodeStartFailed.Type

export const CodeSession = Schema.Struct({
	id: Id,
	owner: Email,
	...CodeSessionFields,
	/** Null for sessions from before prompts were kept. */
	prompt: Schema.NullOr(CodePrompt),
	harness: CodeHarness,
	/** Null on a machine: the person's own tool picks its model. */
	model: Schema.NullOr(CodeModel),
	/** Null until its run has started. */
	checkfu: Schema.NullOr(CheckfuId),
	/** The machine it runs on; null when it runs on Checkfu. */
	machine: Schema.NullOr(MachineId),
	/** Its terminal there; null until the machine has started it. */
	terminal: Schema.NullOr(TerminalAddress),
	/** How it stands on its machine; null on Checkfu, and until its machine has said. */
	state: Schema.NullOr(CodeState),
	/** Why its run did not start; null once it has, or while it is starting. */
	failure: Schema.NullOr(CodeStartFailure),
	/** Why its machine could not start it; null if it started, or for one that ended later. */
	startFailed: Schema.NullOr(CodeStartFailed),
	/** The message that asked for it, when an agent started it for one that named it; null otherwise, or once that message is purged. */
	askedIn: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type CodeSession = typeof CodeSession.Type

/** A session as the Code list shows it: no prompt. */
export const CodeSessionListed = CodeSession.mapFields(({ prompt: _, ...fields }) => fields)
export type CodeSessionListed = typeof CodeSessionListed.Type

export const NewCodeSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	prompt: CodePrompt,
	project: Schema.optional(Schema.NullOr(Id)),
	harness: CodeHarness,
	model: CodeModel,
})
export type NewCodeSession = typeof NewCodeSession.Type

/** A session to run in a terminal on one of the caller's own machines. */
export const NewMachineSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	project: Schema.optional(Schema.NullOr(Id)),
	machine: MachineId,
	harness: MachineHarness,
	/** What to ask its coding agent first, when the person wrote it in Kira. Left out, the terminal opens bare. */
	prompt: Schema.optional(CodePrompt),
})
export type NewMachineSession = typeof NewMachineSession.Type

/** How to reach a session's terminal, and whether the caller may type into it. */
export const CodeTerminal = Schema.Struct({
	machine: MachineId,
	terminal: TerminalAddress,
	steer: Schema.Boolean,
})
export type CodeTerminal = typeof CodeTerminal.Type

export const CodeSessionFilter = Schema.Struct({
	/** Everyone's sessions, not only the caller's own. */
	everyone: Schema.optional(Schema.Boolean),
	/** Archived sessions too. */
	archived: Schema.optional(Schema.Boolean),
	project: Schema.optional(Schema.NullOr(Id)),
})
export type CodeSessionFilter = typeof CodeSessionFilter.Type

const Row = Schema.Struct({ ...CodeSession.fields, archived: Flag })
const ListedRow = Schema.Struct({ ...CodeSessionListed.fields, archived: Flag })
const COLUMNS =
	"id, owner, title, project, harness, model, checkfu, machine, terminal, state, failure, start_failed AS startFailed, asked_in AS askedIn, archived, created_at AS createdAt, updated_at AS updatedAt"

/** Whom a change is for: the person, or the person an agent acts for. */
const personOf = (actor: Actor): string => actor.for ?? actor.by

/** Only the person who started a session, or an agent acting for them, may change it. */
const ownedBy = (owner: Value, actor: Actor) => {
	if (owner !== personOf(actor)) {
		throw refusal("NotYours")
	}
}

export const codeSessionType = (sql: Sql): RecordType => ({
	name: "code_session",
	table: "code_sessions",
	fields: CodeSessionFields,
	facts: ["checkfu", "failure", "terminal"],
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
		) {
			throw refusal("NotFound", "There is no project like that to put this in.")
		}
	},
	mayChange: (record, actor) => ownedBy(record["owner"] ?? null, actor),
})

export const makeCodeSessions = (sql: Sql, records: Records, machines: Machines) => {
	const type = codeSessionType(sql)
	const read = (id: string): CodeSession | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS}, prompt FROM code_sessions WHERE id = ?`, id)
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
	}
	const existing = (id: string): CodeSession => {
		const session = read(id)
		if (session === undefined) {
			throw refusal("NotFound")
		}
		return session
	}
	/** A fact about the session's run, recorded once: what Checkfu said. */
	const learned = (
		id: string,
		field: "checkfu" | "failure",
		to: Value,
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
				if (session.checkfu !== null) {
					if (field === "checkfu" && session.checkfu === to) {
						return id
					}
					throw refusal("IdTaken", "This session's run has already started.")
				}
				// Every failed start is recorded, the same reason again too: each is an attempt.
				if (field === "failure" || session.checkfu !== to) {
					records.set("code_session", id, field, to, actor, key)
				}
				if (field === "checkfu" && session.failure !== null) {
					records.set("code_session", id, "failure", null, actor, `${key}:cleared`)
				}
				return id
			}),
		)

	return {
		/**
		 * Starts a session for the caller's person. Started again with the same
		 * id, it answers with the session; someone else's id is refused. The
		 * server then asks Checkfu for a run and records what it answered.
		 */
		start: (session: NewCodeSession, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewCodeSession)(session)) {
						throw refusal("BadInput")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					const project = session.project ?? null
					type.check?.("project", project)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						personOf(actor),
						session.title,
						session.prompt,
						project,
						session.harness,
						session.model,
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						session.id,
						{ title: session.title, project, harness: session.harness, model: session.model },
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Starts a session in a terminal on one of the person's own machines.
		 * Only a person, and only on a machine that is theirs and still stands.
		 * The machine then starts its terminal and says which (see `placed`).
		 */
		open: (
			session: NewMachineSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewMachineSession)(session)) {
						throw refusal("BadInput")
					}
					// a person's own machine; or, for an agent, a standing machine of the person it acts for
					const mine =
						actor.kind === "agent"
							? machines.of(personOf(actor)).some((machine) => machine.id === session.machine)
							: machines.open(session.machine, actor).steer
					if (!mine) {
						throw refusal("NotYours", "A session runs on your own machine, not someone else's.")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					const project = session.project ?? null
					const prompt = session.prompt ?? null
					type.check?.("project", project)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, machine, asked_in, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						// an agent's session is its person's: it runs on their machine, with their tools
						personOf(actor),
						session.title,
						prompt,
						project,
						session.harness,
						session.machine,
						askedIn,
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						session.id,
						{ title: session.title, project, harness: session.harness, machine: session.machine },
						actor,
						key,
					)
					return session.id
				}),
			),

		/** Its machine started its terminal: one terminal, never another. */
		placed: (id: string, terminal: string, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					const session = existing(id)
					ownedBy(session.owner, actor)
					if (session.machine === null || !Schema.is(TerminalAddress)(terminal)) {
						throw refusal("BadInput")
					}
					if (session.terminal !== null && session.terminal !== terminal) {
						throw refusal("IdTaken", "This session already has its terminal.")
					}
					if (session.terminal === null) {
						records.set("code_session", id, "terminal", terminal, actor, key)
					}
					return id
				}),
			),

		/**
		 * Its machine says how its coding agent stands. A reading, not a change
		 * anyone made: it is kept on the session and writes no history. Once a
		 * session has ended it stays ended.
		 */
		told: (
			id: string,
			state: CodeState,
			actor: Actor,
			at: number,
			/** Why it could not start, said with "ended" before there is a terminal; a machine that says none means "other". */
			why?: CodeStartFailed,
		): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.machine === null || !Schema.is(CodeState)(state)) {
				throw refusal("BadInput")
			}
			// before its terminal, the one thing a machine can say is that it could not start it
			if (session.terminal === null && state !== "ended") {
				throw refusal("BadInput")
			}
			if (session.state !== state && session.state !== "ended") {
				sql.run(
					"UPDATE code_sessions SET state = ?, start_failed = ?, updated_at = ? WHERE id = ?",
					state,
					// only a start that never got its terminal failed to start
					session.terminal === null && state === "ended" ? (why ?? "other") : null,
					at,
					id,
				)
			}
			return existing(id)
		},

		/**
		 * The one way to a terminal: through its session. Anyone in the
		 * workspace may watch; only the person who owns both the session and
		 * its machine may type. A terminal that is no session's has no way in,
		 * and a session whose machine was revoked is closed to everyone.
		 */
		terminalOf: (id: string, actor: Actor): CodeTerminal => {
			// a person's to ask, never an agent's: refused before anything is said of the session
			personOnly("Machine", actor)
			const session = read(id)
			// an archived session is put away: nobody looks at its terminal
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			const { machine, steer } = machines.open(session.machine, actor)
			if (session.terminal === null) {
				throw refusal("Unavailable", "This session's terminal is still starting.")
			}
			return {
				machine: machine.id,
				terminal: session.terminal,
				steer: steer && session.owner === actor.by,
			}
		},

		/**
		 * The live sessions on a machine, oldest first, for the machine's own line:
		 * the terminals it is to start, and the ones it may show.
		 */
		onMachine: (machine: string): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt FROM code_sessions WHERE machine = ? AND archived = 0
				ORDER BY created_at, id`,
				machine,
			).map((row) => ({ ...row, archived: false })),

		/**
		 * Every live session on a machine that still stands, with its terminal
		 * once it has one. What the server reads after each change: a session with
		 * no terminal is owed one, and a line to a session no longer here is closed.
		 */
		live: (): ReadonlyArray<{
			readonly session: string
			readonly machine: string
			readonly terminal: string | null
		}> =>
			rows(
				sql,
				Schema.Struct({
					session: Schema.String,
					machine: Schema.String,
					terminal: Schema.NullOr(Schema.String),
				}),
				`SELECT s.id AS session, s.machine, s.terminal FROM code_sessions s
				JOIN machines m ON m.id = s.machine AND m.revoked_at IS NULL
				WHERE s.archived = 0 ORDER BY s.created_at, s.id`,
			),

		/** Its run started on Checkfu: one Checkfu session, never another. */
		attach: (id: string, checkfu: string, actor: Actor, key: string): CodeSession =>
			learned(id, "checkfu", checkfu, actor, key),

		/** Its run did not start. Each failed attempt is a line of history; the session may be started again. */
		fail: (id: string, failure: CodeStartFailure, actor: Actor, key: string): CodeSession =>
			learned(id, "failure", failure, actor, key),

		/**
		 * Whether its owner may start its run again: it is theirs, not archived,
		 * and its last start failed. Answers the session for the server to start.
		 */
		retry: (id: string, actor: Actor): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("Archived")
			}
			if (session.checkfu !== null) {
				throw refusal("IdTaken", "This session's run has already started.")
			}
			if (session.failure === null || session.prompt === null) {
				throw refusal("BadInput", "This session is still starting.")
			}
			return session
		},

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
			const where: Array<string> = []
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
			if (page.after !== undefined) {
				const [at, ...id] = page.after.split(":")
				where.push("(created_at, id) < (?, ?)")
				binds.push(Number(at), id.join(":"))
			}
			const listed = rows(
				sql,
				ListedRow,
				`SELECT ${COLUMNS} FROM code_sessions${where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`}
				ORDER BY created_at DESC, id DESC LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = listed.slice(0, page.take)
			const last = held.at(-1)
			return {
				entries: held.map((row) => ({ ...row, archived: row.archived === 1 })),
				cursor:
					listed.length > page.take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
			}
		},
	}
}
export type CodeSessions = ReturnType<typeof makeCodeSessions>
