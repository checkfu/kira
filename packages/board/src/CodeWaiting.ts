import { Schema } from "effect"
import { AttachedItems } from "./Attached.ts"
import { CARRY_ON_NOTE, PLAN_IS_BACK } from "./CarryOn.ts"
import { PLAN_LIMIT } from "./CodeFeed.ts"
import { isPutAway, reachedBy } from "./BotReach.ts"
import { MAY_ACT_NOW } from "./Bots.ts"
import type { CodeSession } from "./CodeSessions.ts"
import { refusal } from "./Refused.ts"
import {
	keptJson,
	KeptWith,
	KeptWithColumn,
	KnownNote,
	SentFiles,
	withAttached,
} from "./SentWith.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

// What a person wrote to a session whose agent was busy, kept until it can be sent: the same for a
// session on the agents' host, one on a machine, and a bot's chat, which is why nothing here asks
// which. kira holds it, so it can be read and taken back until the moment it goes, and nothing waits
// in a machine's memory or in the agent service, which lists and deletes nothing it holds.
//
// A message is sent once. It is claimed in the one step that picks it (`sending_at`), and is sent
// under a name of its own (`kira-waiting-<id>`), which the host takes once however often it is sent.
// One whose end is not known stays claimed: it is shown as maybe sent, and only its person sends it
// again. Words that wait are theirs: they are not logged, and no line of history is made of them.

/** WAITING_MOST: the most messages a session holds waiting. */
export const WAITING_MOST = 8
/** WAITING_TEXT_MOST: the longest a waiting message may be: as long as one sent at once. */
export const WAITING_TEXT_MOST = 16_000
/**
 * UNSURE_AFTER: how long a message claimed with no word of its end is on its way, in ms; then it is
 * not known. Longer than a machine is given to answer (SAY_WAIT in apps/server/src/Machine.ts).
 */
export const UNSURE_AFTER = 75_000

/**
 * RESUME_LATE_MOST: how long after its time a session still goes on by itself, in ms. Its machine may
 * be asleep then; past this its person is told instead, and no agent starts when nobody expects it.
 */
export const RESUME_LATE_MOST = 60 * 60_000

/**
 * Why a message is not sent by itself: its machine was away as it was written, or no longer ran the
 * agent (`offline`); or its bot is at its monthly limit (`limit`), until that is raised that month.
 */
export const WaitingHeld = Schema.Literals(["offline", "limit"])
export type WaitingHeld = typeof WaitingHeld.Type

/**
 * Where a message is: `Waiting` for the agent to rest; `Offline`, written while its machine
 * was away, or for an agent that is gone, and its owner's to send; `Sending`, claimed, and if it stays so, maybe sent.
 */
const WaitingState = Schema.Literals(["Waiting", "Offline", "Sending"])
type WaitingState = typeof WaitingState.Type

export const WaitingMessage = Schema.Struct({
	id: Id,
	session: Id,
	text: Schema.String,
	by: Schema.String,
	at: Schema.Int,
	held: Schema.NullOr(WaitingHeld),
	/** when it was claimed to be sent: null before, and after it was put back */
	sendingAt: Schema.NullOr(Schema.Int),
	state: WaitingState,
	/** what goes with its words: the files its person sent with it */
	sentWith: Schema.NullOr(KeptWith),
	/** kira's own word to go on after a plan's limit, and when it goes: null for every other message */
	notBefore: Schema.NullOr(Schema.Int),
})
export type WaitingMessage = typeof WaitingMessage.Type

const NewWaiting = Schema.Struct({
	id: Id,
	session: Id,
	text: Schema.String,
	held: Schema.optional(WaitingHeld),
	attached: Schema.optional(SentFiles),
	/** what kira read of what its words name, to go with it (Attached.ts) */
	read: Schema.optional(AttachedItems),
	/** set when its words are not its person's: a connected app's to a bot (BotAsks.ts) */
	kira: Schema.optional(KnownNote),
})
type NewWaiting = typeof NewWaiting.Type

/** The last thing that says whether a session is stopped at its plan's limit. */
const StopRow = Schema.Struct({
	seq: Schema.Int,
	payload: Schema.fromJsonString(
		Schema.Struct({
			kind: Schema.NullOr(Schema.String),
			resets: Schema.optional(Schema.NullOr(Schema.Int)),
		}),
	),
})

const Row = Schema.Struct({
	id: Id,
	session: Id,
	text: Schema.String,
	by: Schema.String,
	at: Schema.Int,
	held: Schema.NullOr(WaitingHeld),
	sendingAt: Schema.NullOr(Schema.Int),
	sentWith: KeptWithColumn,
	notBefore: Schema.NullOr(Schema.Int),
})
const COLUMNS =
	"id, session, text, by, at, held, sending_at AS sendingAt, sent_with AS sentWith, not_before AS notBefore"

const shaped = (row: typeof Row.Type): WaitingMessage => ({
	...row,
	state: row.sendingAt !== null ? "Sending" : row.held === null ? "Waiting" : "Offline",
})

/** SOON: how long after a message was written its agent's rest is looked for closely, in ms. */
export const SOON = 60_000

/** The go-ahead a plan's approval leaves for its agent's next turn: one for each plan proposed. */
const GO_AHEAD = "go_ahead_"
export const editableWaiting = (message: Pick<WaitingMessage, "id" | "state">) =>
	message.state === "Waiting" && !message.id.startsWith(GO_AHEAD)

const checkedText = (text: string) => {
	if (text.trim() === "" || text.length > WAITING_TEXT_MOST) {
		throw refusal("BadInput", `A message is one to ${WAITING_TEXT_MOST} characters long.`)
	}
}

/** What tells a session how one it started stands: the newest word on each of those waits, and no other. */
const FROM_HELPER = "helper_"

/** An agent's words as the agent that reads them is given them: they are never taken for its person's. */
export const saidByAgent = (name: string, text: string): string =>
	`[From ${name}, an agent, not from your person.]\n\n${text}`

/** The agent's own words of those, for a page that says beside them who said them. */
export const wordsOfAgent = (said: string): string =>
	said.replace(/^\[From [^\n]+, an agent, not from your person\.\]\n\n/u, "")

type Destination = Pick<CodeSession, "owner" | "archived"> &
	Partial<Pick<CodeSession, "life" | "limitStop" | "endAskedAt">>

const goAheadOf = (session: string, ask: string): string => `${GO_AHEAD}${session}_${ask}`

/** The name the host knows one message by: sent under it again, it is taken once. */
export const waitingName = (id: string): string => `kira-waiting-${id}`

export const makeCodeWaiting = (
	sql: Sql,
	/** a session, or a bot's chat: whose it is, and whether it is put away */
	sessionOf: (id: string) => Destination | undefined,
) => {
	/** The caller's own session: only its owner writes to it, reads or takes back what waits. */
	const ownedBy = (id: string, actor: Actor): Destination => {
		const session = sessionOf(id)
		if (session === undefined || session.owner !== personFor(actor)) {
			throw refusal("NotFound")
		}
		return session
	}
	const queued = (session: string) =>
		rows(
			sql,
			Row,
			// a plan's go-ahead is first: what else was written is read by an agent that has begun on it
			`SELECT ${COLUMNS} FROM code_waiting WHERE session = ? AND not_before IS NULL ORDER BY id GLOB ? DESC, at, rowid`,
			session,
			`${GO_AHEAD}*`,
		).map(shaped)
	const one = (id: string) =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM code_waiting WHERE id = ?`, id).map(shaped)[0]
	/** Something else is said to the agent, or its person called it off: it does not go on by itself. */
	const noResume = (session: string): void => {
		sql.run("DELETE FROM code_waiting WHERE session = ? AND not_before IS NOT NULL", session)
	}
	return {
		/**
		 * A session stopped at its plan's limit is to go on by itself once the plan can be used again:
		 * its person's press, for the stop they were shown, which began again at `resets`. Named after
		 * that stop, so however often it is asked for or sent, its machine takes it once.
		 */
		resume: (session: string, resets: number, actor: Actor): void =>
			sql.atomically(() => {
				const found = ownedBy(session, actor)
				if (found.archived) {
					throw refusal("Archived")
				}
				const [last] = rows(
					sql,
					StopRow,
					`SELECT seq, payload FROM session_events WHERE session = ?
					AND type IN ('user.message', 'session.error', 'session.started_over') ORDER BY seq DESC LIMIT 1`,
					session,
				)
				if (
					last?.payload.kind !== PLAN_LIMIT ||
					last.payload.resets !== resets ||
					found.endAskedAt !== null ||
					found.life?._tag !== "Terminal" ||
					found.life.standing !== "idle"
				) {
					throw refusal("Changed", "The session isn't stopped at that limit any more.")
				}
				sql.run(
					`INSERT INTO code_waiting (id, session, text, by, at, sent_with, not_before)
					VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
					`resume_${session}_${last.seq}`,
					session,
					PLAN_IS_BACK,
					found.owner,
					actor.at,
					keptJson({ kira: CARRY_ON_NOTE }),
					Math.max(resets, actor.at),
				)
			}),

		/** Its person calls that off. Not once it is on its way: that would say what is not so. */
		noResume: (session: string, actor: Actor): void =>
			sql.atomically(() => {
				ownedBy(session, actor)
				const going = rows(
					sql,
					Row,
					`SELECT ${COLUMNS} FROM code_waiting WHERE session = ? AND not_before IS NOT NULL`,
					session,
				)[0]?.sendingAt
				if (typeof going === "number" && actor.at - going < UNSURE_AFTER) {
					throw refusal("Changed", "It is going on now. Stop it instead.")
				}
				noResume(session)
			}),

		/** Every session that is to go on by itself, the soonest first. */
		resumes: (): ReadonlyArray<WaitingMessage & { readonly notBefore: number }> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM code_waiting WHERE not_before IS NOT NULL ORDER BY not_before, id`,
			).flatMap((row) =>
				row.notBefore === null ? [] : [{ ...shaped(row), notBefore: row.notBefore }],
			),

		/** What waits for a session's agent, oldest first. Its owner's to read. */
		list: (session: string, actor: Actor): ReadonlyArray<WaitingMessage> => {
			ownedBy(session, actor)
			return queued(session)
		},

		/** One message, for its owner. */
		get: (id: string, actor: Actor): WaitingMessage => {
			const found = one(id)
			if (found === undefined) {
				throw refusal("NotFound", "It isn't waiting any more: the agent has it.")
			}
			ownedBy(found.session, actor)
			return found
		},

		edit: (
			edit: {
				readonly session: string
				readonly id: string
				readonly was: string
				readonly text: string
				readonly read: typeof AttachedItems.Type
			},
			actor: Actor,
		): void =>
			sql.atomically(() => {
				const session = ownedBy(edit.session, actor)
				const found = one(edit.id)
				if (
					session.life === undefined ||
					found === undefined ||
					found.session !== edit.session ||
					found.by !== personFor(actor)
				) {
					throw refusal("NotFound", "The message is no longer waiting.")
				}
				if (
					session.archived ||
					session.limitStop !== null ||
					session.life._tag === "Ended" ||
					session.life._tag === "Closed" ||
					!editableWaiting(found) ||
					found.sentWith?.kira !== undefined ||
					found.text !== edit.was
				) {
					throw refusal(
						"Changed",
						"The message changed or is already on its way. Check the queue before sending anything else.",
					)
				}
				checkedText(edit.text)
				const files = found.sentWith?.files
				const sent =
					files === undefined && edit.read.length === 0
						? null
						: keptJson(withAttached(files === undefined ? {} : { files }, edit.read))
				sql.run(
					"UPDATE code_waiting SET text = ?, sent_with = ? WHERE id = ?",
					edit.text,
					sent,
					edit.id,
				)
			}),

		/** Puts a message to wait behind those already there. */
		add: (message: NewWaiting, actor: Actor): WaitingMessage =>
			sql.atomically(() => {
				const session = ownedBy(message.session, actor)
				if (session.archived) {
					throw refusal("Archived")
				}
				// one its person had left for a new conversation is gone on in
				sql.run("UPDATE code_sessions SET main = NULL WHERE id = ? AND main = 0", message.session)
				checkedText(message.text)
				noResume(message.session)
				if (one(message.id) !== undefined) {
					throw refusal("IdTaken")
				}
				// how its helpers stand is kira's to say, and takes no room from what is written to it
				const written = queued(message.session).filter(({ id }) => !id.startsWith(FROM_HELPER))
				if (written.length >= WAITING_MOST) {
					throw refusal(
						"TooMany",
						`${WAITING_MOST} messages wait at most. Take one back, or wait for one to go.`,
					)
				}
				sql.run(
					"INSERT INTO code_waiting (id, session, text, by, at, held, sent_with) VALUES (?, ?, ?, ?, ?, ?, ?)",
					message.id,
					message.session,
					message.text,
					actor.by,
					actor.at,
					message.held ?? null,
					(message.attached ?? []).length === 0 &&
						(message.read ?? []).length === 0 &&
						message.kira === undefined
						? null
						: keptJson({
								...(message.kira === undefined ? {} : { kira: message.kira }),
								...(message.attached === undefined || message.attached.length === 0
									? {}
									: { files: message.attached }),
								...withAttached({}, message.read ?? []),
							}),
				)
				const kept = one(message.id)
				if (kept === undefined) {
					throw refusal("NotFound")
				}
				return kept
			}),

		/**
		 * The go-ahead for a plan its person approved, for the agent's next turn: the one that proposed
		 * it keeps its reading tools to its end. One for each plan: approved again before it went (its
		 * call's answer did not reach the host), it says what was said last. It waits
		 * however many do, and goes before them.
		 */
		goAhead: (session: string, ask: string, text: string, actor: Actor): void => {
			ownedBy(session, actor)
			noResume(session)
			sql.run(
				`INSERT INTO code_waiting (id, session, text, by, at, held) VALUES (?, ?, ?, ?, ?, NULL)
				ON CONFLICT (id) DO UPDATE SET text = excluded.text WHERE sending_at IS NULL`,
				goAheadOf(session, ask),
				session,
				text,
				personFor(actor),
				actor.at,
			)
		},

		/**
		 * How a session another one started stands, for that one's next turn, in place of what was said
		 * of it and not sent. Each has an id of its own, as what is sent under one id is taken once.
		 */
		fromHelper: (
			lead: string,
			helper: string,
			said: { readonly text: string; readonly by: string; readonly at: number },
		): void => {
			const about = `${FROM_HELPER}${helper}_`
			sql.run(
				"DELETE FROM code_waiting WHERE session = ? AND sending_at IS NULL AND substr(id, 1, ?) = ?",
				lead,
				about.length,
				about,
			)
			sql.run(
				"INSERT INTO code_waiting (id, session, text, by, at, held) VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT (id) DO NOTHING",
				`${about}${said.at}`,
				lead,
				said.text,
				said.by,
				said.at,
			)
		},

		/** The plan was turned down after all: no go-ahead for it is left to send. */
		noGoAhead: (session: string, ask: string): void => {
			sql.run("DELETE FROM code_waiting WHERE id = ?", goAheadOf(session, ask))
		},

		/** The sessions something was written to within SOON that goes by itself once the agent rests. */
		goingSoon: (now: number): ReadonlySet<string> =>
			new Set(
				rows(
					sql,
					Schema.Struct({ session: Id }),
					"SELECT DISTINCT session FROM code_waiting WHERE held IS NULL AND sending_at IS NULL AND at > ?",
					now - SOON,
				).map(({ session }) => session),
			),

		/**
		 * The message to send when the agent rests: the oldest, if it waits for exactly that. One
		 * kept for its owner to send, or on its way, or not known to have arrived, holds up those
		 * behind it: what was written first is read first.
		 */
		next: (session: string): WaitingMessage | undefined => {
			// a bot that is retired or gone is told nothing more, nor is one its person may no longer use;
			// one that is paused is told once it is resumed. One that ended on its person's machine is over
			if (
				any(
					sql,
					`SELECT 1 FROM code_sessions c JOIN bots b ON b.id = c.bot JOIN hosted_bots h ON h.bot = c.bot
					WHERE c.id = ? AND (b.connected = 0 OR b.paused = 1 OR c.state IS 'ended' OR NOT ${reachedBy("c.owner")})`,
					session,
				)
			) {
				return undefined
			}
			// one that is archived is told once it is restored; one its person left for a new conversation,
			// once they go on in it
			if (any(sql, `SELECT 1 FROM code_sessions c WHERE c.id = ? AND ${isPutAway("c")}`, session)) {
				return undefined
			}
			// at its plan's limit until then: anything said to it sooner would only fail
			if (
				any(sql, "SELECT 1 FROM code_waiting WHERE session = ? AND not_before IS NOT NULL", session)
			) {
				return undefined
			}
			const [oldest] = queued(session)
			return oldest !== undefined && oldest.state === "Waiting" ? oldest : undefined
		},

		/**
		 * Takes a message to send it, in one step: of two that ask, one has it. One claimed and still
		 * not heard of after UNSURE_AFTER may be claimed again, to send it again under its name, by
		 * its person alone: one that goes `byItself` is taken only if it still waits for just that.
		 * kira's word to go on after a limit is claimed again by itself: nobody reads it as theirs to send.
		 * `sentBefore` is when it was claimed before this, for `putBack`: what was read of it earlier
		 * may no longer be so.
		 */
		claim: (
			id: string,
			at: number,
			how: "pressed" | "byItself",
		): (WaitingMessage & { readonly sentBefore: number | null }) | undefined =>
			sql.atomically(() => {
				const found = one(id)
				if (
					found === undefined ||
					(how === "byItself" && found.state !== "Waiting" && found.notBefore === null) ||
					(found.notBefore !== null && found.notBefore > at) ||
					(found.sendingAt !== null && found.sendingAt > at - UNSURE_AFTER)
				) {
					return undefined
				}
				sql.run("UPDATE code_waiting SET sending_at = ? WHERE id = ?", at, id)
				return { ...found, sendingAt: at, state: "Sending", sentBefore: found.sendingAt }
			}),

		/** The host took it: it is no longer waiting. */
		delivered: (id: string): void => {
			sql.run("DELETE FROM code_waiting WHERE id = ?", id)
		},

		/**
		 * The message was refused clean (busy, away): it waits again, the oldest again. One sent
		 * before with no word of its end is put back to that (`sentBefore`, when it was): this
		 * refusal says nothing of the first time.
		 */
		putBack: (id: string, sentBefore: number | null): void => {
			sql.run("UPDATE code_waiting SET sending_at = ? WHERE id = ?", sentBefore, id)
		},

		/** Its owner sends one that was kept for them: from now on it waits for the agent alone. */
		release: (id: string, actor: Actor): WaitingMessage =>
			sql.atomically(() => {
				const found = one(id)
				if (found === undefined) {
					throw refusal("NotFound", "That message is not waiting any more.")
				}
				ownedBy(found.session, actor)
				sql.run("UPDATE code_waiting SET held = NULL WHERE id = ?", id)
				return one(id) ?? found
			}),

		/** What waits for a session is kept for its owner to send: its machine no longer runs its agent. */
		holdAll: (session: string, held: WaitingHeld): void => {
			sql.run(
				"UPDATE code_waiting SET held = ? WHERE session = ? AND held IS NULL AND sending_at IS NULL AND not_before IS NULL",
				held,
				session,
			)
		},

		/** A bot reached its monthly limit: what waits in its conversations is held, but for those on its person's machine, which are on their own plan. */
		holdAtLimit: (bot: string): void => {
			sql.run(
				`UPDATE code_waiting SET held = 'limit' WHERE held IS NULL AND sending_at IS NULL
				AND session IN (SELECT id FROM code_sessions WHERE bot = ? AND machine IS NULL)`,
				bot,
			)
		},

		/** It may go on: what was held for it since `month` began goes by itself. Older stays its person's. */
		letGo: (bot: string, month: number): void => {
			sql.run(
				`UPDATE code_waiting SET held = NULL WHERE held = 'limit' AND at >= ?
				AND session IN (SELECT id FROM code_sessions WHERE bot = ?)`,
				month,
				bot,
			)
		},

		/** A bot's chats at rest with a message that can go: none its person put away or began anew, or that ended on a machine. */
		chatsToSend: (take: number): ReadonlyArray<{ readonly chat: string; readonly run: string }> =>
			rows(
				sql,
				Schema.Struct({ chat: Id, run: Schema.String }),
				// from the few messages that wait, not from every chat at rest
				`SELECT s.id AS chat, s.checkfu AS run FROM (SELECT DISTINCT session FROM code_waiting) AS waits
				CROSS JOIN code_sessions s ON s.id = waits.session JOIN bots b ON b.id = s.bot
				JOIN hosted_bots h ON h.bot = s.bot
				LEFT JOIN hosted_bot_keys k ON k.bot = s.bot AND k.person = s.owner
				WHERE s.standing = 'idle' AND s.checkfu IS NOT NULL AND NOT ${isPutAway("s")} AND s.state IS NOT 'ended' AND ${MAY_ACT_NOW("b")}
				-- a teammate's chat goes on only while its person shares the bot, as one is begun; one that
				-- somebody else woke, on its own key
				AND (s.personal = 1 OR (${reachedBy("s.owner")} AND k.key_digest IS NOT NULL))
				AND (SELECT w.held IS NULL AND w.sending_at IS NULL FROM code_waiting w
					WHERE w.session = s.id ORDER BY w.at, w.rowid LIMIT 1) = 1
				ORDER BY s.updated_at, s.id LIMIT ?`,
				take,
			),

		/** What a bot's limit held in a month now over, in each conversation: its person's to send. */
		heldBefore: (
			month: number,
		): ReadonlyArray<{
			readonly chat: string
			readonly bot: string
			readonly person: string
			readonly count: number
		}> =>
			rows(
				sql,
				Schema.Struct({
					chat: Id,
					bot: Schema.String,
					person: Schema.String,
					count: Schema.Int,
				}),
				`SELECT s.id AS chat, s.bot, s.owner AS person, COUNT(*) AS count
				FROM code_waiting w CROSS JOIN code_sessions s ON s.id = w.session AND s.archived = 0
				JOIN bots b ON b.id = s.bot AND b.connected = 1
				WHERE w.held = 'limit' AND w.at < ? GROUP BY s.id`,
				month,
			),

		/** Its owner takes one back. Not one that is on its way now: that would say what is not so. */
		remove: (id: string, actor: Actor, was?: string): void =>
			sql.atomically(() => {
				const found = one(id)
				if (found === undefined) {
					throw refusal("NotFound", "It isn't waiting any more: the agent has it.")
				}
				ownedBy(found.session, actor)
				if (was !== undefined && found.text !== was) {
					throw refusal("Changed", "The message changed. Read the new text before taking it back.")
				}
				if (found.sendingAt !== null && actor.at - found.sendingAt < UNSURE_AFTER) {
					throw refusal("Changed", "It is on its way to the agent now.")
				}
				sql.run("DELETE FROM code_waiting WHERE id = ?", id)
			}),
	}
}
export type CodeWaiting = ReturnType<typeof makeCodeWaiting>
