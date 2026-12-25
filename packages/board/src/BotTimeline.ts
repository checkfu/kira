import { Effect, Schema } from "effect"
import { approvalLifeOf, ApprovalState } from "./Approvals.ts"
import { BotId } from "./Bots.ts"
import { REVIEW_WITHIN, ReviewState } from "./BotReviews.ts"
import { TaskRunState, wokenState } from "./BotTasks.ts"
import { AutomationVisit, RunSource, RunState } from "./ConversationRuns.ts"
import { ActKind, ActState } from "./MachineActs.ts"
import type { MachineActs } from "./MachineActs.ts"
import { emailOf } from "./People.ts"
import type { Records } from "./Records.ts"
import { refusal, RefusalTag } from "./Refused.ts"
import { linesWithHomes, SessionLine } from "./Sessions.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// Everything one bot did, or all of a person's bots, on one line of time, for their person: what started it and how that went,
// each change it made, what kira refused it, and what it asked a yes for. Nothing is stored for it:
// each kind is read from the rows that already keep it, the newest of each, and put in order.
//
// How far back each kind goes is how long its own rows are kept: runs in a conversation 30 days
// (ConversationRuns.ts), refusals the workspace's newest 10,000 (Refusals.ts), the rest for good.

/** The kinds of thing a bot's timeline holds, each read and filtered on its own. */
export const DidKind = Schema.Literals(["runs", "changes", "refused", "asked"])
export type DidKind = typeof DidKind.Type

/** What started a run: a task, a watch, an automation, a message that named it, an issue given to it, work another bot handed it. */
export const RunCause = Schema.Literals([...RunSource.literals, "mention", "issue", "handoff"])
export type RunCause = typeof RunCause.Type

/** Where a run can be read: the bot's chat, or the coding session an issue started. */
const RunPlace = Schema.Union([
	Schema.TaggedStruct("Chat", { id: Schema.String }),
	Schema.TaggedStruct("Session", { id: Schema.String }),
])
type RunPlace = typeof RunPlace.Type

/** Whose line it is. */
const OfBot = Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed("")))

/** One thing a bot did. `id` names it among all of them. */
export const BotDid = Schema.Union([
	Schema.TaggedStruct("Ran", {
		bot: OfBot,
		id: Schema.String,
		at: Schema.Int,
		cause: RunCause,
		title: Schema.String,
		/** `started`: a coding session or handed work, which says on its own page how it goes */
		state: Schema.Literals([...TaskRunState.literals, "started"]),
		/** why it did not run, when it did not: "still busy" */
		why: Schema.NullOr(Schema.String),
		/** none for a run that never was */
		place: Schema.NullOr(RunPlace),
		origin: Schema.optional(AutomationVisit),
		replySeq: Schema.optional(Schema.Int),
	}),
	Schema.TaggedStruct("Changed", {
		bot: OfBot,
		id: Schema.String,
		at: Schema.Int,
		line: SessionLine,
	}),
	/** what it sent is never kept, so never here */
	Schema.TaggedStruct("Refused", {
		bot: OfBot,
		id: Schema.String,
		at: Schema.Int,
		command: Schema.String,
		refused: RefusalTag,
	}),
	Schema.TaggedStruct("Asked", {
		bot: OfBot,
		id: Schema.String,
		at: Schema.Int,
		command: Schema.String,
		why: Schema.String,
		state: ApprovalState,
	}),
	/** a call to an app a second model looked at before its person was asked; what it held is not kept */
	Schema.TaggedStruct("Reviewed", {
		bot: OfBot,
		id: Schema.String,
		at: Schema.Int,
		/** the app's host, such as mcp.example.com */
		app: Schema.String,
		tool: Schema.String,
		state: ReviewState,
		/** the reviewer's reason, or why it gave none */
		why: Schema.String,
	}),
	/** what it read, wrote or ran in a folder on its person's computer, or they had put back there */
	Schema.TaggedStruct("OnMachine", {
		bot: OfBot,
		id: Schema.String,
		at: Schema.Int,
		kind: ActKind,
		/** the path, or the command */
		what: Schema.String,
		folder: Schema.String,
		machine: Schema.String,
		state: ActState,
		/** why it was not done, where it was refused */
		why: Schema.NullOr(Schema.String),
		/** whether the file it wrote can be put back as it was */
		undoable: Schema.Boolean,
	}),
])
export type BotDid = typeof BotDid.Type

/** TIMELINE_MOST: the most one read of a timeline answers with. */
export const TIMELINE_MOST = 500

/** From this moment until before that one. */
export const TimeSpan = Schema.Struct({ from: Schema.Int, until: Schema.Int })

export const TimelineAsked = Schema.Struct({
	/** one bot; every bot the caller has had when absent */
	bot: Schema.optional(BotId),
	/** one kind only; all of them when absent */
	kind: Schema.optional(DidKind),
	/** such as the reader's own day; all of it when absent */
	span: Schema.optional(TimeSpan),
	take: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: TIMELINE_MOST })),
})
export type TimelineAsked = typeof TimelineAsked.Type

export const Timeline = Schema.Struct({
	/** the newest first */
	did: Schema.Array(BotDid),
	/** there is more before these */
	more: Schema.Boolean,
	/** the caller's bots, retired ones too: what a list across them is narrowed by */
	bots: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
})
export type Timeline = typeof Timeline.Type

/** A bot's runs, as each is kept. */
const Woken = Schema.Struct({
	id: Schema.String,
	at: Schema.Int,
	title: Schema.String,
	failure: Schema.NullOr(Schema.String),
	wokenAt: Schema.NullOr(Schema.Int),
	told: Schema.Int,
	task: Schema.NullOr(Schema.String),
	named: Schema.NullOr(Schema.Int),
})
const InConversation = Schema.Struct({
	origin: Schema.NullOr(Schema.fromJsonString(AutomationVisit)),
	replySeq: Schema.NullOr(Schema.Int),
	id: Schema.String,
	at: Schema.Int,
	source: RunSource,
	title: Schema.String,
	state: RunState,
	why: Schema.NullOr(Schema.String),
	chat: Schema.NullOr(Schema.String),
})
const Coding = Schema.Struct({
	id: Schema.String,
	at: Schema.Int,
	title: Schema.String,
	failure: Schema.NullOr(Schema.String),
})
const Refusal = Schema.Struct({
	seq: Schema.Int,
	at: Schema.Int,
	command: Schema.String,
	refused: RefusalTag,
})
const Ask = Schema.Struct({
	id: Schema.String,
	askedAt: Schema.Int,
	command: Schema.String,
	why: Schema.String,
	state: ApprovalState,
	answeredBy: Schema.NullOr(Schema.String),
	answeredAt: Schema.NullOr(Schema.Int),
	result: Schema.NullOr(Schema.String),
})

const Review = Schema.Struct({
	call: Schema.String,
	at: Schema.Int,
	address: Schema.String,
	tool: Schema.String,
	state: ReviewState,
	why: Schema.String,
})

const Named = Schema.Struct({ id: Schema.String, name: Schema.String })

/** What each kind's read is given: whose bot, the time it is of, and how many. */
interface Span {
	readonly bot: string
	readonly owner: string
	readonly from: number
	readonly until: number
	readonly take: number
	readonly now: number
}

/** The newest first; at one moment, by id, so a list reads the same each time. */
const newestFirst = (a: BotDid, b: BotDid) => b.at - a.at || (a.id < b.id ? 1 : -1)

export const makeBotTimeline = (
	sql: Sql,
	records: Pick<Records, "latestBy" | "present" | "canPutBack" | "withUndo">,
	ownerOf: (bot: string) => string | undefined,
	machineActs: Pick<MachineActs, "did">,
) => {
	/** The chats it was woken in: a task's or a watch's own, one a message named it in, an issue's. */
	const woken = ({ bot, owner, from, until, take }: Span) =>
		rows(
			sql,
			Woken,
			`SELECT id, created_at AS at, title, failure, woken_at AS wokenAt, told, task, named_at AS named
			FROM code_sessions WHERE bot = ? AND owner = ? AND created_at >= ? AND created_at < ?
				AND (task IS NOT NULL OR named_at IS NOT NULL OR issue IS NOT NULL)
			ORDER BY created_at DESC, id DESC LIMIT ?`,
			bot,
			owner,
			from,
			until,
			take,
		).map((chat): BotDid => ({
			_tag: "Ran",
			bot,
			id: chat.id,
			at: chat.at,
			cause:
				chat.task !== null
					? chat.task.startsWith("watch_")
						? "watch"
						: "task"
					: chat.named !== null
						? "mention"
						: "issue",
			title: chat.title,
			state: wokenState(chat),
			why: null,
			place: { _tag: "Chat", id: chat.id },
		}))

	/** Runs in its person's conversation, and the times that were missed. */
	const inConversation = ({ bot, owner, from, until, take }: Span) =>
		rows(
			sql,
			InConversation,
			`SELECT id, slot AS at, source, title, state, why, chat,automation_visit AS origin,reply_seq AS replySeq FROM bot_conversation_runs
			WHERE bot = ? AND person = ? AND slot >= ? AND slot < ? ORDER BY slot DESC, id DESC LIMIT ?`,
			bot,
			owner,
			from,
			until,
			take,
		).map((run): BotDid => ({
			_tag: "Ran",
			bot,
			id: run.id,
			at: run.at,
			cause: run.source,
			title: run.title,
			state: run.state === "due" || run.state === "sent" ? "waiting" : run.state,
			why: run.why,
			...(run.origin === null ? {} : { origin: run.origin }),
			...(run.replySeq === null || run.origin === null ? {} : { replySeq: run.replySeq }),
			place: run.chat === null ? null : { _tag: "Chat", id: run.chat },
		}))

	/** The chats made for it when another of its person's bots handed it work (BotHandoffs.ts). */
	const handed = ({ bot, owner, from, until, take }: Span) =>
		rows(
			sql,
			Coding,
			`SELECT s.id AS id, h.at AS at, s.title AS title, s.failure AS failure
			FROM bot_handoffs AS h JOIN code_sessions AS s ON s.id = h.id
			WHERE h.to_bot = ? AND h.person = ? AND h.at >= ? AND h.at < ?
			ORDER BY h.at DESC, h.id DESC LIMIT ?`,
			bot,
			owner,
			from,
			until,
			take,
		).map((chat): BotDid => ({
			_tag: "Ran",
			bot,
			id: chat.id,
			at: chat.at,
			cause: "handoff",
			title: chat.title,
			state: chat.failure === null ? "started" : "failed",
			why: null,
			place: { _tag: "Chat", id: chat.id },
		}))

	/**
	 * The coding sessions a delegation to it started. Such a session names no bot: it was made in
	 * the same write as the change of delegate, at the same moment, under an id that says so
	 * (Board.ts, `delegated`). Whoever gave the issue owns the session, and every member may read it.
	 */
	const coding = ({ bot, from, until, take }: Span) =>
		rows(
			sql,
			Coding,
			`SELECT s.id AS id, s.created_at AS at, s.title AS title, s.failure AS failure
			FROM code_sessions AS s WHERE s.id >= 'code_d' AND s.id < 'code_e'
				AND s.created_at >= ? AND s.created_at < ? AND s.id LIKE 'code!_d' || s.created_at || '!_%' ESCAPE '!'
				AND EXISTS (SELECT 1 FROM changes AS c WHERE c.type = 'issue' AND c.record = s.issue
					AND c.field = 'delegate' AND c.at = s.created_at AND c.now = json_quote(?))
			ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
			from,
			until,
			bot,
			take,
		).map((session): BotDid => ({
			_tag: "Ran",
			bot,
			id: session.id,
			at: session.at,
			cause: "issue",
			title: session.title,
			state: session.failure === null ? "started" : "failed",
			why: null,
			place: { _tag: "Session", id: session.id },
		}))

	const runs = (span: Span) => [
		...woken(span),
		...inConversation(span),
		...handed(span),
		...coding(span),
	]

	const changes = ({ bot, owner, from, until, take }: Span) => {
		const lines = records.latestBy(bot, from, until, owner, take)
		const standing = new Set(lines.flatMap((line) => (line.standing ? [line.seq] : [])))
		return linesWithHomes(sql, records, lines, (seq) => standing.has(seq)).map((line): BotDid => ({
			_tag: "Changed",
			bot,
			id: `change_${line.seq}`,
			at: line.at,
			line,
		}))
	}

	/**
	 * What it was refused, acting for its person: a teammate's conversation with it is theirs. A call
	 * held for a yes was not refused, whatever the door answered it: it is the ask, in `asked`.
	 */
	const refused = ({ bot, owner, from, until, take }: Span) =>
		rows(
			sql,
			Refusal,
			`SELECT seq, at, command, refused FROM refusals WHERE by = ? AND ("for" IS NULL OR "for" = ?) AND at >= ? AND at < ?
				AND refused <> 'NeedsApproval'
			ORDER BY at DESC, seq DESC LIMIT ?`,
			bot,
			owner,
			from,
			until,
			take,
		).map((each): BotDid => ({
			_tag: "Refused",
			bot,
			id: `refusal_${each.seq}`,
			at: each.at,
			command: each.command,
			refused: each.refused,
		}))

	/** What it asked its person: what it asked a teammate it was shared with is theirs. */
	const asked = ({ bot, owner, from, until, take, now }: Span) =>
		rows(
			sql,
			Ask,
			`SELECT id, asked_at AS askedAt, command, why, state, answered_by AS answeredBy,
				answered_at AS answeredAt, result
			FROM approvals WHERE bot = ? AND "for" = ? AND asked_at >= ? AND asked_at < ?
			ORDER BY asked_at DESC, id DESC LIMIT ?`,
			bot,
			owner,
			from,
			until,
			take,
		).map((each): BotDid => {
			const life = approvalLifeOf(each, now)
			return {
				_tag: "Asked",
				bot,
				id: each.id,
				at: each.askedAt,
				command: each.command,
				why: each.why,
				state: life._tag === "Asked" ? "asked" : life.how,
			}
		})

	/** Its calls a second model looked at, each once. One that never finished was left to its person. */
	const reviewed = ({ bot, owner, from, until, take, now }: Span) =>
		rows(
			sql,
			Review,
			`SELECT r.call, r.at, r.address, r.tool, r.state, r.why
			FROM bot_reviews AS r JOIN code_sessions AS s ON s.id = r.session
			WHERE s.bot = ? AND s.owner = ? AND r.at >= ? AND r.at < ?
			ORDER BY r.at DESC, r.call DESC LIMIT ?`,
			bot,
			owner,
			from,
			until,
			take,
		).map(({ call, at, address, tool, state, why }): BotDid => {
			const unfinished = state === "asking" && at <= now - REVIEW_WITHIN
			return {
				_tag: "Reviewed",
				bot,
				id: `review_${call}`,
				at,
				app: URL.canParse(address) ? new URL(address).host : address,
				tool,
				state: unfinished ? "referred" : state,
				why: unfinished ? "The review never finished." : why,
			}
		})

	const onMachine = (span: Span) =>
		machineActs
			.did(span.bot, span.owner, span)
			.map((act): BotDid => ({ _tag: "OnMachine", bot: span.bot, ...act }))

	const READS = {
		runs,
		changes: (span: Span) => [...changes(span), ...onMachine(span)],
		refused,
		asked: (span: Span) => [...asked(span), ...reviewed(span)],
	} satisfies Readonly<Record<DidKind, (span: Span) => ReadonlyArray<BotDid>>>

	return {
		/**
		 * What one bot did, or all of the caller's, the newest first. Only their person may read it:
		 * not the bot itself, nor a teammate it is shared with.
		 */
		of: ({ bot, kind, span, take }: TimelineAsked, actor: Actor): Timeline => {
			const who = emailOf(actor.by)
			const owner = bot === undefined ? who : ownerOf(bot)
			if (actor.kind !== "person" || owner === undefined || emailOf(owner) !== who) {
				throw refusal("NotFound", "There's no such bot, or it's someone else's.")
			}
			const bots = rows(
				sql,
				Named,
				`SELECT b.id, h.name FROM bots b JOIN hosted_bots h ON h.bot = b.id WHERE b.owner = ?
							ORDER BY h.name, b.id`,
				who,
			)
			const kinds = kind === undefined ? DidKind.literals : [kind]
			const found = (bot === undefined ? bots.map(({ id }) => id) : [bot])
				.flatMap((each) =>
					kinds.flatMap((every) =>
						READS[every]({
							bot: each,
							owner: who,
							from: span?.from ?? 0,
							until: span?.until ?? Number.MAX_SAFE_INTEGER,
							// one more than is answered: whether there is more
							take: take + 1,
							now: actor.at,
						}),
					),
				)
				.toSorted(newestFirst)
			return { did: found.slice(0, take), more: found.length > take, bots }
		},
	}
}
