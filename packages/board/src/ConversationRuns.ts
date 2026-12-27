import { Effect, Schema } from "effect"
import { dayOf } from "./Values.ts"
import { noteOf } from "./SentWith.ts"
import type { KnownNote } from "./SentWith.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// A task's time or a watch's match, run in its person's conversation with the bot: one history, the
// same files. The run is a message queued into the conversation's session, under a name made of the
// task and its minute, so an alarm that rings twice sends it once. It shows in the conversation as a
// card, not as the person's words. It waits its turn while the conversation works; one that waited
// longer than its task's interval is skipped, and says so.
//
// Mentions and issues given to a bot keep chats of their own: what others write in a channel never
// enters the private conversation. A watch does start in the conversation, set off by others' words,
// and its message says so, in the words of a watch's chat: they are theirs, not the person's.

/** Where a task or a watch runs: a chat of its own, or its person's conversation with the bot. */
export const RunsIn = Schema.Literals(["chat", "conversation"])
export type RunsIn = typeof RunsIn.Type

/** What a new task or watch does where nothing was said. */
export const RUNS_IN_NEW: RunsIn = "conversation"

/**
 * Where a run of this kind stands, each state its own name:
 * - `due`: it waits for the conversation to be at rest;
 * - `sent`: the host has the message, and the bot's answer is awaited;
 * - `answered`, `stopped`: the bot answered, or stopped short (asked for a yes nobody could give);
 * - `skipped`: it waited longer than its interval and was never sent: `why` says so;
 * - `failed`: it could not be sent, or got no answer.
 */
export const RunState = Schema.Literals(["due", "sent", "answered", "stopped", "skipped", "failed"])
export type RunState = typeof RunState.Type

export const RunSource = Schema.Literals(["task", "watch", "automation"])
export type RunSource = typeof RunSource.Type

/**
 * What a run is, as every reader matches it: `due`, one that came at its time (a task's, a watch's
 * or an automation chat step's); `tried`, a task tried by hand, no scheduled run; `missed`, a time
 * that came while kira was away and was never run.
 */
const RunKind = Schema.Literals(["due", "tried", "missed"])
type RunKind = typeof RunKind.Type

/** How long finished runs are kept, in ms: the clock removes older ones. */
const RUNS_KEPT = 30 * 86_400_000
/** The most runs one pass of the clock removes. */
const REMOVED_AT_ONCE = 200
/** What a run that waited past its interval says. */
export const STILL_BUSY = "still busy"
/** What one says that waited past its interval for its bot to be resumed. */
export const BOT_PAUSED = "its bot was paused"
/** How long a run is tried for, when the host won't take it, before it fails. */
export const SEND_GIVE_UP = 10 * 60_000
/** What a run says when the host was asked to take it and never said whether it did. */
export const SEND_NOT_KNOWN = "the agent service did not say whether it took it"
/** How long the host surely knows a message it took by its name: it forgets one after a day. */
export const NAME_KNOWN = 20 * 60 * 60_000
/** How long a watch's run may wait for the conversation to rest before it is skipped. */
export const WATCH_PATIENCE = 30 * 60_000

/** The first line of a run's message: it is a card in the conversation, not words of its person. */
const RUN_MARK = "Kira run: "

/** A title on one line, with no stop of its own before the comma that follows it. */
const titleLine = (title: string) =>
	title
		.replaceAll(/\s+/gu, " ")
		.slice(0, 80)
		.replace(/[\s.,;:]+$/u, "")

/**
 * A run's message as the bot reads it, and the feed shows it: the mark and its title first.
 * `words` is what the task or watch says, and for a watch what was said, as a watch's chat has it.
 */
export const runMessage = (what: RunSource, title: string, at: string, words: string) =>
	`${RUN_MARK}${what === "task" ? "Task" : what === "watch" ? "Watch" : "Automation"}: ${titleLine(title)}, ${at}\n\n${words}`

/** What goes with a run's message: the line its card shows, which is how it is known for kira's. */
export const runNote = (run: Pick<ConversationRun, "source" | "title" | "text">): KnownNote => {
	const card = runCardOf(run.text)
	return noteOf(
		run.source,
		card === undefined ? run.title : `${card.what}: ${card.title}, ${card.at}`,
	)
}

/** The title and time a run's message names, or none when it is not one. */
export const runCardOf = (
	text: string,
):
	| { readonly what: string; readonly title: string; readonly at: string; readonly rest: string }
	| undefined => {
	if (!text.startsWith(RUN_MARK)) {
		return undefined
	}
	const [first = "", ...more] = text.slice(RUN_MARK.length).split("\n")
	const found = /^(Task|Watch|Automation): (.*), ([^,]*)$/u.exec(first)
	return found === null
		? undefined
		: {
				what: found[1] ?? "Task",
				title: found[2] ?? "",
				at: found[3] ?? "",
				rest: more.join("\n").trim(),
			}
}

/** The name a run is sent under: a task and its minute, or a watch and the message it matched. */
export const runIdOf = (what: RunSource, id: string, at: number | string) =>
	`kira-run-${what}-${id}-${typeof at === "number" ? Math.floor(at / 60_000).toString(36) : at}`

export const AutomationVisit = Schema.Struct({
	run: Schema.String,
	automation: Schema.String,
	number: Schema.Int,
	step: Schema.String,
	visit: Schema.Int,
	branch: Schema.optional(Schema.String),
	/** its words are its person's own, so they may go to a conversation on their machine */
	own: Schema.optional(Schema.Boolean),
})
const Row = Schema.Struct({
	id: Schema.String,
	source: RunSource,
	sourceId: Schema.String,
	bot: Schema.String,
	person: Schema.String,
	slot: Schema.Int,
	patience: Schema.Int,
	title: Schema.String,
	text: Schema.String,
	kind: RunKind,
	state: RunState,
	why: Schema.NullOr(Schema.String),
	chat: Schema.NullOr(Schema.String),
	/** what it holds was written from outside: 1; sending it marks the bot's day as having read it */
	outside: Schema.Int,
	/** what the bot answered, once it has: the chat step that asked reads it as its output */
	answer: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	sentAt: Schema.NullOr(Schema.Int),
	endedAt: Schema.NullOr(Schema.Int),
})
type ConversationRun = typeof Row.Type
const Due = Schema.Struct({ ...Row.fields, passed: Flag, place: Schema.Int })
const COLUMNS = `id, source, source_id AS sourceId, bot, person, slot, patience, title, text, kind, state, why,
	chat, outside, sent_at AS sentAt, ended_at AS endedAt, answer`

export const makeConversationRuns = (sql: Sql, beat: () => void = () => undefined) => {
	const one = (id: string) =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM bot_conversation_runs WHERE id = ?`, id)[0]
	/**
	 * Words others wrote are handed to a bot, in its person's conversation or as what a chat of its own
	 * starts with: its day in kira is marked as outside, as reading them at the door marks it.
	 */
	const handedOutside = (
		run: { readonly source: RunSource; readonly bot: string; readonly title: string },
		at: number,
	): void => {
		sql.run(
			"INSERT OR IGNORE INTO session_marks (bot, day, at, why) VALUES (?, ?, ?, ?)",
			run.bot,
			dayOf(at),
			at,
			`words from outside, for the ${run.source} "${run.title.slice(0, 60)}"`,
		)
	}
	return {
		handedOutside,
		/** One run, as its row holds it: where a chat step waits on its bot's answer. */
		get: one,
		/**
		 * A run, made once: the same name again is the run it was. Answers whether it is new.
		 */
		queue: (
			run: {
				readonly id: string
				readonly source: RunSource
				readonly sourceId: string
				readonly origin?: typeof AutomationVisit.Type
				readonly bot: string
				readonly person: string
				readonly slot: number
				readonly patience: number
				readonly title: string
				readonly text: string
				/** whether what it holds was written from outside: words in a channel, a webhook, an email */
				readonly outside: boolean
			},
			at: number,
		): boolean => {
			if (one(run.id) !== undefined) {
				return false
			}
			sql.run(
				`INSERT INTO bot_conversation_runs
					(id, source, source_id, bot, person, slot, patience, title, text, outside, kind, state, created_at, automation_visit)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'due', 'due', ?, ?)`,
				run.id,
				run.source,
				run.sourceId,
				run.bot,
				run.person,
				run.slot,
				run.patience,
				run.title,
				run.text,
				run.outside ? 1 : 0,
				at,
				run.origin === undefined ? null : JSON.stringify(run.origin),
			)
			beat()
			return true
		},
		tried: (
			run: {
				readonly id: string
				readonly source: "task" | "automation"
				readonly sourceId: string
				readonly origin?: typeof AutomationVisit.Type
				readonly bot: string
				readonly person: string
				readonly title: string
				readonly chat: string
				/** whether what the chat starts with was written from outside */
				readonly outside: boolean
			},
			at: number,
		): void => {
			if (one(run.id) !== undefined) {
				return
			}
			sql.run(
				`INSERT INTO bot_conversation_runs
					(id, source, source_id, bot, person, slot, patience, title, text, outside, kind, state, chat, created_at, sent_at, automation_visit)
				VALUES (?, ?, ?, ?, ?, ?, 0, ?, '', ?, 'tried', 'sent', ?, ?, ?, ?)`,
				run.id,
				run.source,
				run.sourceId,
				run.bot,
				run.person,
				at,
				run.title,
				run.outside ? 1 : 0,
				run.chat,
				at,
				at,
				run.origin === undefined ? null : JSON.stringify(run.origin),
			)
			if (run.outside) {
				handedOutside(run, at)
			}
			beat()
		},

		/** A run that never was: a time the task missed. Made once, as a run is, and over from the start. */
		skipped: (
			run: {
				readonly id: string
				readonly source: RunSource
				readonly sourceId: string
				readonly bot: string
				readonly person: string
				readonly slot: number
				readonly title: string
			},
			why: string,
			at: number,
		): void => {
			if (one(run.id) !== undefined) {
				return
			}
			sql.run(
				`INSERT INTO bot_conversation_runs
					(id, source, source_id, bot, person, slot, patience, title, text, outside, kind, state, why, created_at, ended_at)
				VALUES (?, ?, ?, ?, ?, ?, 0, ?, '', 0, 'missed', 'skipped', ?, ?, ?)`,
				run.id,
				run.source,
				run.sourceId,
				run.bot,
				run.person,
				run.slot,
				run.title,
				why,
				at,
				at,
			)
			beat()
		},

		/** Whether any run waits to be sent. */
		waiting: (): boolean =>
			rows(
				sql,
				Schema.Struct({ one: Schema.Int }),
				"SELECT 1 AS one FROM bot_conversation_runs WHERE state = 'due' LIMIT 1",
			).length > 0,

		/**
		 * A conversation awaits one answer. Consider one run per bot and person first, retrying an
		 * unconfirmed send before a new one. The rest still need their deadlines checked. A later slot
		 * of the same task supersedes an earlier one even if it falls outside the batch.
		 */
		due: (
			take = 20,
		): ReadonlyArray<{
			readonly run: typeof Due.Type
			readonly where:
				| { readonly _tag: "Rests"; readonly chat: string; readonly host: string }
				| { readonly _tag: "Busy" }
				| { readonly _tag: "Paused" }
				| { readonly _tag: "Nowhere" }
		}> =>
			rows(
				sql,
				Due,
				`WITH waiting AS (
					SELECT id, ROW_NUMBER() OVER (PARTITION BY bot, person ORDER BY sent_at IS NULL, slot, id) AS place,
						source = 'task' AND slot < MAX(slot) OVER (PARTITION BY source, source_id) AS passed
					FROM bot_conversation_runs WHERE state = 'due' ORDER BY place, slot, id LIMIT ?
				)
				SELECT ${COLUMNS}, passed, place FROM bot_conversation_runs JOIN waiting USING (id)
				ORDER BY place, slot, id`,
				take,
			).map((run) => {
				const [chat] = rows(
					sql,
					Schema.Struct({
						id: Schema.String,
						host: Schema.NullOr(Schema.String),
						standing: Schema.NullOr(Schema.String),
						wokenAt: Schema.NullOr(Schema.Int),
						failure: Schema.NullOr(Schema.String),
						archived: Schema.Int,
						barred: Schema.Int,
						paused: Schema.Int,
					}),
					// on its person's machine only their own words go: a task's, or an automation's marked so.
					// one that ended there takes nothing more
					`SELECT id, checkfu AS host, standing, woken_at AS wokenAt, failure, archived,
						(machine IS NOT NULL AND (state IS 'ended' OR NOT EXISTS (SELECT 1 FROM bot_conversation_runs r WHERE r.id = ?
							AND r.outside = 0 AND (r.source = 'task' OR json_extract(r.automation_visit, '$.own') = 1)))) AS barred,
						(SELECT b.paused FROM bots b WHERE b.id = code_sessions.bot) AS paused
					FROM code_sessions
					WHERE bot = ? AND owner = ? AND main = 1
						-- a bot that is retired or gone has nowhere to run
						AND EXISTS (SELECT 1 FROM bots b WHERE b.id = code_sessions.bot AND b.connected = 1)`,
					run.id,
					run.bot,
					run.person,
				)
				if (
					chat === undefined ||
					chat.archived === 1 ||
					chat.failure !== null ||
					chat.barred === 1
				) {
					return { run, where: { _tag: "Nowhere" } as const }
				}
				if (chat.paused === 1) {
					return { run, where: { _tag: "Paused" } as const }
				}
				if (chat.host === null || run.place > 1) {
					return { run, where: { _tag: "Busy" } as const }
				}
				return chat.standing === "working" || chat.standing === "waiting" || chat.wokenAt !== null
					? { run, where: { _tag: "Busy" } as const }
					: { run, where: { _tag: "Rests", chat: chat.id, host: chat.host } as const }
			}),

		/**
		 * It is about to be asked of the host, in this conversation: written down first, so a send cut
		 * off, or never answered, is known to have been tried. The first try's time stays. Words from
		 * outside mark the bot's day from here, as the bot may read them before the host is heard.
		 */
		going: (id: string, chat: string, at: number): void => {
			sql.atomically(() => {
				const run = one(id)
				if (run === undefined || run.state !== "due" || run.sentAt !== null) {
					return
				}
				sql.run("UPDATE bot_conversation_runs SET chat = ?, sent_at = ? WHERE id = ?", chat, at, id)
				if (run.outside === 1) {
					handedOutside(run, at)
				}
			})
		},

		/** The host said it did not take it: nothing of it is anywhere. */
		notTaken: (id: string): void => {
			sql.run(
				"UPDATE bot_conversation_runs SET chat = NULL, sent_at = NULL WHERE id = ? AND state = 'due'",
				id,
			)
		},

		/**
		 * The host took it: the conversation now waits for its answer, from when it was first asked
		 * for. An answer that came before the host was heard is its answer too.
		 */
		sent: (id: string, chat: string, at: number): void => {
			sql.atomically(() => {
				const run = one(id)
				if (run === undefined || run.state !== "due") {
					return
				}
				const since = run.sentAt ?? at
				sql.run(
					"UPDATE bot_conversation_runs SET state = 'sent', chat = ?, sent_at = ? WHERE id = ?",
					chat,
					since,
					id,
				)
				if (run.outside === 1) {
					handedOutside(run, at)
				}
				// the conversation's answer is awaited as a chat kira woke its bot in is
				sql.run(
					"UPDATE code_sessions SET woken_at = ?, standing = 'working', updated_at = ? WHERE id = ?",
					since,
					at,
					chat,
				)
				if (since < at) {
					// tried since before the service came back, its answer is waited for from now (HostAway.ts)
					sql.run(
						`INSERT INTO host_silences (session, spoke_at) VALUES (?, ?)
						ON CONFLICT (session) DO UPDATE SET spoke_at = excluded.spoke_at`,
						chat,
						at,
					)
				}
			})
			beat()
		},

		/** It will not be sent, or was not: how it ended, in words. */
		ended: (id: string, state: "skipped" | "failed", why: string, at: number): void => {
			sql.run(
				"UPDATE bot_conversation_runs SET state = ?, why = ?, ended_at = ?, chat = NULL, sent_at = NULL WHERE id = ? AND state = 'due'",
				state,
				why,
				at,
				id,
			)
			beat()
		},

		/** The chat a run was to have never began: that time is skipped, and says why. */
		neverBegan: (chat: string, why: string, at: number): void => {
			sql.run(
				"UPDATE bot_conversation_runs SET state = 'skipped', why = ?, ended_at = ? WHERE chat = ? AND state = 'sent'",
				why,
				at,
				chat,
			)
		},

		/**
		 * The conversation's bot answered, or stopped short, or was given up on: the run awaited there
		 * ends, once. Answers the run, to tell of how it went.
		 */
		answered: (
			chat: string,
			how: "answered" | "stopped" | "failed",
			why: string | null,
			at: number,
			/** what the bot said, kept with the run for the chat step that asked */
			said: string | null = null,
			replySeq?: number,
		): ConversationRun | undefined => {
			const run = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM bot_conversation_runs WHERE chat = ? AND state = 'sent' ORDER BY sent_at LIMIT 1`,
				chat,
			)[0]
			if (run === undefined) {
				return undefined
			}
			sql.run(
				"UPDATE bot_conversation_runs SET state = ?, why = ?, answer = ?, reply_seq = ?, ended_at = ? WHERE id = ?",
				how,
				why,
				said,
				how === "answered" && said !== null ? (replySeq ?? null) : null,
				at,
				run.id,
			)
			return { ...run, state: how, why, endedAt: at }
		},

		/** A source's latest runs in the conversation, newest first. */
		of: (source: RunSource, sourceId: string, take: number): ReadonlyArray<ConversationRun> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM bot_conversation_runs WHERE source = ? AND source_id = ?
				ORDER BY slot DESC, id LIMIT ?`,
				source,
				sourceId,
				take,
			),

		/** Takes away the runs that ended more than RUNS_KEPT ago. Answers how many. */
		prune: (now: number): number => {
			const old = rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM bot_conversation_runs WHERE ended_at IS NOT NULL AND ended_at < ? LIMIT ?",
				now - RUNS_KEPT,
				REMOVED_AT_ONCE,
			)
			for (const each of old) {
				sql.run("DELETE FROM bot_conversation_runs WHERE id = ?", each.id)
			}
			return old.length
		},
	}
}
export type ConversationRuns = ReturnType<typeof makeConversationRuns>
