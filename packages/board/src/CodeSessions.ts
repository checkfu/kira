import { Schema } from "effect"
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

/** Which coding agent runs the session on Checkfu. */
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

/** What the owner may change, one field at a time. */
export const CodeSessionFields = {
	title: CodeTitle,
	project: Schema.NullOr(Id),
}
export const CodeSessionField = Schema.Literals(["title", "project", "archived"])
export type CodeSessionField = typeof CodeSessionField.Type

/** A coding session. Kira holds what it is for and whose it is; Checkfu runs it. */
export const CodeSession = Schema.Struct({
	id: Id,
	owner: Email,
	...CodeSessionFields,
	/** Null for sessions from before prompts were kept. */
	prompt: Schema.NullOr(CodePrompt),
	harness: CodeHarness,
	model: CodeModel,
	/** Null until its run has started. */
	checkfu: Schema.NullOr(CheckfuId),
	/** Why its run did not start; null once it has, or while it is starting. */
	failure: Schema.NullOr(CodeStartFailure),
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

export const CodeSessionFilter = Schema.Struct({
	/** Archived sessions too. */
	archived: Schema.optional(Schema.Boolean),
	project: Schema.optional(Schema.NullOr(Id)),
})
export type CodeSessionFilter = typeof CodeSessionFilter.Type

const Row = Schema.Struct({ ...CodeSession.fields, archived: Flag })
const ListedRow = Schema.Struct({ ...CodeSessionListed.fields, archived: Flag })
const COLUMNS =
	"id, owner, title, project, harness, model, checkfu, failure, archived, created_at AS createdAt, updated_at AS updatedAt"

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
	facts: ["checkfu", "failure"],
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

export const makeCodeSessions = (sql: Sql, records: Records) => {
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

		/** A page of a person's sessions, newest first. */
		list: (
			owner: string,
			filter: CodeSessionFilter,
			page: { readonly after?: string; readonly take: number },
		): Page<CodeSessionListed> => {
			const where: Array<string> = ["owner = ?"]
			const binds: Array<Bind> = [owner]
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
				`SELECT ${COLUMNS} FROM code_sessions WHERE ${where.join(" AND ")}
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
