import { MachineTool, SessionState, StartFailed, TerminalAddress } from "./MachineWords.ts"
import { Schema } from "effect"
import { MachineId } from "./Machines.ts"
import type { Machines } from "./Machines.ts"
import type { HomeType } from "./Messages.ts"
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

/** What its coding agent is asked first, when the person wrote it in Kira. */
export const CodePrompt = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000))

/**
 * The words a machine and Kira say to each other are in MachineWords, which
 * the wire's declaration of a machine's calls is written in: what a machine
 * sends cannot drift from what the board keeps.
 */

/** The coding agents a person runs on their own machine, with their own login. */
export const MachineHarness = MachineTool
export type MachineHarness = typeof MachineHarness.Type

export { TerminalAddress }

/** What the owner may change, one field at a time. */
export const CodeSessionFields = {
	title: CodeTitle,
	project: Schema.NullOr(Id),
}
export const CodeSessionField = Schema.Literals(["title", "project", "archived"])
export type CodeSessionField = typeof CodeSessionField.Type

/**
 * How a session's coding agent stands in its terminal, as its machine last
 * said: at work, waiting on its person (a question, a permission), idle at
 * its prompt, or ended with its terminal.
 */
export const CodeState = SessionState
export type CodeState = typeof CodeState.Type

/**
 * Why a machine could not start a session: its coding tool is not there, the
 * folder it was to start in is not there, or something else. One word the
 * machine picks; nothing it printed is kept.
 */
export const CodeStartFailed = StartFailed
export type CodeStartFailed = typeof CodeStartFailed.Type

/** How a running session's coding agent stands: every word of `CodeState` but the last. */
export const CodeStanding = Schema.Literals(["working", "waiting", "idle"])
export type CodeStanding = typeof CodeStanding.Type

/**
 * Where a session is in its life, decided here and nowhere else:
 * its machine has not started it yet; its machine could not start it, and why;
 * it has its terminal, and its agent stands some way there (null until the
 * machine first says); or its terminal has ended.
 */
export const CodeLife = Schema.Union([
	Schema.TaggedStruct("Starting", {}),
	Schema.TaggedStruct("NotStarted", { why: CodeStartFailed }),
	Schema.TaggedStruct("Running", {
		terminal: TerminalAddress,
		standing: Schema.NullOr(CodeStanding),
	}),
	Schema.TaggedStruct("Ended", { terminal: TerminalAddress }),
])
export type CodeLife = typeof CodeLife.Type

/** A session's terminal, once it has one. */
export const terminalIn = (life: CodeLife): string | null =>
	life._tag === "Running" || life._tag === "Ended" ? life.terminal : null

/** A life in the word a machine would say for it; null before a machine has said any. */
export const stateIn = (life: CodeLife): CodeState | null =>
	life._tag === "Starting" ? null : life._tag === "Running" ? life.standing : "ended"

/**
 * The life three columns hold: `terminal` and `state` as the machine's two
 * reports left them, `start_failed` beside a start that never got its terminal.
 * Nothing here writes any other combination; one that is found is no life.
 */
const lifeOf = (stored: {
	readonly terminal: string | null
	readonly state: CodeState | null
	readonly startFailed: CodeStartFailed | null
}): CodeLife | undefined => {
	if (stored.terminal === null) {
		return stored.state === null
			? { _tag: "Starting" }
			: stored.state === "ended"
				? { _tag: "NotStarted", why: stored.startFailed ?? "other" }
				: undefined
	}
	return stored.state === "ended"
		? { _tag: "Ended", terminal: stored.terminal }
		: { _tag: "Running", terminal: stored.terminal, standing: stored.state }
}

/**
 * A coding session: a terminal on its owner's machine, running their own
 * coding tool. Kira holds what it is for and whose it is, never what the
 * terminal showed. Its prompt, if it has one, is what its agent is asked first.
 */
export const CodeSession = Schema.Struct({
	id: Id,
	owner: Email,
	...CodeSessionFields,
	/** Null when its terminal was opened bare. */
	prompt: Schema.NullOr(CodePrompt),
	harness: MachineHarness,
	/** The machine it runs on. */
	machine: MachineId,
	/** Where it is in its life on that machine. */
	life: CodeLife,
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

/** A session to run in a terminal on one of the caller's own machines. */
export const NewCodeSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	project: Schema.optional(Schema.NullOr(Id)),
	machine: MachineId,
	harness: MachineHarness,
	/** What to ask its coding agent first, when the person wrote it in Kira. Left out, the terminal opens bare. */
	prompt: Schema.optional(CodePrompt),
})
export type NewCodeSession = typeof NewCodeSession.Type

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

/** A session as its row holds it: its life in three columns. */
const stored = ({ life: _, ...fields }: typeof CodeSession.fields) => ({
	...fields,
	terminal: Schema.NullOr(TerminalAddress),
	state: Schema.NullOr(CodeState),
	startFailed: Schema.NullOr(CodeStartFailed),
	archived: Flag,
})
const Row = Schema.Struct(stored(CodeSession.fields))
const ListedRow = Schema.Struct((({ prompt: _, ...fields }) => fields)(stored(CodeSession.fields)))

const COLUMNS =
	"id, owner, title, project, harness, machine, terminal, state, start_failed AS startFailed, asked_in AS askedIn, archived, created_at AS createdAt, updated_at AS updatedAt"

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
	facts: ["terminal"],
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

export const makeCodeSessions = (
	sql: Sql,
	records: Records,
	machines: Machines,
	said: (line: string) => void = () => {},
) => {
	const type = codeSessionType(sql)
	/** A row as a session; none, and a line said of it by its id, when its columns hold no life. */
	const sessionOf = <R extends typeof ListedRow.Type>({
		terminal,
		state,
		startFailed,
		...row
	}: R) => {
		const life = lifeOf({ terminal, state, startFailed })
		if (life === undefined) {
			said(`code session ${row.id} was left out: it has no terminal, yet its state is "${state}"`)
			return []
		}
		return [{ ...row, life, archived: row.archived === 1 }]
	}
	const read = (id: string): CodeSession | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS}, prompt FROM code_sessions WHERE id = ?`, id)
		return row === undefined ? undefined : sessionOf(row)[0]
	}
	const existing = (id: string): CodeSession => {
		const session = read(id)
		if (session === undefined) {
			throw refusal("NotFound")
		}
		return session
	}
	return {
		/**
		 * Starts a session in a terminal on one of the person's own machines.
		 * Only a person, and only on a machine that is theirs and still stands.
		 * The machine then starts its terminal and says which (see `placed`).
		 */
		start: (
			session: NewCodeSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewCodeSession)(session)) {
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
					if (!Schema.is(TerminalAddress)(terminal)) {
						throw refusal("BadInput")
					}
					switch (session.life._tag) {
						case "Starting":
							records.set("code_session", id, "terminal", terminal, actor, key)
							return id
						// it was said not to have started: there is no terminal to give it now
						case "NotStarted":
							throw refusal("BadInput")
						case "Running":
						case "Ended":
							if (session.life.terminal !== terminal) {
								throw refusal("IdTaken", "This session already has its terminal.")
							}
							return id
					}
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
			if (!Schema.is(CodeState)(state)) {
				throw refusal("BadInput")
			}
			// only a state that differs is written, and only then do pages read again
			const say = (startFailed: CodeStartFailed | null) => {
				records.beat()
				sql.run(
					"UPDATE code_sessions SET state = ?, start_failed = ?, updated_at = ? WHERE id = ?",
					state,
					startFailed,
					at,
					id,
				)
			}
			switch (session.life._tag) {
				// before its terminal, the one thing a machine can say is that it could not start it
				case "Starting":
					if (state !== "ended") {
						throw refusal("BadInput")
					}
					say(why ?? "other")
					break
				case "NotStarted":
					if (state !== "ended") {
						throw refusal("BadInput")
					}
					break
				case "Running":
					if (state !== session.life.standing) {
						say(null)
					}
					break
				// once ended it stays ended
				case "Ended":
					break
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
			if (session === undefined || session.archived) {
				throw refusal("NotFound")
			}
			const { machine, steer } = machines.open(session.machine, actor)
			const terminal = terminalIn(session.life)
			if (terminal === null) {
				throw refusal("Unavailable", "This session's terminal is still starting.")
			}
			return {
				machine: machine.id,
				terminal,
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
			).flatMap(sessionOf),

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
				WHERE archived = 0
					AND asked_in IN (SELECT id FROM messages WHERE home_type = ? AND home = ?)
				ORDER BY created_at, id`,
				homeType,
				home,
			),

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
				entries: held.flatMap(sessionOf),
				cursor:
					listed.length > page.take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
			}
		},
	}
}
export type CodeSessions = ReturnType<typeof makeCodeSessions>
