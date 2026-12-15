import { Effect, Schema } from "effect"
import { readable } from "./Channels.ts"
import { CodeReviewed } from "./CodeReviews.ts"
import type { CodeSession } from "./CodeSessions.ts"
import { holdsSecret } from "./MachineWords.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// What people say of a session's changes, line by line, and which of its files each has looked at.
//
// A comment is a record: written, changed and deleted with a line of history, and undone like any.
// Its line never holds the code it quotes. It is kept here until the session's owner sends it to the
// agent, with the others, as one message.
//
// Who reads a session's changes reads what is said of them, and nobody else: every member a hosted
// session's, and only its person one's on their machine (`readable.comment` is the same rule, for
// lines of history and a person's backup).
//
// A viewed mark is one person's own, with no history: which version of a file they looked at. A
// later version of the file is one they have not.

/** COMMENT_MOST: the longest a comment may be. */
export const COMMENT_MOST = 4000
/** QUOTE_MOST: how much of the code a comment is on is kept with it; more is cut, and said to be. */
export const QUOTE_MOST = 2000
/** COMMENTS_A_SESSION: the most comments a session holds. */
export const COMMENTS_A_SESSION = 200
/** SENT_MOST: the longest message a batch of comments makes: as long as a person's own may be. */
export const SENT_MOST = 16_000

const Path = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))
const Line = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
export const CommentText = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(COMMENT_MOST),
)
/** The old text of a file, or the new. */
export const CommentSide = Schema.Literals(["before", "after"])

/** What a comment is on: some lines of a file, or the file. Only a review's finding is on a file. */
export const CommentOn = Schema.Literals(["lines", "file"])
/** FILE_LINE: how a comment on a file is kept where its lines would be: no line has this number. */
const FILE_LINE = 0

/**
 * Where a comment is on its way to the agent:
 *
 * - `Draft`: not sent. It can be changed.
 * - `Sending`: on its way, or sent without word that it arrived. Sending again settles which: the
 *   host takes one batch once.
 * - `Sent`: the host took it.
 */
export const CommentState = Schema.Union([
	Schema.TaggedStruct("Draft", {}),
	Schema.TaggedStruct("Sending", {}),
	Schema.TaggedStruct("Sent", { at: Schema.Int }),
])

export const CodeComment = Schema.Struct({
	id: Id,
	session: Id,
	path: Schema.String,
	/** the lines `from` to `to`, or the file as a whole: then those say nothing, nor does `quoted` */
	on: CommentOn.pipe(Schema.withDecodingDefaultKey(Effect.succeed("lines" as const))),
	side: CommentSide,
	/** the first line it is on, and the last */
	from: Schema.Int,
	to: Schema.Int,
	/** those lines as they were when it was written, QUOTE_MOST characters of them at most */
	quoted: Schema.String,
	/** the lines were longer than what is kept of them */
	cut: Schema.Boolean,
	text: Schema.String,
	by: Schema.String,
	at: Schema.Int,
	state: CommentState,
	/** the review that found it (CodeReviews.ts): an agent's words, not a person's. Null for a person's. */
	review: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type CodeComment = typeof CodeComment.Type

export const NewCodeComment = Schema.Struct({
	id: Id,
	session: Id,
	path: Path,
	side: CommentSide,
	from: Line,
	to: Line,
	/** the code it is on: one character past QUOTE_MOST is enough to say it was cut */
	quoted: Schema.String.check(Schema.isMaxLength(QUOTE_MOST + 1)),
	text: CommentText,
})
export type NewCodeComment = typeof NewCodeComment.Type

export const CodeCommentField = Schema.Literals(["text", "archived"])
export type CodeCommentField = typeof CodeCommentField.Type

/** A file a person looked at, and which version of it: the host's mark for that version. */
export const ViewedFile = Schema.Struct({ path: Schema.String, mark: Schema.String })
export type ViewedFile = typeof ViewedFile.Type
export const ViewedMark = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** What a session's changes have on them: everyone's comments, and the files the reader looked at. */
export const CodeNotes = Schema.Struct({
	comments: Schema.Array(CodeComment),
	viewed: Schema.Array(ViewedFile),
	/** the newest reviews of these changes, the newest first */
	reviews: Schema.Array(CodeReviewed).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type CodeNotes = typeof CodeNotes.Type

/** Who a review's findings are by, in history: SYSTEM_NAMES says it in words. */
const REVIEWER = "reviewer"

/** What a review found, placed: on a line its reviewer was shown, with that code; or on the file. */
export interface Found {
	readonly path: string
	readonly at:
		| {
				readonly _tag: "Line"
				readonly side: typeof CommentSide.Type
				readonly line: number
				readonly quoted: string
		  }
		| { readonly _tag: "File" }
	readonly text: string
}

const Row = Schema.Struct({
	id: Id,
	session: Id,
	path: Schema.String,
	side: CommentSide,
	from: Schema.Int,
	to: Schema.Int,
	quoted: Schema.String,
	cut: Flag,
	text: Schema.String,
	by: Schema.String,
	at: Schema.Int,
	batch: Schema.NullOr(Schema.String),
	sentAt: Schema.NullOr(Schema.Int),
	review: Schema.NullOr(Id),
	archived: Flag,
})
const COLUMNS =
	'id, session, path, side, from_line AS "from", to_line AS "to", quoted, cut, text, by, created_at AS at, batch, sent_at AS sentAt, review, archived'

const shaped = ({ archived: _, batch, sentAt, cut, ...row }: typeof Row.Type): CodeComment => ({
	...row,
	on: row.from === FILE_LINE ? "file" : "lines",
	cut: cut === 1,
	state:
		sentAt !== null
			? { _tag: "Sent", at: sentAt }
			: batch === null
				? { _tag: "Draft" }
				: { _tag: "Sending" },
})

/** The lines as they are kept: cut to QUOTE_MOST, never through the middle of a character. */
const quoteKept = (quoted: string) =>
	quoted.length > QUOTE_MOST
		? { quoted: quoted.slice(0, QUOTE_MOST).replace(/[\uD800-\uDBFF]$/u, ""), cut: 1 }
		: { quoted, cut: 0 }

/** Where a comment is, in words: "src/a.ts, lines 3 to 5 of the old version"; a file's, its path. */
export const commentPlace = (
	comment: Pick<CodeComment, "path" | "on" | "side" | "from" | "to">,
): string =>
	comment.on === "file"
		? comment.path
		: `${comment.path}, ${
				comment.from === comment.to
					? `line ${comment.from}`
					: `lines ${comment.from} to ${comment.to}`
			}${comment.side === "before" ? " of the old version" : ""}`

/** Code in a fence no run of backticks inside it closes. */
const fenced = (code: string): string => {
	const longest = (code.match(/`+/gu) ?? []).reduce((most, run) => Math.max(most, run.length), 2)
	const fence = "`".repeat(longest + 1)
	return `${fence}\n${code.replace(/\n$/u, "")}\n${fence}`
}

/** The one message a batch of comments is sent as: each with its place, its code and what was said. */
export const commentsMessage = (
	comments: ReadonlyArray<
		Pick<CodeComment, "path" | "on" | "side" | "from" | "to" | "quoted" | "cut" | "text"> & {
			readonly review?: string | null
		}
	>,
): string =>
	[
		comments.length === 1 ? "A comment on your changes:" : "Comments on your changes:",
		...comments.map((comment, at) =>
			[
				`${at + 1}. ${commentPlace(comment)}${comment.cut ? " (only the start of the code is here)" : ""}${(comment.review ?? null) === null ? "" : " (found by a review: check it before you act on it)"}`,
				...(comment.on === "file" ? [] : [fenced(comment.quoted)]),
				comment.text,
			].join("\n"),
		),
	].join("\n\n")

/** Whether a person reads a session's changes, and so writes on them. */
const readsChanges = (session: Pick<CodeSession, "machine" | "owner">, actor: Actor): boolean =>
	session.machine === null || session.owner === (actor.for ?? actor.by)

const ON_A_MACHINE = "Only the person whose session this is comments on files on their machine."

export const codeCommentType = (sql: Sql): RecordType => ({
	name: "code_comment",
	table: "code_comments",
	fields: { text: CommentText },
	// its words are its writer's, as a message's are; deleting one, or bringing it back, is anyone's
	mayChange: (comment, actor, field) => {
		const reader = actor.for ?? actor.by
		if (
			!any(
				sql,
				`SELECT 1 FROM code_comments WHERE id = ? AND ${readable.comment()}`,
				comment["id"] ?? null,
				reader,
			)
		) {
			throw refusal("NotYours", ON_A_MACHINE)
		}
		if (field === "text" && comment["by"] !== reader) {
			throw refusal("NotYours", "Only who wrote a comment changes its words.")
		}
	},
	// the agent may have it already: what it was sent stays as it was sent
	checkChange: (comment, field) => {
		if (comment["batch"] === null) {
			return
		}
		if (comment["sent_at"] === null) {
			throw refusal(
				"Changed",
				"This comment is on its way to the agent. Send it again to settle whether it arrived.",
			)
		}
		if (field === "text") {
			throw refusal("Changed", "This comment was sent to the agent. Write another to add to it.")
		}
	},
	belongingTo: (type, id) =>
		type === "code_session"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM code_comments WHERE session = ?",
					id,
				).map((row) => row.id)
			: [],
})

/** Comments on their way: the name the host knows the batch by, and which they are. */
export interface CommentBatch {
	readonly batch: string
	readonly text: string
}

const batchOf = (batch: string, taken: ReadonlyArray<CodeComment>): CommentBatch => ({
	batch,
	text: commentsMessage(taken),
})

export const makeCodeComments = (
	sql: Sql,
	records: Records,
	sessionOf: (id: string) => CodeSession | undefined,
) => {
	/** A session whose changes the caller reads: the only one they write on. */
	const readBy = (id: string, actor: Actor): CodeSession => {
		const session = sessionOf(id)
		if (session === undefined) {
			throw refusal("NotFound")
		}
		if (!readsChanges(session, actor)) {
			throw refusal("NotYours", ON_A_MACHINE)
		}
		return session
	}
	const existing = (id: string): CodeComment => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM code_comments WHERE id = ?`, id)
		if (row === undefined) {
			throw refusal("NotFound", "There's no comment like that.")
		}
		return shaped(row)
	}
	const live = (session: string) =>
		rows(
			sql,
			Row,
			`SELECT ${COLUMNS} FROM code_comments WHERE session = ? AND archived = 0 ORDER BY created_at, id`,
			session,
		)
	return {
		/** A session's comments, oldest first, and the files this reader looked at. None where its changes are not theirs to read. */
		of: (session: string, actor: Actor): Omit<CodeNotes, "reviews"> => {
			const found = sessionOf(session)
			if (found === undefined) {
				throw refusal("NotFound")
			}
			return !readsChanges(found, actor)
				? { comments: [], viewed: [] }
				: {
						comments: live(session).map(shaped),
						viewed: rows(
							sql,
							ViewedFile,
							"SELECT path, mark FROM code_viewed WHERE session = ? AND person = ? ORDER BY path",
							session,
							actor.by,
						),
					}
		},

		/** Writes a comment on some lines of a file a session changed. */
		add: (comment: NewCodeComment, actor: Actor, key: string): CodeComment =>
			existing(
				records.once(key, () => {
					if (readBy(comment.session, actor).archived) {
						throw refusal("Archived")
					}
					if (holdsSecret(comment.path)) {
						throw refusal(
							"BadInput",
							"This file's name says it holds a secret, so Kira keeps nothing of it, nor a comment on it.",
						)
					}
					if (comment.to < comment.from) {
						throw refusal("BadInput", "A comment's last line is not before its first.")
					}
					if (
						rows(
							sql,
							Schema.Struct({ id: Id }),
							"SELECT id FROM code_comments WHERE id = ?",
							comment.id,
						).length > 0
					) {
						throw refusal("IdTaken")
					}
					if (live(comment.session).length >= COMMENTS_A_SESSION) {
						throw refusal(
							"TooMany",
							`A session holds ${COMMENTS_A_SESSION} comments at most. Delete one first.`,
						)
					}
					const { quoted, cut } = quoteKept(comment.quoted)
					sql.run(
						`INSERT INTO code_comments (id, session, path, side, from_line, to_line, quoted, cut, text, by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						comment.id,
						comment.session,
						comment.path,
						comment.side,
						comment.from,
						comment.to,
						quoted,
						cut,
						comment.text,
						actor.for ?? actor.by,
						actor.at,
						actor.at,
					)
					// the line says where it is and what was said: never the code
					records.created(
						"code_comment",
						comment.id,
						{
							session: comment.session,
							path: comment.path,
							line: comment.from,
							text: comment.text,
						},
						actor,
						key,
					)
					return comment.id
				}),
			),

		/**
		 * Keeps what a review found as comments on the session it is of, once for each `call` of its
		 * agent, and counts them on the review. One on a file that holds a secret by its name, or past
		 * what a session holds, is left out. How many were kept.
		 */
		found: (
			review: string,
			findings: ReadonlyArray<Found>,
			call: string,
			at: number,
		): { readonly kept: number } => {
			const session = sessionOf(review)?.reviews ?? null
			if (session === null || sessionOf(session) === undefined) {
				throw refusal("NotFound")
			}
			const actor: Actor = {
				by: REVIEWER,
				kind: "system",
				for: null,
				door: "system",
				at,
				outside: true,
			}
			const idOf = (place: number) =>
				`comment_${call.toLowerCase().replaceAll(/[^0-9a-z]/gu, "")}_${place}`
			records.once(`review:${review}:${call}`, () => {
				const room = Math.max(0, COMMENTS_A_SESSION - live(session).length)
				const kept = findings.filter(({ path }) => !holdsSecret(path)).slice(0, room)
				for (const [place, finding] of kept.entries()) {
					const id = idOf(place)
					const text = finding.text.slice(0, COMMENT_MOST).trimEnd()
					const {
						side,
						line,
						quoted: code,
					} = finding.at._tag === "Line"
						? finding.at
						: { side: "after", line: FILE_LINE, quoted: "" }
					const { quoted, cut } = quoteKept(code)
					sql.run(
						`INSERT INTO code_comments (id, session, path, side, from_line, to_line, quoted, cut, text, by, review, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						id,
						session,
						finding.path,
						side,
						line,
						line,
						quoted,
						cut,
						text,
						actor.by,
						review,
						at,
						at,
					)
					records.created(
						"code_comment",
						id,
						{
							session,
							path: finding.path,
							...(finding.at._tag === "Line" ? { line } : {}),
							text,
							review,
						},
						actor,
						// the first carries the call's own key, so the same call again is known by it
						place === 0 ? `review:${review}:${call}` : `review:${review}:${call}:${place}`,
					)
				}
				sql.run(
					"UPDATE code_sessions SET review_found = COALESCE(review_found, 0) + ? WHERE id = ?",
					kept.length,
					review,
				)
				records.beat()
				return review
			})
			const kept = rows(
				sql,
				Schema.Struct({ id: Id }),
				`SELECT id FROM code_comments WHERE review = ? AND id IN (${findings.map(() => "?").join(", ") || "NULL"})`,
				review,
				...findings.map((_, place) => idOf(place)),
			).length
			return { kept }
		},

		/** Changes a comment's words, deletes it (archives it), or brings it back. */
		edit: (
			id: string,
			field: CodeCommentField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): CodeComment =>
			existing(
				records.once(key, () => {
					readBy(existing(id).session, actor)
					records.edit("code_comment", id, field, was, to, actor, key)
					return id
				}),
			),

		/** The reader looked at this version of a file; with no mark, they are to look again. */
		viewed: (session: string, path: string, mark: string | null, actor: Actor): void => {
			readBy(session, actor)
			if (mark === null) {
				sql.run(
					"DELETE FROM code_viewed WHERE session = ? AND person = ? AND path = ?",
					session,
					actor.by,
					path,
				)
				return
			}
			sql.run(
				`INSERT INTO code_viewed (session, person, path, mark, at) VALUES (?, ?, ?, ?, ?)
				ON CONFLICT (session, person, path) DO UPDATE SET mark = excluded.mark, at = excluded.at`,
				session,
				actor.by,
				path,
				mark,
				actor.at,
			)
		},

		/**
		 * The next comments to send to a session's agent, as one message under one name, or nothing.
		 * A batch sent before without word of how it went is the first again, whole and unchanged, so
		 * the host takes it once. Otherwise as many of `ids` not yet sent as one message holds.
		 */
		claim: (session: string, ids: ReadonlyArray<string>, name: string): CommentBatch | undefined =>
			sql.atomically(() => {
				const waiting = live(session).filter((row) => row.sentAt === null)
				const unsettled = waiting.find((row) => row.batch !== null)?.batch ?? null
				if (unsettled !== null) {
					return batchOf(unsettled, waiting.filter((row) => row.batch === unsettled).map(shaped))
				}
				const taken: Array<CodeComment> = []
				for (const row of waiting) {
					const comment = shaped(row)
					if (!ids.includes(row.id)) {
						continue
					}
					if (taken.length > 0 && commentsMessage([...taken, comment]).length > SENT_MOST) {
						break
					}
					taken.push(comment)
				}
				if (taken.length === 0) {
					return undefined
				}
				for (const { id } of taken) {
					sql.run("UPDATE code_comments SET batch = ? WHERE id = ?", name, id)
				}
				records.beat()
				return batchOf(name, taken)
			}),

		/** The host took a batch. */
		sent: (batch: string, at: number): void => {
			sql.run("UPDATE code_comments SET sent_at = ? WHERE batch = ? AND sent_at IS NULL", at, batch)
			records.beat()
		},

		/**
		 * Its owner's word on what was sent without word that it arrived: they looked at what its agent
		 * was told, and it is there or it is not.
		 */
		settle: (session: string, arrived: boolean, at: number): void =>
			sql.atomically(() => {
				const unsettled = "session = ? AND batch IS NOT NULL AND sent_at IS NULL"
				if (arrived) {
					sql.run(`UPDATE code_comments SET sent_at = ? WHERE ${unsettled}`, at, session)
				} else {
					sql.run(`UPDATE code_comments SET batch = NULL WHERE ${unsettled}`, session)
				}
				records.beat()
			}),

		/** The host said no to a batch: none of it arrived, and its comments can be changed and sent again. */
		refused: (batch: string): void => {
			sql.run("UPDATE code_comments SET batch = NULL WHERE batch = ? AND sent_at IS NULL", batch)
			records.beat()
		},
	}
}
export type CodeComments = ReturnType<typeof makeCodeComments>
