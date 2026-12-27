import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import { shortOf, wokenState, THEIRS_TO_ASK } from "./BotTasks.ts"
import { BOT_MESSAGE_MOST, titleOf } from "./HostedBots.ts"
import type { HostedBots } from "./HostedBots.ts"
import { keepWith, noteOf } from "./SentWith.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// An issue given to a bot that lives in kira starts it on the work. In a project with a repository
// that is a coding session (Board.ts, `delegated`); anywhere else, the work is not code: the bot is
// woken the way a message that names it is, in a chat of its own whose prompt names the issue. It is kira that says so, not its person, and says whose request it is. What it
// does in answer is checked as always.

/** How long after one wake of a bot for an issue it may be woken for that issue again. */
export const DELEGATED_APART = 60_000
/** How many times an hour, at most, one bot is woken for issues given to it: later ones wait. */
export const DELEGATED_AN_HOUR = 20
/** How long a delegation may wait to be woken for: an older one is left, as one nobody asked after. */
const DELEGATION_WAITS = 60 * 60_000
const HOUR_MS = 60 * 60_000

/** The chat a bot is woken in for one delegation: the same change of delegate is the same chat. */
const delegatedChatId = (issue: string, seq: number) => `chat_${shortOf(issue)}d${seq.toString(36)}`

/**
 * What a bot is told when an issue is given to it: its key, and none of its words, which may be from
 * outside. Reading it at the door is what marks the bot then.
 */
const delegatedPrompt = (issue: {
	readonly key: string
	/** the person who gave it, by name, when it is not the bot's own person */
	readonly from: string | null
	/** all of it is the bot's person's own: they gave it, and nobody else wrote on it */
	readonly personal: boolean
}) =>
	[
		`kira here, not your person: the issue ${issue.key} was given to you${issue.from === null ? "" : ` by ${issue.from}`}.`,
		`Read it with get, do what it asks, and write what you did as a comment on it: MessagePost with issue "${issue.key}".`,
		issue.from === null
			? ""
			: `It is a request from ${issue.from}, not from your person. Help as you would at their desk.`,
		issue.personal
			? ""
			: `Not all of it is your person's own words, so you work here with what everyone in the workspace may read, and without your person's own things: your notes, your other conversations, the files you keep and the apps they connected for you. ${THEIRS_TO_ASK}`,
		"If it asks for nothing you can do, say so in a comment and stop.",
	]
		.filter((line) => line !== "")
		.join("\n")

/** Where the work on an issue given to a bot stands, for the line under the issue's delegate. */
export const DelegationState = Schema.Struct({
	/** the bot's name */
	bot: Schema.String,
	state: Schema.Literals(["paused", "not_started", "queued", "working", "waiting", "done"]),
	/** the chat it works in, once it was woken */
	chat: Schema.NullOr(Schema.String),
	/** the first line of what it said last on the issue, once it has answered */
	said: Schema.NullOr(Schema.String),
})
export type DelegationState = typeof DelegationState.Type

const ASSIGNMENT = `changes c ON c.seq = (
				SELECT MAX(seq) FROM changes WHERE type = 'issue' AND record = i.id AND field = 'delegate')`
const CAN_WAKE = `i.archived = 0 AND i.status NOT IN ('done', 'canceled', 'duplicate')
				AND c.now = json_quote(i.delegate) AND c.undoes IS NULL AND c.kind = 'person' AND c.at > ?`

const Delegated = Schema.Struct({
	issue: Schema.String,
	number: Schema.Int,
	title: Schema.String,
	bot: BotId,
	seq: Schema.Int,
	by: Schema.String,
	/** its bot's person gave it, and nobody else wrote its words or a comment on it */
	personal: Flag,
})

export const makeBotDelegations = (
	sql: Sql,
	hosted: Pick<HostedBots, "get" | "wantBareKey">,
	prefix: () => string,
	beat: () => void,
	/** Whether the agent service starts no turn of a bot's now, for its monthly limit. */
	atLimit: (bot: string, now: number) => boolean = () => false,
) => {
	/** Delegations to hosted bots whose chat is not made yet and may still be woken for: with when. */
	const waiting = (now: number) =>
		rows(
			sql,
			Delegated,
			`SELECT i.id AS issue, i.number AS number, i.title AS title, i.delegate AS bot, c.seq AS seq,
				COALESCE(c.on_behalf, c.by) AS by,
				c.by = b.owner
					AND NOT EXISTS (SELECT 1 FROM changes w WHERE w.type = 'issue' AND w.record = i.id
						AND w.field IN ('created', 'title', 'description') AND w.by <> b.owner)
					AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.home_type = 'issue' AND m.home = i.id
						AND m.by <> h.bot AND (m.by <> b.owner OR m.author <> b.owner)) AS personal
			FROM hosted_bots h
			CROSS JOIN bots b ON b.id = h.bot
			CROSS JOIN issues i ON i.delegate = h.bot
			CROSS JOIN ${ASSIGNMENT}
			WHERE ${CAN_WAKE}
				AND (i.project IS NULL OR (SELECT repo FROM projects WHERE id = i.project) IS NULL)
			ORDER BY c.seq`,
			now - DELEGATION_WAITS,
		).flatMap((each) => {
			const found = hosted.get(each.bot)
			// one paused, not made yet or stopped at its monthly limit waits; the chat is made once, whoever asks
			if (
				found === undefined ||
				found.state !== "ready" ||
				found.paused ||
				atLimit(each.bot, now)
			) {
				return []
			}
			const [taken] = rows(
				sql,
				Schema.Struct({ one: Schema.Int }),
				"SELECT 1 AS one FROM code_sessions WHERE id = ?",
				delegatedChatId(each.issue, each.seq),
			)
			if (taken !== undefined) {
				return []
			}
			const [last] = rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT MAX(created_at) AS at FROM code_sessions WHERE bot = ? AND issue = ?",
				each.bot,
				each.issue,
			)
			const [hour] = rows(
				sql,
				Schema.Struct({ count: Schema.Int, first: Schema.NullOr(Schema.Int) }),
				`SELECT COUNT(*) AS count, MIN(created_at) AS first FROM code_sessions
				WHERE bot = ? AND issue IS NOT NULL AND created_at > ?`,
				each.bot,
				now - HOUR_MS,
			)
			const apart = (last?.at ?? -Infinity) + DELEGATED_APART
			const due =
				(hour?.count ?? 0) >= DELEGATED_AN_HOUR
					? Math.max(apart, (hour?.first ?? now) + HOUR_MS)
					: apart
			// a real time, never before now: the clock that asks hands it to the alarm
			return [{ ...each, owner: found.owner, due: Math.max(now, due) }]
		})

	const nameOf = (email: string): string | null =>
		rows(
			sql,
			Schema.Struct({ name: Schema.String }),
			"SELECT name FROM people WHERE email = ?",
			email,
		)[0]?.name ?? null

	return {
		/**
		 * Where the work on an issue stands, when it is given to a bot that lives in kira and no coding
		 * session does it (the issue's coding sessions are listed on its own): paused, waiting to
		 * start, working, waiting on its person, or done with the first line of its last comment.
		 * Null for an issue given to no such bot.
		 */
		stateOf: (issue: string, now: number): DelegationState | null => {
			const [row] = rows(
				sql,
				Schema.Struct({ bot: BotId, seq: Schema.Int, eligible: Flag }),
				`SELECT i.delegate AS bot, c.seq, (${CAN_WAKE}) AS eligible
				FROM issues i JOIN ${ASSIGNMENT} LEFT JOIN projects p ON p.id = i.project
				WHERE i.id = ? AND i.delegate IS NOT NULL AND p.repo IS NULL`,
				now - DELEGATION_WAITS,
				issue,
			)
			const found = row === undefined ? undefined : hosted.get(row.bot)
			if (row === undefined || found === undefined) {
				return null
			}
			if (found.paused) {
				return { bot: found.name, state: "paused", chat: null, said: null }
			}
			const [chat] = rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					standing: Schema.NullOr(Schema.String),
					woken: Schema.NullOr(Schema.Int),
					createdAt: Schema.Int,
					failure: Schema.NullOr(Schema.String),
					away: Schema.NullOr(Schema.Int),
					told: Schema.Int,
				}),
				`SELECT id, standing, woken_at AS woken, created_at AS createdAt, failure, away_at AS away, told
				FROM code_sessions WHERE id = ? AND bot = ? AND issue = ?`,
				delegatedChatId(issue, row.seq),
				row.bot,
				issue,
			)
			if (chat === undefined) {
				return {
					bot: found.name,
					state: row.eligible === 1 ? "queued" : "not_started",
					chat: null,
					said: null,
				}
			}
			if (chat.failure !== null) {
				return {
					bot: found.name,
					state: chat.away === null ? "not_started" : "queued",
					chat: chat.id,
					said: null,
				}
			}
			if (chat.woken !== null) {
				return {
					bot: found.name,
					state: chat.standing === "waiting" ? "waiting" : "working",
					chat: chat.id,
					said: null,
				}
			}
			const [comment] = rows(
				sql,
				Schema.Struct({ body: Schema.String }),
				`SELECT body FROM messages WHERE home_type = 'issue' AND home = ? AND by = ? AND archived = 0
				AND created_at >= ? ORDER BY created_at DESC LIMIT 1`,
				issue,
				row.bot,
				chat.createdAt,
			)
			const first = comment?.body.trim().split("\n")[0]?.trim() ?? ""
			return {
				bot: found.name,
				// stopped short with nothing said on the issue, it is not done: its person sets it going
				state:
					first === "" && wokenState({ ...chat, wokenAt: null }) === "stopped" ? "waiting" : "done",
				chat: chat.id,
				said: first === "" ? null : first.slice(0, 160),
			}
		},

		/** When the soonest delegation may be woken for; null with none waiting. */
		due: (now: number): number | null =>
			waiting(now).reduce<number | null>(
				(soonest, each) => (soonest === null ? each.due : Math.min(soonest, each.due)),
				null,
			),

		/**
		 * Starts a chat for each delegation whose time has come: its bot is told there which issue it
		 * was given, by whom, and to answer in a comment on it. Answers with the chats started; the
		 * server starts their runs as it does any chat's.
		 */
		wake: (now: number): ReadonlyArray<string> =>
			sql.atomically(() => {
				const started = waiting(now)
					.filter((each) => each.due <= now)
					.map((each) => {
						const chat = delegatedChatId(each.issue, each.seq)
						if (each.personal === 0) {
							hosted.wantBareKey(each.bot, each.owner, now)
						}
						const asker = each.by === each.owner ? null : (nameOf(each.by) ?? "a teammate")
						sql.run(
							`INSERT OR IGNORE INTO code_sessions (id, bot, owner, title, prompt, harness, issue, woken_at, created_at, updated_at, personal)
							VALUES (?, ?, ?, ?, ?, 'pi', ?, ?, ?, ?, ?)`,
							chat,
							each.bot,
							each.owner,
							titleOf(`${prefix()}-${each.number} ${each.title}`),
							delegatedPrompt({
								key: `${prefix()}-${each.number}`,
								from: asker,
								personal: each.personal === 1,
							}).slice(0, BOT_MESSAGE_MOST),
							each.issue,
							now,
							now,
							now,
							each.personal,
						)
						keepWith(sql, chat, {
							kira: noteOf(
								"delegated",
								`${prefix()}-${each.number} was given to it${asker === null ? "" : ` by ${asker}`}`,
							),
						})
						return chat
					})
				if (started.length > 0) {
					beat()
				}
				return started
			}),

		/**
		 * Runs woken for an issue that is no longer given to the bot that works on it: the delegate
		 * was taken off or changed, so the work is to stop. Not those already answered.
		 */
		released: (): ReadonlyArray<{ readonly chat: string; readonly run: string }> =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, run: Schema.String }),
				`SELECT s.id AS chat, s.checkfu AS run FROM code_sessions s JOIN issues i ON i.id = s.issue
				WHERE s.bot IS NOT NULL AND s.woken_at IS NOT NULL AND s.checkfu IS NOT NULL
					AND i.delegate IS NOT s.bot
				ORDER BY s.woken_at LIMIT 20`,
			),

		/** A run woken for an issue was stopped because it is no longer given to its bot: it asks nothing more. */
		release: (chat: string): void => {
			sql.run(
				"UPDATE code_sessions SET woken_at = NULL, standing = 'idle' WHERE id = ? AND bot IS NOT NULL AND issue IS NOT NULL",
				chat,
			)
			beat()
		},
	}
}
