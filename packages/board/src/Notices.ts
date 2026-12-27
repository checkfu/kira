import { putAway } from "./Docs.ts"
import { ROW_ARCHIVED } from "./DataTables.ts"
import { Effect, Schema } from "effect"
import { STANDS_NOW, TOLD_WORDS } from "./CodeTold.ts"
import { inboxAsksSql, inboxKeeps, inboxKeepsSql } from "./InboxRules.ts"
import { personOnly } from "./People.ts"
import { mayReadHome, readable } from "./Channels.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

/** What a thread or a notice hangs on. */
export const SubjectType = Schema.Literals([
	"issue",
	"project",
	"channel",
	"doc",
	"row",
	// no longer made: kept to read what was written on one before
	"error",
	"automation",
	// a bot that lives in kira, telling its person what it did on its own
	"bot",
	// a coding session, telling its person it rests, needs them, or is over
	"code_session",
	// the workspace itself, telling its owner it can't be backed up
	"workspace",
])
export type SubjectType = typeof SubjectType.Type

/** Where each kind a person can follow by hand is kept: what they wrote in or on follows it too. */
const FOLLOWED_IN = new Map<SubjectType, string>([
	["issue", "issues"],
	["project", "projects"],
	["doc", "docs"],
	["row", "data_rows"],
])

/**
 * Why a person got a notice, strongest first: a notice shows the strongest
 * reason among the causes it still has.
 */
const NoticeReason = Schema.Literals([
	"mention",
	// said in a direct conversation: news to each of its other members
	"direct",
	"assigned",
	// put in a project: made its lead, or added to its members
	"added",
	// taken off an issue by someone else
	"taken_off",
	"regressed",
	// an automation turned itself off, or let triggers go: it says why in words
	"automation_off",
	// a member asks this one to take an automation over, or took theirs over: it says which in words
	"automation_offered",
	"automation_taken",
	// one of its runs waits on a yes for long, failed, went over its budget, or is done
	"run_waiting_long",
	"run_failed",
	"run_over_budget",
	"triggers_dropped",
	"run_done",
	// a bot answered a task it does on its own: its first lines are the excerpt
	"bot_said",
	// a coding session came to stand a way its person should hear of: said in the list's words
	"session",
	"lead",
	"update",
	"status",
	"suggested",
	"unassigned",
	"reply",
	// no backup was kept for a day
	"not_backed_up",
])
type NoticeReason = typeof NoticeReason.Type
/** A reason this version knows; one from a newer version is not. */
export const isNoticeReason = Schema.is(NoticeReason)
/** A subject this version knows; one from a newer version is not. */
export const isSubjectType = Schema.is(SubjectType)

/** Where a person has a notice: unread until opened, done once cleared. */
export const NoticeState = Schema.Literals(["unread", "read", "done"])
export type NoticeState = typeof NoticeState.Type

export const NoticeChange = Schema.Struct({
	id: Schema.Int,
	state: NoticeState,
	/** A time puts it to sleep until then, null wakes it, and absence leaves it alone. */
	until: Schema.optional(Schema.NullOr(Schema.Int)),
	/** Automatic reads name the cause shown. Done and Undo are explicit marks. */
	seen: Schema.optional(Schema.Int),
})

/**
 * One row of a person's inbox: a notice about one issue or project. Its subject's kind and its
 * reason are open on the wire: a page from before reads a kind or a reason added since, and says it
 * in general words, linking to `path`.
 */
export const InboxNotice = Schema.Struct({
	/** What kind of row it is: approvals will be another. */
	kind: Schema.Literal("notice"),
	id: Schema.Int,
	/** The last cause in this row, absent on an older server. */
	cause: Schema.optional(Schema.Int),
	/** One of SubjectType, or a kind added since. */
	subjectType: Schema.String,
	subject: Schema.String,
	/** The issue's or project's title. */
	title: Schema.String,
	/** An issue's number, for its key; null for a project. */
	number: Schema.NullOr(Schema.Int),
	state: NoticeState,
	/** One of NoticeReason, or a reason added since. */
	reason: Schema.String,
	/**
	 * How many changes caused it, still stand, and came since its person last read it: what they
	 * read is not new.
	 */
	count: Schema.Int,
	/** Who made the latest of them: the person, and the bot if one acted for them. */
	by: Schema.String,
	via: Schema.NullOr(Schema.String),
	at: Schema.Int,
	/** The start of the message or update behind the latest, if words caused it. */
	excerpt: Schema.NullOr(Schema.String),
	/** The message behind the latest, so a link opens at it; null when no message caused it. */
	message: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * Where its subject opens, for a kind of subject a page may not know; null for the kinds every
	 * page knows, which link to their own screens.
	 */
	path: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * A doc subject's kind (a doc, a design or a whiteboard), whose own page it opens on; null for
	 * a subject that isn't a doc, and from a server before it.
	 */
	subjectKind: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/**
	 * The reason of the latest cause, the one `by` and `excerpt` are of: what its row says happened.
	 * `reason` is the strongest, which the tabs and counts go by. Null from a server before it.
	 */
	latest: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * Every reason among its standing causes, strongest first: a notice is in each tab one of them
	 * names (an issue someone named you on and then assigned you is in Mentions and in Assigned).
	 * Empty from a server before it.
	 */
	reasons: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/**
	 * When it wakes, if its person put it to sleep: nothing shows it any more, and nothing wakes
	 * it early. The field stays, for a page from before; the inbox lists a sleeping one as it is.
	 */
	snoozedUntil: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * Whether it is a question that stands until it is answered, so it has no Done: it is answered
	 * on its own card or page. False from a server before it.
	 */
	asks: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type InboxNotice = typeof InboxNotice.Type

/** How a person hears of what needs them. */
export const NotifySettings = Schema.Struct({
	/** a notice from the browser while kira is open in a tab that isn't in front */
	browser: Schema.Boolean,
	/** a short sound when a session of theirs comes to rest or asks; false from a server before it */
	sound: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type NotifySettings = typeof NotifySettings.Type

/** A change to it: what is not named stays as it is. */
export const NotifyChange = Schema.Struct({
	browser: Schema.optional(Schema.Boolean),
	sound: Schema.optional(Schema.Boolean),
})
export type NotifyChange = typeof NotifyChange.Type

const SettingsRow = Schema.Struct({ browser: Schema.Int, sound: Schema.Int })

/**
 * What an automation tells the person who turned it on. Kept apart from `entries`, so a page from
 * before reads its inbox as it did.
 */
export const AutomationNoticeReason = Schema.Literals([
	"automation_off",
	"automation_offered",
	"automation_taken",
	"triggers_dropped",
	"run_failed",
	"run_over_budget",
	"run_waiting_long",
	"run_done",
])
export type AutomationNoticeReason = typeof AutomationNoticeReason.Type
/** What makes it once that a run's question has waited long: the approval it asked under. */
export const waitingKey = (approval: string) => `waiting:${approval}`
const AutomationNotice = Schema.Struct({
	id: Schema.Int,
	automation: Schema.String,
	/** The automation's title. */
	title: Schema.String,
	/** Only the two a page from before can read: every one is among `entries`, whose reason is open. */
	reason: Schema.Literals(["automation_off", "triggers_dropped"]),
	/** Why, in a sentence. */
	why: Schema.String,
	state: NoticeState,
	at: Schema.Int,
})
type AutomationNotice = typeof AutomationNotice.Type

export const Inbox = Schema.Struct({
	entries: Schema.Array(InboxNotice),
	/** What automations told this person, newest first. */
	automations: Schema.Array(AutomationNotice).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
	/** Unread rows, for the rail's dot and the sidebar's filters. */
	unread: Schema.Struct({
		all: Schema.Int,
		mention: Schema.Int,
		assigned: Schema.Int,
		/** what bots and sessions told them; 0 from a server before it */
		bots: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	}),
})
export type Inbox = typeof Inbox.Type

/** Whether a subject's notices are what a bot or a coding session told its person. */
const toldByBots = (subjectType: string) => subjectType === "bot" || subjectType === "code_session"

/** One line of history as it is written: what `tell` reads to know who hears of it. */
export interface Line {
	readonly key: string
	readonly type: string
	readonly record: string
	readonly field: string
	readonly was: unknown
	readonly now: unknown
	readonly actor: Actor
	/** the line this one puts back, when it is an undo */
	readonly undoes?: number
}

interface Hears {
	readonly person: string
	readonly reason: NoticeReason
}

/** A subject a line of history tells people of, who hears, and what caused it. */
interface Concern {
	readonly subject: readonly [SubjectType, string]
	readonly hear: ReadonlyArray<Hears>
	readonly source: readonly [string, string]
	/** whoever did it hears of it too: a bot's suggestion waits on its own person */
	readonly own?: boolean
	/** what it came to, in the board's own word, when no message says it: a new status */
	readonly why?: string
}

/** Who an automation's notices are by: the board's automations, named as a system. */
const AUTOMATIONS_BY = "automations"
/** Who a session's own notices are by: Code, named as a system. */
const CODE_BY = "code"
/** What causes a session's own notice: how it came to stand. */
const CODE_STANDS = "code_stands"
const RANK = NoticeReason.literals
const rankOf = (cause: string) =>
	`CASE ${cause}.reason ${RANK.map((reason, rank) => `WHEN '${reason}' THEN ${rank}`).join(" ")} END`
/** Whether a cause's key begins with one of these, up to a colon. */
const keyBegins = (among: string) =>
	`EXISTS (SELECT 1 FROM json_each(${among}) AS so WHERE substr(notice_causes.key, 1, length(so.value) + 1) = so.value || ':')`
const MENTION = /@([^\s@]+@[^\s@]+\.[^\s@,;:!?)\]]+)/gu
const EXCERPT = 140
const INBOX_TAKE = 200
const Person = Schema.Struct({ person: Schema.String })

const InboxRow = Schema.Struct({
	...InboxNotice.fields,
	kind: Schema.String,
	reason: Schema.Int,
	latest: Schema.Int,
	reasons: Schema.String,
	asks: Schema.Int,
})

const BROADCAST = /(?:^|[\s([{"'“‘])@(channel|here)(?![\p{L}\p{N}_@.]|[^\s@,;:]*@)/giu

/** How long ago someone spoke in a channel for "@here" to still reach them. */
const HERE_FOR = 86_400_000

/**
 * Whom a channel's message calls to all at once: "@channel" every member, "@here" those who have
 * lately been talking there. The widest of the two it holds; none for neither.
 */
const broadcastOf = (body: string): "channel" | "here" | null => {
	const called = new Set(
		Array.from(body.matchAll(BROADCAST), (match) => (match[1] ?? "").toLowerCase()),
	)
	return called.has("channel") ? "channel" : called.has("here") ? "here" : null
}

/** Whether a message names a person the way the editor writes it: "@ada@example.com". */
export const namesAPerson = (body: string): boolean => body.match(MENTION) !== null

/** A member as a mention can name them. */
export interface Member {
	readonly email: string
	readonly name: string
}

const NAME_CHAR = /[\p{L}\p{N}_]/u

/** A member named by their name in a body: where "@name" starts, how long it is, and who. */
interface NameMention {
	readonly at: number
	readonly length: number
	readonly email: string
}

/** The mentions of a member by name ("@Ada"): a name only one member has, as a whole word. */
const namesIn = (
	body: string,
	members: ReadonlyArray<Member>,
	channel: boolean,
): ReadonlyArray<NameMention> => {
	const found: Array<NameMention> = []
	const byName = new Map<string, Array<Member>>()
	for (const member of members) {
		const name = member.name.toLowerCase()
		if (channel && (name === "here" || name === "channel")) {
			continue
		}
		byName.set(name, [...(byName.get(name) ?? []), member])
	}
	const addresses = new Set(Array.from(body.matchAll(MENTION), (match) => match.index))
	const lower = body.toLowerCase()
	for (const [name, named] of byName) {
		const [only, ...others] = named
		if (only === undefined || others.length > 0 || name === "") {
			continue
		}
		for (let at = lower.indexOf(`@${name}`); at !== -1; at = lower.indexOf(`@${name}`, at + 1)) {
			const before = at === 0 ? "" : (body[at - 1] ?? "")
			const after = body[at + 1 + name.length]
			if (
				(before === "" || /[\s([{"'“‘]/u.test(before)) &&
				!addresses.has(at) &&
				(after === undefined || !NAME_CHAR.test(after))
			) {
				found.push({ at, length: 1 + name.length, email: only.email })
			}
		}
	}
	return found
}

/**
 * Who a message mentions, each once, in the order written. The editor writes
 * a mention as the member's email ("@ada@example.com"); a bot may write a
 * name ("@Ada"), which counts only when exactly one member has it.
 */
export const mentionsIn = (
	body: string,
	members: ReadonlyArray<Member>,
	channel = false,
): ReadonlyArray<string> => {
	const emails = new Set(members.map((member) => member.email))
	const found: Array<{ readonly at: number; readonly email: string }> = []
	for (const match of body.matchAll(MENTION)) {
		const email = (match[1] ?? "").replace(/(?<!\.)\.+$/u, "").toLowerCase()
		if (emails.has(email)) {
			found.push({ at: match.index, email })
		}
	}
	found.push(...namesIn(body, members, channel))
	return [...new Set(found.toSorted((a, b) => a.at - b.at).map((each) => each.email))]
}

/**
 * A body with each member named by name ("@Ada") written as the editor writes a mention, by their
 * email: it is drawn as a mention, and still names them after a rename.
 */
export const mentionsByEmail = (
	body: string,
	members: ReadonlyArray<Member>,
	channel = false,
): string => {
	let written = ""
	let from = 0
	// "@Ada Byron" is not Ada: of two names at one place, the longer
	const named = namesIn(body, members, channel).toSorted(
		(a, b) => a.at - b.at || b.length - a.length,
	)
	for (const { at, length, email } of named) {
		// already written as an email: "@ada@example.com" is left as it is
		if (at >= from && body[at + length] !== "@") {
			written += `${body.slice(from, at)}@${email}`
			from = at + length
		}
	}
	return written + body.slice(from)
}

/** What starts a line of a doc's text as a list item, a to-do, a heading or a quote: not its words. */
const LEAD = /^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/u

/** Each person named in a record's text, with the first line that names them: what their notice quotes. */
const linesNaming = (text: string, members: ReadonlyArray<Member>): ReadonlyMap<string, string> => {
	const lines = new Map<string, string>()
	for (const line of text.split("\n").map((each) => each.trim().replace(LEAD, ""))) {
		for (const person of line.includes("@") ? mentionsIn(line, members) : []) {
			if (!lines.has(person)) {
				lines.set(person, line)
			}
		}
	}
	return lines
}

/**
 * Notices, follows and read marks: a person's own state about threads.
 * Plain rows beside history, never in it and never undone; only people have
 * them.
 *
 * A notice is made in one place, `tell`, which Records calls for every line
 * of history in the same transaction as the change: whoever the change
 * concerns hears of it then, or the change doesn't happen.
 */
/** What a notice, `n`, is about: one of these, by the kind of its subject. */
const SUBJECTS = `LEFT JOIN issues ON n.subject_type = 'issue' AND issues.id = n.subject
	LEFT JOIN projects ON n.subject_type = 'project' AND projects.id = n.subject
	LEFT JOIN channels ON n.subject_type = 'channel' AND channels.id = n.subject
	LEFT JOIN docs ON n.subject_type = 'doc' AND docs.id = n.subject
	LEFT JOIN data_rows AS r ON n.subject_type = 'row' AND r.id = n.subject
	LEFT JOIN data_tables AS t ON t.id = r.table_id
	LEFT JOIN automations ON n.subject_type = 'automation' AND automations.id = n.subject
	LEFT JOIN bots AS subject_bots ON n.subject_type = 'bot' AND subject_bots.id = n.subject
	-- a session's own notice; a chat with a bot is a session too, and tells through its bot
	LEFT JOIN code_sessions AS told_sessions ON n.subject_type = 'code_session' AND told_sessions.id = n.subject AND told_sessions.bot IS NULL`
/** The last cause of a notice, `n`, that the inbox keeps, and the line of history behind it. */
const LAST = `JOIN notice_causes AS last ON last.notice = n.id AND last.seq = (
		SELECT MAX(seq) FROM notice_causes
		WHERE notice = n.id AND live = 1 AND ${inboxKeepsSql("n", "notice_causes")})
	LEFT JOIN changes AS latest ON latest.seq = last.seq`
/**
 * The notices a person's inbox holds, each with when it was last caused: nothing more is read of
 * them, as somebody who never clears theirs holds thousands and is shown the newest.
 */
const HELD = `SELECT n.id, COALESCE(last.at, latest.at) AS at
	FROM notices AS n
	-- only what the inbox holds (InboxRules.ts): at least one live kept cause
	${LAST}
	${SUBJECTS}
	WHERE n.person = ?1 AND n.state != 'done'
		-- a direct conversation's notices only while the person may read it
		AND (channels.id IS NULL OR ${readable.channel("channels", "?2")})
		AND COALESCE(issues.archived, projects.archived, channels.archived, ${putAway("docs")}, ${ROW_ARCHIVED}, automations.archived, told_sessions.archived, 1 - subject_bots.connected, CASE n.subject_type WHEN 'workspace' THEN 0 END) = 0`

/** The rows of these notices, oldest first. */
const INBOX_ROWS = `SELECT 'notice' AS kind, n.id, last.seq AS cause, n.subject_type AS subjectType, n.subject, n.snoozed_until AS snoozedUntil,
		COALESCE(issues.title, projects.title, channels.title, docs.title, t.title, automations.title, told_by.name, told_sessions.title, CASE n.subject_type WHEN 'workspace' THEN 'Backup' END) AS title, issues.number AS number, docs.kind AS subjectKind, n.state,
		MIN(${rankOf("c")}) AS reason, ${rankOf("last")} AS latest,
		EXISTS (SELECT 1 FROM notice_causes AS ask_c
			WHERE ask_c.notice = n.id AND ask_c.live = 1 AND ${inboxAsksSql("n", "ask_c")}) AS asks,
		COALESCE(GROUP_CONCAT(DISTINCT ${rankOf("c")}), '') AS reasons,
		-- what came since its person last read it; never read, all of it
		SUM(COALESCE(c.at, caused.at, 0) > COALESCE(read_mark.at, -1)) AS count,
		-- what an automation told them is by Automations, when it told them, in its own words
		-- and what a bot said on its own is by the bot
		CASE WHEN last.source_type = 'automation' THEN '${AUTOMATIONS_BY}' WHEN last.source_type IN ('bot_chat', 'bot_task', 'bot_limit', 'bot_left', 'bot_link') THEN n.subject WHEN last.source_type = '${CODE_STANDS}' THEN '${CODE_BY}' WHEN last.source_type = 'backup' THEN 'kira' ELSE COALESCE(latest.on_behalf, latest.by) END AS by,
		CASE WHEN last.source_type IN ('automation', 'bot_chat', 'bot_task', 'bot_limit', 'bot_left', 'bot_link', 'backup', '${CODE_STANDS}') THEN NULL WHEN latest.kind = 'agent' THEN latest.by END AS via,
		COALESCE(last.at, latest.at) AS at,
		-- a session's words are kira's own sentences, said whole; a person's words are cut
		CASE WHEN last.source_type = '${CODE_STANDS}' THEN
			-- what came to rest says how the session stands now once it has ended, as a person last left it
			CASE WHEN last.why = '${TOLD_WORDS.ready}' AND told_sessions.reviewed = 1 THEN '${STANDS_NOW.reviewed}' WHEN last.why IN ('${TOLD_WORDS.ready}', '${TOLD_WORDS.needs_you}') AND told_sessions.state = 'ended' THEN '${STANDS_NOW.ended}' ELSE last.why END
		WHEN last.source_type = 'backup' THEN last.why
		ELSE substr(COALESCE(messages.body, updates.description, suggestions.summary, last.why), 1, ${EXCERPT}) END AS excerpt,
		-- only a message cause joins a message: a status change or an update names none
		messages.id AS message,
		CASE n.subject_type WHEN 'automation' THEN
			-- what it told of one of its runs (its source is the run, as a1.3) opens that run
			'/automation/' || n.subject || CASE WHEN last.source_type = 'automation' AND last.source != n.subject THEN '/run/' || substr(last.source, length(n.subject) + 2) ELSE '' END
		WHEN 'workspace' THEN '/settings/backup' WHEN 'code_session' THEN '/code/' || n.subject WHEN 'bot' THEN
			-- what it said in a chat opens the chat; what became of a task opens the bot, where its tasks are
			-- a limit and its chat app are set in the bot's settings: the places the app names there (routes.ts, BotSetting)
			CASE last.source_type WHEN 'bot_task' THEN '/bots/yours/' || n.subject WHEN 'bot_limit' THEN '/bots/yours/' || n.subject || '/settings#costs' WHEN 'bot_left' THEN '/bots/yours/' || n.subject WHEN 'bot_link' THEN '/bots/yours/' || n.subject || '/settings#chat-app' ELSE '/bots/chats/' || last.source END
		END AS path
	FROM notices AS n
	JOIN notice_causes AS c ON c.notice = n.id AND c.live = 1 AND ${inboxKeepsSql("n", "c")}
	LEFT JOIN changes AS caused ON caused.seq = c.seq
	LEFT JOIN read_marks AS read_mark ON read_mark.person = n.person AND read_mark.subject_type = n.subject_type AND read_mark.subject = n.subject
	${SUBJECTS}
	LEFT JOIN hosted_bots AS told_by ON n.subject_type = 'bot' AND told_by.bot = n.subject
	${LAST}
	LEFT JOIN messages ON last.source_type = 'message' AND messages.id = last.source
	LEFT JOIN updates ON last.source_type = 'update' AND updates.id = last.source
	LEFT JOIN suggestions ON last.source_type = 'suggestion' AND suggestions.id = last.source
	WHERE n.id IN (SELECT value FROM json_each(?))
		GROUP BY n.id
		ORDER BY at ASC, n.id ASC`

export const makeNotices = (sql: Sql) => {
	const members = () =>
		rows(
			sql,
			Schema.Struct({ email: Schema.String, name: Schema.String }),
			"SELECT email, name FROM people WHERE state = 'active'",
		)
	const followers = (type: string, id: string) =>
		rows(
			sql,
			Person,
			"SELECT person FROM follows WHERE subject_type = ? AND subject = ? AND following = 1",
			type,
			id,
		).map((row) => row.person)
	/** Follows a thread for a person who is a member; `again` clears an unfollow. */
	const follow = (person: string, type: string, id: string, at: number, again: boolean) =>
		again
			? sql.run(
					`INSERT INTO follows (person, subject_type, subject, following, at)
					SELECT email, ?, ?, 1, ? FROM people WHERE email = ? AND state = 'active'
					ON CONFLICT DO UPDATE SET following = 1, at = excluded.at`,
					type,
					id,
					at,
					person,
				)
			: sql.run(
					`INSERT INTO follows (person, subject_type, subject, following, at)
					SELECT email, ?, ?, 1, ? FROM people WHERE email = ? AND state = 'active'
					ON CONFLICT DO NOTHING`,
					type,
					id,
					at,
					person,
				)
	/** An issue or project has someone again: the notices that it had nobody are withdrawn. */
	const taken = (type: SubjectType, id: string) =>
		sql.run(
			"UPDATE notice_causes SET live = 0 WHERE reason = 'unassigned' AND source_type = ? AND source = ?",
			type,
			id,
		)
	/** Whether this address was a member and has been removed. */
	const removed = (email: string) =>
		any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'removed'", email)
	const one = <A>(schema: Schema.Codec<A, unknown>, query: string, ...binds: Array<string>) =>
		rows(sql, schema, query, ...binds)[0]

	/** Who a line of history concerns, and what about. Reads only for the lines that can concern someone. */
	const concern = (line: Line): Concern | undefined => {
		const { type, field, record } = line
		if (type === "message" && field === "created") {
			const message = one(
				Schema.Struct({
					home_type: SubjectType,
					home: Schema.String,
					parent: Schema.NullOr(Schema.String),
					author: Schema.String,
					body: Schema.String,
				}),
				"SELECT home_type, home, parent, author, body FROM messages WHERE id = ?",
				record,
			)
			if (message === undefined) {
				return undefined
			}
			const directMembers = rows(
				sql,
				Schema.Struct({ person: Schema.String }),
				`SELECT person FROM channel_members WHERE channel = ?
					AND EXISTS (SELECT 1 FROM channels WHERE id = ? AND direct IS NOT NULL)`,
				message.home,
				message.home,
			).map((row) => row.person)
			if (message.home_type === "channel" && directMembers.length > 0) {
				// a direct conversation is one conversation: whatever is said there is news to each of
				// its other members, a reply as much as a first message
				follow(message.author, "message", message.parent ?? record, line.actor.at, true)
				// one who muted the conversation hears of it no more
				const mutedHere = new Set(
					rows(
						sql,
						Schema.Struct({ person: Schema.String }),
						"SELECT person FROM channel_mutes WHERE channel = ?",
						message.home,
					).map((row) => row.person),
				)
				return {
					subject: ["channel", message.home],
					source: ["message", record],
					hear: directMembers
						.filter((person) => !mutedHere.has(person))
						.map((person) => ({ person, reason: "direct" as const })),
				}
			}
			if (message.home_type === "channel") {
				// A channel is many conversations: a post there is news to nobody but whom it
				// mentions. Each top message is a thread of its own, followed by whoever
				// started it or replied, and a reply tells them.
				const top = message.parent ?? record
				// one who muted the channel hears of a reply no more: only of a mention
				const muted = new Set(
					rows(
						sql,
						Schema.Struct({ person: Schema.String }),
						"SELECT person FROM channel_mutes WHERE channel = ?",
						message.home,
					).map((row) => row.person),
				)
				const heard =
					message.parent === null
						? []
						: followers("message", top).filter((person) => !muted.has(person))
				follow(message.author, "message", top, line.actor.at, true)
				const called = broadcastOf(message.body)
				const everyone = members().map((member) => member.email)
				const calledIn =
					called === "channel"
						? everyone
						: called === "here"
							? rows(
									sql,
									Person,
									`SELECT DISTINCT author AS person FROM messages
									WHERE home_type = 'channel' AND home = ? AND archived = 0 AND created_at > ?`,
									message.home,
									line.actor.at - HERE_FOR,
								)
									.map((row) => row.person)
									.filter((person) => everyone.includes(person))
							: []
				return {
					subject: ["channel", message.home],
					source: ["message", record],
					hear: [
						...[...new Set([...mentionsIn(message.body, members(), true), ...calledIn])].map(
							(person) => ({
								person,
								reason: "mention" as const,
							}),
						),
						...heard.map((person) => ({ person, reason: "reply" as const })),
					],
				}
			}
			// posting in a thread follows it, even after an unfollow
			follow(message.author, message.home_type, message.home, line.actor.at, true)
			return {
				subject: [message.home_type, message.home],
				source: ["message", record],
				hear: [
					...mentionsIn(message.body, members()).map((person) => ({
						person,
						reason: "mention" as const,
					})),
					...followers(message.home_type, message.home).map((person) => ({
						person,
						reason: "reply" as const,
					})),
				],
			}
		}
		if (type === "message" && field === "body" && typeof line.now === "string") {
			// an edit tells only whom it newly mentions: who was mentioned already heard
			const message = one(
				Schema.Struct({ home_type: SubjectType, home: Schema.String }),
				"SELECT home_type, home FROM messages WHERE id = ?",
				record,
			)
			const everyone = members()
			const channel = message?.home_type === "channel"
			const before = new Set(
				typeof line.was === "string" ? mentionsIn(line.was, everyone, channel) : [],
			)
			const added = mentionsIn(line.now, everyone, channel).filter((person) => !before.has(person))
			return message === undefined || added.length === 0
				? undefined
				: {
						subject: [message.home_type, message.home],
						source: ["message", record],
						hear: added.map((person) => ({ person, reason: "mention" as const })),
					}
		}
		if (type === "issue" && field === "description" && typeof line.now === "string") {
			// naming someone in an issue's description tells them, as a mention in its thread does;
			// an edit tells only whom it newly names
			const everyone = members()
			const before = new Set(typeof line.was === "string" ? mentionsIn(line.was, everyone) : [])
			const added = mentionsIn(line.now, everyone).filter((person) => !before.has(person))
			return added.length === 0
				? undefined
				: {
						subject: ["issue", record],
						source: ["issue", record],
						hear: added.map((person) => ({ person, reason: "mention" as const })),
					}
		}
		if (type === "issue" && field === "created") {
			// whoever files an issue follows it
			follow(personFor(line.actor), "issue", record, line.actor.at, false)
			const assignee = one(
				Schema.Struct({ assignee: Schema.NullOr(Schema.String) }),
				"SELECT assignee FROM issues WHERE id = ?",
				record,
			)
			if (typeof assignee?.assignee !== "string") {
				return undefined
			}
			follow(assignee.assignee, "issue", record, line.actor.at, false)
			return {
				subject: ["issue", record],
				source: ["issue", record],
				hear: [{ person: assignee.assignee, reason: "assigned" }],
			}
		}
		if (type === "issue" && field === "assignee") {
			// taken off it by another: they hear it, unless they were removed from the workspace (said below)
			const takenOff =
				typeof line.was === "string" && line.was !== line.now && !removed(line.was)
					? [{ person: line.was, reason: "taken_off" as const }]
					: []
			if (typeof line.now !== "string") {
				// taken from someone who was removed: whoever follows the issue hears it has nobody now
				return typeof line.was === "string" && removed(line.was)
					? {
							subject: ["issue", record],
							source: ["issue", record],
							hear: followers("issue", record).map((person) => ({
								person,
								reason: "unassigned" as const,
							})),
						}
					: takenOff.length === 0
						? undefined
						: { subject: ["issue", record], source: ["issue", record], hear: takenOff }
			}
			// whoever is assigned follows it
			follow(line.now, "issue", record, line.actor.at, false)
			return {
				subject: ["issue", record],
				source: ["issue", record],
				hear: [{ person: line.now, reason: "assigned" }, ...takenOff],
			}
		}
		if (
			type === "issue" &&
			field === "status" &&
			(line.now === "done" || line.now === "canceled")
		) {
			// the last open issue of a project is done: its lead hears of it
			const project = one(
				Schema.Struct({ id: Schema.String, lead: Schema.NullOr(Schema.String) }),
				`SELECT projects.id, projects.lead FROM issues JOIN projects ON projects.id = issues.project
				WHERE issues.id = ? AND projects.lead IS NOT NULL`,
				record,
			)
			if (
				project === undefined ||
				project.lead === null ||
				any(
					sql,
					"SELECT 1 FROM issues WHERE project = ? AND archived = 0 AND status NOT IN ('done', 'canceled', 'duplicate')",
					project.id,
				)
			) {
				return undefined
			}
			return {
				subject: ["project", project.id],
				source: ["issue", record],
				hear: [{ person: project.lead, reason: "lead" }],
			}
		}
		if (type === "suggestion" && field === "created") {
			const suggestion = one(
				Schema.Struct({ doc: Schema.String, author: Schema.NullOr(Schema.String) }),
				"SELECT doc, author FROM suggestions WHERE id = ?",
				record,
			)
			return suggestion === undefined
				? undefined
				: {
						subject: ["doc", suggestion.doc],
						source: ["suggestion", record],
						hear: (suggestion.author === null ? [] : [suggestion.author]).map((person) => ({
							person,
							reason: "suggested" as const,
						})),
						own: suggestion.author !== null,
					}
		}
		if (type === "project" && field === "status") {
			return {
				subject: ["project", record],
				source: ["project", record],
				hear: followers("project", record).map((person) => ({ person, reason: "status" as const })),
				...(typeof line.now === "string" ? { why: line.now } : {}),
			}
		}
		// those put in a project follow it, as its lead does: what happens to it reaches them.
		// Being put in is no notice: only being made its lead is (the inbox keeps `added` for it).
		if (type === "project" && field === "members" && typeof line.now === "string") {
			const had = typeof line.was === "string" ? line.was.split(" ") : []
			const coming = line.now.split(" ").filter((each) => !had.includes(each))
			for (const added of coming) {
				follow(added, "project", record, line.actor.at, false)
			}
			return undefined
		}
		if (type === "project" && field === "created") {
			follow(personFor(line.actor), "project", record, line.actor.at, false)
			const lead = one(
				Schema.Struct({ lead: Schema.NullOr(Schema.String) }),
				"SELECT lead FROM projects WHERE id = ?",
				record,
			)
			if (typeof lead?.lead === "string") {
				follow(lead.lead, "project", record, line.actor.at, false)
			}
			return undefined
		}
		if (type === "project" && field === "lead" && typeof line.now === "string") {
			follow(line.now, "project", record, line.actor.at, false)
			return {
				subject: ["project", record],
				source: ["project", record],
				hear: [{ person: line.now, reason: "added" }],
			}
		}
		if (
			type === "project" &&
			field === "lead" &&
			typeof line.was === "string" &&
			removed(line.was)
		) {
			// its lead was removed: whoever follows the project hears it has none now
			return {
				subject: ["project", record],
				source: ["project", record],
				hear: followers("project", record).map((person) => ({
					person,
					reason: "unassigned" as const,
				})),
			}
		}
		return undefined
	}

	/**
	 * An issue's status changed: whoever follows it hears, beside anything else the change tells (the
	 * last open issue of a project done tells its lead of the project).
	 */
	const statusTold = (line: Line): Concern | undefined =>
		line.type === "issue" && line.field === "status"
			? {
					subject: ["issue", line.record],
					source: ["issue", line.record],
					hear: followers("issue", line.record).map((person) => ({
						person,
						reason: "status" as const,
					})),
					...(typeof line.now === "string" ? { why: line.now } : {}),
				}
			: undefined

	/** Each subject a line of history tells someone of. */
	const concerns = (line: Line): ReadonlyArray<Concern> =>
		[concern(line), statusTold(line)].filter((found) => found !== undefined)

	/** Whether what a suggestion asks still waits to be decided: what told of it stands only while it does. */
	const suggestionStands = (id: string, waits: boolean): void => {
		sql.run(
			"UPDATE notice_causes SET live = ? WHERE source_type = 'suggestion' AND source = ?",
			waits ? 1 : 0,
			id,
		)
	}

	/**
	 * What a line of history makes no longer so is withdrawn from whoever was told it, whoever wrote
	 * the line: kira itself, or history brought in, puts a thing right as a person does. What a
	 * message or update caused goes while it is down, and is back when it is up.
	 */
	const pastBy = (line: Line) => {
		const { type, field, record } = line
		if (type === "issue" && field === "assignee") {
			// the one it was taken from hears no more of the assignment, nor that their bot let it go
			if (typeof line.was === "string") {
				sql.run(
					`UPDATE notice_causes SET live = 0
					WHERE (reason = 'assigned' AND source_type = 'issue' AND source = ?1
							OR reason = 'unassigned' AND source_type = 'code_session')
						AND notice IN (SELECT id FROM notices WHERE person = ?2 AND subject_type = 'issue' AND subject = ?1)`,
					record,
					line.was,
				)
			}
			if (typeof line.now === "string") {
				taken("issue", record)
				// it is theirs again: that it was taken from them is past
				sql.run(
					`UPDATE notice_causes SET live = 0
					WHERE reason = 'taken_off' AND source_type = 'issue' AND source = ?1
						AND notice IN (SELECT id FROM notices WHERE person = ?2 AND subject_type = 'issue' AND subject = ?1)`,
					record,
					line.now,
				)
			}
		}
		// out of a project, by taking them from its members or its lead: being put in it is no news now
		if (type === "project" && (field === "members" || field === "lead")) {
			sql.run(
				`UPDATE notice_causes SET live = 0
				WHERE reason = 'added' AND source_type = 'project' AND source = ?1
					AND notice IN (
						SELECT notices.id FROM notices JOIN projects ON projects.id = ?1
						WHERE notices.subject_type = 'project' AND notices.subject = ?1
							AND notices.person IS NOT projects.lead
							AND instr(' ' || COALESCE(projects.members, '') || ' ', ' ' || notices.person || ' ') = 0)`,
				record,
			)
		}
		// a bot has it again: that its session ended and it has it no longer is past
		if (type === "issue" && field === "delegate" && typeof line.now === "string") {
			sql.run(
				`UPDATE notice_causes SET live = 0
				WHERE reason = 'unassigned' AND source_type = 'code_session' AND notice IN (
					SELECT notices.id FROM people JOIN notices
						ON notices.person = people.email AND notices.subject_type = 'issue' AND notices.subject = ?)`,
				record,
			)
		}
		if (type === "project" && field === "lead" && typeof line.now === "string") {
			taken("project", record)
		}
		if (type === "suggestion" && field === "archived") {
			suggestionStands(
				record,
				line.now !== true &&
					!any(sql, "SELECT 1 FROM suggestions WHERE id = ? AND state = 'settled'", record),
			)
		}
		if ((line.type === "message" || line.type === "update") && line.field === "archived") {
			sql.run(
				"UPDATE notice_causes SET live = ? WHERE source_type = ? AND source = ?",
				line.now === true ? 0 : 1,
				line.type,
				line.record,
			)
		}
	}

	const tell = (line: Line) => {
		pastBy(line)
		// history brought in or written by kira itself tells nobody
		if (line.actor.door === "import" || line.actor.door === "system") {
			return
		}
		for (const found of concerns(line)) {
			tellOne(line, found)
		}
	}

	/** Tells whom one subject of a line concerns, each once, with the strongest reason it gives them. */
	const tellOne = (line: Line, found: Concern) => {
		// nobody hears of what they may not read: a mention of someone outside a direct
		// conversation tells them nothing, and adds them to nothing
		const [subjectType, subject] = found.subject
		const told = {
			...found,
			hear: found.hear.filter(({ person }) => mayReadHome(sql, subjectType, subject, person)),
		}
		const self = personFor(line.actor)
		// one cause per person for a line: the strongest reason it gives them
		const strongest = new Map<string, NoticeReason>()
		for (const { person, reason } of told.hear) {
			const was = strongest.get(person)
			// its own person is told of a bot's suggestion, which waits on them, and where one that
			// somebody else woke names them: it lacks what is theirs, and only they can have it done
			const named = line.actor.bare === true && reason === "mention"
			if (
				(person !== self || told.own === true || named) &&
				(was === undefined || RANK.indexOf(reason) < RANK.indexOf(was))
			) {
				strongest.set(person, reason)
			}
		}
		if (strongest.size === 0) {
			return
		}
		const [seq] = rows(
			sql,
			Schema.Struct({ seq: Schema.Int }),
			"SELECT seq FROM changes WHERE key = ?",
			line.key,
		)
		if (seq !== undefined) {
			const { why } = told
			cause(
				told.subject,
				told.source,
				strongest,
				seq.seq,
				new Map(why === undefined ? [] : [...strongest.keys()].map((person) => [person, why])),
			)
		}
	}

	/** Writes each person's notice on a subject, and its cause: the line of history at `seq`. */
	const cause = (
		[subjectType, subject]: readonly [SubjectType, string],
		source: readonly [string, string],
		heard: ReadonlyMap<string, NoticeReason>,
		seq: number,
		// the words each was told in, when the cause is no message of its own: a doc's line
		whys: ReadonlyMap<string, string> = new Map(),
	) => {
		// what the cause is as facts, per person: whether it is kept decides a Done notice comes back
		const keeps = (person: string, reason: NoticeReason) =>
			inboxKeeps({
				subjectType,
				reason,
				sourceType: source[0],
				why: whys.get(person) ?? null,
				key: null,
			})
		const said = [...heard].map(([person, reason]) => ({
			person,
			reason,
			why: whys.get(person) ?? null,
		}))
		const of = (kept: boolean) =>
			JSON.stringify(said.filter((each) => keeps(each.person, each.reason) === kept))
		// only members hear: bots and strangers are not in people. A cause the inbox doesn't hold
		// still writes its notice and cause, but wakes nobody: a Done notice stays Done.
		sql.run(
			`INSERT INTO notices (person, subject_type, subject, state)
			SELECT people.email, ?, ?, 'unread' FROM json_each(?) AS j JOIN people ON people.email = j.value ->> 'person' AND people.state = 'active'
			WHERE true
			ON CONFLICT (person, subject_type, subject) DO NOTHING`,
			subjectType,
			subject,
			of(false),
		)
		sql.run(
			`INSERT INTO notices (person, subject_type, subject, state)
			SELECT people.email, ?, ?, 'unread' FROM json_each(?) AS j JOIN people ON people.email = j.value ->> 'person' AND people.state = 'active'
			WHERE true
			ON CONFLICT (person, subject_type, subject) DO UPDATE SET state = 'unread', snoozed_until = NULL`,
			subjectType,
			subject,
			of(true),
		)
		sql.run(
			`INSERT INTO notice_causes (notice, seq, reason, source_type, source, live, why)
			SELECT notices.id, ?, j.value ->> 'reason', ?, ?, 1, j.value ->> 'why'
			FROM json_each(?) AS j
			JOIN notices ON notices.person = j.value ->> 'person' AND notices.subject_type = ? AND notices.subject = ?`,
			seq,
			source[0],
			source[1],
			JSON.stringify(said),
			subjectType,
			subject,
		)
	}

	const mine = (id: number, actor: Actor) => {
		personOnly("Notice", actor)
		if (!any(sql, "SELECT 1 FROM notices WHERE id = ? AND person = ?", id, personFor(actor))) {
			throw refusal("NotFound")
		}
	}

	/**
	 * What something tells one person on its own, in its own words: one notice on the subject, a
	 * cause each time, the words its excerpt. The key makes it once; only a member hears; a
	 * notice put away comes back unread.
	 */
	const toldOn = (
		notice: {
			readonly person: string
			readonly subject: readonly [SubjectType, string]
			readonly reason: NoticeReason
			readonly source: readonly [string, string]
			readonly said: string
			readonly key: string
		},
		at: number,
	) =>
		sql.atomically(() => {
			if (any(sql, "SELECT 1 FROM notice_causes WHERE key = ?", notice.key)) {
				return
			}
			const [subjectType, subject] = notice.subject
			// a cause the inbox doesn't hold still writes its notice and cause, but wakes nobody:
			// a Done notice stays Done (InboxRules.ts)
			const kept = inboxKeeps({
				subjectType,
				reason: notice.reason,
				sourceType: notice.source[0],
				why: notice.said,
				key: notice.key,
			})
			sql.run(
				`INSERT INTO notices (person, subject_type, subject, state)
				SELECT email, ?, ?, 'unread' FROM people WHERE email = ? AND state = 'active'
				ON CONFLICT (person, subject_type, subject) ${kept ? "DO UPDATE SET state = 'unread', snoozed_until = NULL" : "DO NOTHING"}`,
				subjectType,
				subject,
				notice.person,
			)
			sql.run(
				`INSERT INTO notice_causes (notice, seq, reason, source_type, source, live, why, at, key)
				SELECT notices.id,
					MAX(COALESCE((SELECT MAX(seq) FROM changes), 0),
						COALESCE((SELECT MAX(seq) + 1 FROM notice_causes WHERE notice = notices.id), 0)),
					?, ?, ?, 1, ?, ?, ?
				FROM notices WHERE person = ? AND subject_type = ? AND subject = ?`,
				notice.reason,
				notice.source[0],
				notice.source[1],
				notice.said,
				at,
				notice.key,
				notice.person,
				subjectType,
				subject,
			)
		})

	/** What a bot tells its person on its own: one notice per bot, a cause each time, its words the excerpt. */
	const toldByBot = (
		notice: {
			readonly person: string
			readonly bot: string
			readonly sourceType: "bot_chat" | "bot_task" | "bot_limit" | "bot_left" | "bot_link"
			readonly source: string
			readonly said: string
			readonly key: string
		},
		at: number,
	) =>
		toldOn(
			{
				person: notice.person,
				subject: ["bot", notice.bot],
				reason: "bot_said",
				source: [notice.sourceType, notice.source],
				said: notice.said,
				key: notice.key,
			},
			at,
		)

	/**
	 * What was told of how something stood is no longer so: withdrawn, but for what came of anything
	 * else. Which it is, is how its key begins, up to a colon.
	 */
	const past = (
		[sourceType, source]: readonly [string, string],
		keys: ReadonlyArray<string>,
		stillSo: ReadonlyArray<string> = [],
	): void => {
		sql.run(
			`UPDATE notice_causes SET live = 0
			WHERE source_type = ?1 AND source = ?2 AND live = 1 AND ${keyBegins("?3")} AND NOT ${keyBegins("?4")}`,
			sourceType,
			source,
			JSON.stringify(keys),
			JSON.stringify(stillSo),
		)
	}

	/** How the person hears of things: notices on unless they turned them off, the sound off until they turn it on. */
	const settingsOf = (person: string): NotifySettings => {
		const [row] = rows(
			sql,
			SettingsRow,
			"SELECT notify_browser AS browser, notify_sound AS sound FROM person_settings WHERE person = ?",
			person,
		)
		return { browser: row === undefined || row.browser === 1, sound: row?.sound === 1 }
	}

	return {
		tell,

		/** The members a text names, each once, in the order written. */
		named: (text: string): ReadonlyArray<string> =>
			text.includes("@") ? mentionsIn(text, members()) : [],

		/**
		 * Tells people they were named in a record's own text (a doc's), which is no message and
		 * may change many times within one line of history. Called after every change to that text,
		 * with whoever it newly names (often nobody). Each hears once for that line, however
		 * often the text is saved with their name in it; whoever wrote it is not told, and
		 * history brought in or written by kira itself tells nobody.
		 */
		mentionedIn: (
			type: SubjectType,
			id: string,
			people: ReadonlyArray<string>,
			actor: Actor,
			// the text as saved: each notice quotes the line that names its person
			text: string,
		): void => {
			const [last] = rows(
				sql,
				Schema.Struct({ seq: Schema.Int }),
				"SELECT seq FROM changes WHERE type = ? AND record = ? ORDER BY seq DESC LIMIT 1",
				type,
				id,
			)
			if (last === undefined) {
				return
			}
			// a sitting is one line, written again at each save: what was told for the line it
			// replaced is told for this one, so it stays in the inbox and is not told twice
			const gone = "source_type = ? AND source = ? AND seq NOT IN (SELECT seq FROM changes)"
			sql.run(`UPDATE OR IGNORE notice_causes SET seq = ? WHERE ${gone}`, last.seq, type, id)
			sql.run(`DELETE FROM notice_causes WHERE ${gone}`, type, id)
			// the line as it reads now: a name saved half way through a sentence is quoted whole later
			const lines = linesNaming(text, members())
			const said = JSON.stringify([...lines].map(([person, why]) => ({ person, why })))
			const theirs = `FROM json_each(?2) AS line JOIN notices ON notices.person = line.value ->> 'person'`
			sql.run(
				`UPDATE notice_causes SET why = (SELECT line.value ->> 'why' ${theirs} WHERE notices.id = notice_causes.notice)
				WHERE source_type = ?1 AND source = ?3 AND seq = ?4
					AND notice IN (SELECT notices.id ${theirs} WHERE notices.subject_type = ?1 AND notices.subject = ?3)`,
				type,
				said,
				id,
				last.seq,
			)
			if (people.length === 0 || actor.door === "import" || actor.door === "system") {
				return
			}
			const self = personFor(actor)
			const heard = new Map<string, NoticeReason>()
			for (const person of people) {
				const told = any(
					sql,
					`SELECT 1 FROM notice_causes AS c JOIN notices AS n ON n.id = c.notice
					WHERE n.person = ? AND n.subject_type = ? AND n.subject = ? AND c.seq = ?`,
					person,
					type,
					id,
					last.seq,
				)
				if (person !== self && !told) {
					heard.set(person, "mention")
				}
			}
			if (heard.size > 0) {
				cause([type, id], [type, id], heard, last.seq, lines)
			}
		},

		/**
		 * One person's inbox: their notices that still have a kept cause standing (InboxRules.ts),
		 * on a record that isn't archived, oldest first; done ones aren't in it, and one put to
		 * sleep is listed as it is: the inbox has no sleep.
		 */
		inbox: (person: string, reader = person): Inbox => {
			// past the take, the newest are the ones that stay
			const held = rows(
				sql,
				Schema.Struct({ id: Schema.Int, total: Schema.Int }),
				`SELECT id, COUNT(*) OVER () AS total FROM (${HELD}) ORDER BY at DESC, id DESC LIMIT ?`,
				person,
				reader,
				INBOX_TAKE,
			)
			const entries = rows(sql, InboxRow, INBOX_ROWS, JSON.stringify(held.map(({ id }) => id))).map(
				(row) => ({
					...row,
					kind: "notice" as const,
					reason: RANK[row.reason] ?? "reply",
					latest: RANK[row.latest] ?? "reply",
					reasons: row.reasons
						.split(",")
						.filter((rank) => rank !== "")
						.map(Number)
						.toSorted((a, b) => a - b)
						.map((rank) => RANK[rank] ?? "reply"),
					asks: row.asks === 1,
				}),
			)
			return {
				entries,
				// what automations tell is among the entries now; a page from before reads none here
				automations: [],
				unread: {
					// how many rows the inbox holds: the rail's number, past the take the list shows.
					// Nothing shows read state.
					all: held[0]?.total ?? 0,
					mention: entries.filter((entry) => entry.reasons.includes("mention")).length,
					assigned: entries.filter((entry) => entry.reasons.includes("assigned")).length,
					bots: entries.filter((entry) => toldByBots(entry.subjectType)).length,
				},
			}
		},

		/**
		 * Marks a notice read, unread or done. Reading one moves the read mark
		 * of its thread up to now; marking it unread doesn't move it back. With `until`, it sleeps
		 * until then (a time in ms), or wakes now (null).
		 */
		mark: (id: number, state: NoticeState, actor: Actor, until?: number | null, seen?: number) => {
			mine(id, actor)
			sql.atomically(() => {
				// A read in flight must not reopen Done or read something that arrived in its place.
				if (
					seen !== undefined &&
					!any(
						sql,
						`SELECT 1 FROM notices AS n ${LAST}
						WHERE n.id = ? AND n.state = 'unread' AND last.seq = ?`,
						id,
						seen,
					)
				) {
					return
				}
				sql.run("UPDATE notices SET state = ? WHERE id = ?", state, id)
				// a time puts it to sleep until then; null wakes it; none leaves it as it is
				if (until !== undefined) {
					sql.run("UPDATE notices SET snoozed_until = ? WHERE id = ?", until, id)
				} else if (state === "read") {
					// read once its time has passed: it is awake, and stays read
					sql.run(
						"UPDATE notices SET snoozed_until = NULL WHERE id = ? AND snoozed_until <= ?",
						id,
						actor.at,
					)
				}
				if (state === "read") {
					sql.run(
						`INSERT INTO read_marks (person, subject_type, subject, at)
						SELECT person, subject_type, subject, ? FROM notices WHERE id = ?
						ON CONFLICT DO UPDATE SET at = MAX(at, excluded.at)`,
						actor.at,
						id,
					)
				}
			})
		},

		/**
		 * An automation tells a person something. The key makes it once: told again with the same key,
		 * nothing new is noticed.
		 */
		fromAutomation: (
			notice: {
				readonly person: string
				readonly automation: string
				/** the run it is about, by its id; left out, the automation itself */
				readonly run?: string
				readonly reason: AutomationNoticeReason
				readonly why: string
				readonly key: string
			},
			at: number,
		) =>
			sql.atomically(() => {
				if (any(sql, "SELECT 1 FROM notice_causes WHERE key = ?", notice.key)) {
					return
				}
				// only members hear; a done notice comes back unread
				sql.run(
					`INSERT INTO notices (person, subject_type, subject, state)
					SELECT email, 'automation', ?, 'unread' FROM people WHERE email = ? AND state = 'active'
					ON CONFLICT (person, subject_type, subject) ${inboxKeeps({ subjectType: "automation", reason: notice.reason, sourceType: "automation", why: notice.why, key: notice.key }) ? "DO UPDATE SET state = 'unread', snoozed_until = NULL" : "DO NOTHING"}`,
					notice.automation,
					notice.person,
				)
				// it sits in the workspace's history where it was told, after the newest change, and after
				// what the automation told them before: a notice's causes each have their own place
				sql.run(
					`INSERT INTO notice_causes (notice, seq, reason, source_type, source, live, why, at, key)
					SELECT notices.id,
						MAX(COALESCE((SELECT MAX(seq) FROM changes), 0),
							COALESCE((SELECT MAX(seq) + 1 FROM notice_causes WHERE notice = notices.id), 0)),
						?, 'automation', ?, 1, ?, ?, ?
					FROM notices WHERE person = ? AND subject_type = 'automation' AND subject = ?`,
					notice.reason,
					notice.run ?? notice.automation,
					notice.why,
					at,
					notice.key,
					notice.person,
					notice.automation,
				)
			}),

		/**
		 * What an automation, or a run of one, told of how it stood is no longer so: withdrawn, from
		 * everyone it told, or from one person, or only what it told before a moment.
		 */
		automationPast: (
			source: string,
			reasons: ReadonlyArray<Exclude<AutomationNoticeReason, "run_done">>,
			only: { readonly person?: string; readonly before?: number } = {},
		): void => {
			sql.run(
				`UPDATE notice_causes SET live = 0
				WHERE source_type = 'automation' AND source = ?1 AND live = 1
					AND reason IN (SELECT value FROM json_each(?2))
					AND (?3 IS NULL OR at < ?3)
					AND (?4 IS NULL OR EXISTS (
						SELECT 1 FROM notices n WHERE n.id = notice_causes.notice AND n.person = ?4))`,
				source,
				JSON.stringify(reasons),
				only.before ?? null,
				only.person ?? null,
			)
		},

		/** A run's question waits no more: answered, taken back, or its day over. */
		waitingPast: (approval: string): void => {
			sql.run("UPDATE notice_causes SET live = 0 WHERE key = ? AND live = 1", waitingKey(approval))
		},

		/**
		 * A bot that lives in kira tells its person what it answered on its own: one notice per bot,
		 * a cause per chat, its words the excerpt. The key makes it once.
		 */
		fromBot: (
			notice: {
				readonly person: string
				readonly bot: string
				readonly chat: string
				readonly said: string
				readonly key: string
			},
			at: number,
		) => toldByBot({ ...notice, sourceType: "bot_chat", source: notice.chat }, at),

		/**
		 * A bot's person is told what became of one of its tasks, when nobody did it: the task
		 * stopped by itself. The same notice as what the bot says on its own, a cause per time;
		 * it opens the bot, where its tasks are. The key makes it once.
		 */
		fromBotTask: (
			notice: {
				readonly person: string
				readonly bot: string
				readonly task: string
				readonly said: string
				readonly key: string
			},
			at: number,
		) => toldByBot({ ...notice, sourceType: "bot_task", source: notice.task }, at),

		suggestionStands,

		/** Whether what a bot's chat said of waiting on a yes still stands. */
		botWaits: (chat: string): boolean =>
			any(
				sql,
				`SELECT 1 FROM notice_causes WHERE source_type = 'bot_chat' AND source = ?1 AND live = 1
					AND substr(key, 1, length(?2)) = ?2`,
				chat,
				`bot_chat_waits:${chat}:`,
			),

		/** A bot's chat waits on no yes now: answered, or its turn moved on. */
		botWaitsNoMore: (chat: string): void => past(["bot_chat", chat], [`bot_chat_waits:${chat}`]),

		/**
		 * A bot's chat goes on, or was put away: that it waits, stopped short, or needs its person to say
		 * how to go on is withdrawn. What it answered stays.
		 */
		botChatPast: (chat: string): void =>
			past(
				["bot_chat", chat],
				[`bot_chat_waits:${chat}`, `bot_chat_stopped:${chat}`, `bot_capped:${chat}`],
			),

		/** A bot's task has a time again, or is gone: that it was paused or stopped is withdrawn. */
		botTaskPast: (task: string): void =>
			past(["bot_task", task], [`bot_task:${task}:failing`, `bot_task:${task}:stopped`]),

		/** Whether anyone is still told of what a bot's limit left waiting. */
		anyBotLeft: (): boolean =>
			any(
				sql,
				"SELECT 1 FROM notice_causes WHERE key >= 'bot_left:' AND key < 'bot_left;' AND live = 1",
			),

		/**
		 * What a bot's limit left waiting is now only in these conversations, and the mentions of these
		 * bots, which their owner hears of, with a conversation of their own or by themselves.
		 */
		botLeftOnly: (still: {
			readonly chats: ReadonlyArray<string>
			readonly named: ReadonlyArray<{ readonly bot: string; readonly owner: string }>
		}): void => {
			sql.run(
				`UPDATE notice_causes SET live = 0
				WHERE key >= 'bot_left:' AND key < 'bot_left;' AND live = 1
					AND source NOT IN (SELECT value FROM json_each(?1))
					AND NOT EXISTS (
						SELECT 1 FROM notices n JOIN json_each(?2) AS held
							ON n.subject = held.value ->> 'bot' AND n.person = held.value ->> 'owner'
						WHERE n.id = notice_causes.notice
					)`,
				JSON.stringify(still.chats),
				JSON.stringify(still.named),
			)
		},

		/** A bot's person is told it nears or reached its monthly limit; it opens the bot. The key makes it once. */
		fromBotLimit: (
			notice: {
				readonly person: string
				readonly bot: string
				readonly said: string
				readonly key: string
			},
			at: number,
		) => toldByBot({ ...notice, sourceType: "bot_limit", source: notice.bot }, at),

		/**
		 * A bot goes on: what was said of its limit is withdrawn, save the one that still holds (by its
		 * key), or all of it when none does.
		 */
		botLimitPast: (bot: string, holds: string | null): void => {
			sql.run(
				"UPDATE notice_causes SET live = 0 WHERE source_type = 'bot_limit' AND source = ? AND live = 1 AND key IS NOT ?",
				bot,
				holds,
			)
		},

		/** A month began, and what was written to a bot at its limit still waits: that stands by itself. */
		fromBotLeft: (
			notice: {
				readonly person: string
				readonly bot: string
				readonly said: string
				readonly key: string
			},
			at: number,
		) => toldByBot({ ...notice, sourceType: "bot_left", source: notice.bot }, at),

		/** Whose chat app is linked to a bot is told what became of the link by itself; it opens the bot. */
		fromBotLink: (
			{
				link,
				...notice
			}: {
				readonly person: string
				readonly bot: string
				/** the link's channel */
				readonly link: string
				readonly said: string
				readonly key: string
			},
			at: number,
		) => toldByBot({ ...notice, sourceType: "bot_link", source: link }, at),

		/** What was told of a link is no longer so: withdrawn. */
		botLinkPast: (link: string): void => {
			sql.run(
				"UPDATE notice_causes SET live = 0 WHERE source_type = 'bot_link' AND source = ? AND live = 1",
				link,
			)
		},

		/**
		 * A session's person is told how it came to stand: at rest with something to read, waiting
		 * on them, or over. One notice per session, a cause each time, the words its excerpt; it
		 * opens the session. The key makes it once. When to tell is CodeTold.ts's to say.
		 */
		fromCode: (
			notice: {
				readonly person: string
				readonly session: string
				readonly said: string
				readonly key: string
			},
			at: number,
		) =>
			toldOn(
				{
					person: notice.person,
					subject: ["code_session", notice.session],
					reason: "session",
					source: [CODE_STANDS, notice.session],
					said: notice.said,
					key: notice.key,
				},
				at,
			),

		/**
		 * A session went on, or stands another way: what it told its person of how it stood is
		 * withdrawn, but for what is still so. What it told is the key's first word after the session's
		 * id (`code:<id>:<told>:`): how it stood (CodeTold.ts), or its setup on a machine.
		 */
		codePast: (session: string, stillSo: ReadonlyArray<string>): void => {
			const all = `code:${session}`
			past(
				[CODE_STANDS, session],
				[all],
				stillSo.map((told) => `${all}:${told}`),
			)
		},

		/**
		 * An owner of the workspace is told that no backup was kept for a day: once for a run of failures,
		 * told by when it began.
		 */
		fromBackup: (notice: { readonly person: string; readonly since: number }, at: number) =>
			toldOn(
				{
					person: notice.person,
					subject: ["workspace", "backup"],
					reason: "not_backed_up",
					source: ["backup", "backup"],
					said: "kira has tried for a day to back this workspace up and couldn't. It keeps trying.",
					key: `not_backed_up:${notice.since}:${notice.person}`,
				},
				at,
			),

		/** A backup was kept: that there was none is no longer so. */
		backedUp: (): void => past(["backup", "backup"], ["not_backed_up"]),

		/** A session's limit is on the service: that it could not be put there is no longer so. */
		codeLimitKept: (session: string): void =>
			past([CODE_STANDS, session], [`limit_unsent:${session}`]),

		/** Its person looked a session over: what it told them is read. */
		codeLookedOver: (person: string, session: string, at: number): void => {
			sql.run(
				`INSERT INTO read_marks (person, subject_type, subject, at) VALUES (?, 'code_session', ?, ?)
				ON CONFLICT DO UPDATE SET at = MAX(at, excluded.at)`,
				person,
				session,
				at,
			)
			sql.run(
				"UPDATE notices SET state = 'read' WHERE person = ? AND subject_type = 'code_session' AND subject = ? AND state = 'unread'",
				person,
				session,
			)
		},

		/**
		 * A person is told what became of a coding session on an issue, when nobody did it: the
		 * session was not started, or it ended and left the issue without its bot. A cause on the
		 * issue's own notice, in words; it opens the issue. The key makes it once.
		 */
		fromCodeSession: (
			notice: {
				readonly person: string
				readonly issue: string
				readonly session: string
				readonly reason: "unassigned" | "status"
				readonly said: string
				readonly key: string
			},
			at: number,
		) =>
			sql.atomically(() => {
				if (any(sql, "SELECT 1 FROM notice_causes WHERE key = ?", notice.key)) {
					return
				}
				sql.run(
					`INSERT INTO notices (person, subject_type, subject, state)
					SELECT email, 'issue', ?, 'unread' FROM people WHERE email = ? AND state = 'active'
					ON CONFLICT (person, subject_type, subject) ${inboxKeeps({ subjectType: "issue", reason: notice.reason, sourceType: "code_session", why: notice.said, key: notice.key }) ? "DO UPDATE SET state = 'unread', snoozed_until = NULL" : "DO NOTHING"}`,
					notice.issue,
					notice.person,
				)
				sql.run(
					`INSERT INTO notice_causes (notice, seq, reason, source_type, source, live, why, at, key)
					SELECT notices.id,
						MAX(COALESCE((SELECT MAX(seq) FROM changes), 0),
							COALESCE((SELECT MAX(seq) + 1 FROM notice_causes WHERE notice = notices.id), 0)),
						?, 'code_session', ?, 1, ?, ?, ?
					FROM notices WHERE person = ? AND subject_type = 'issue' AND subject = ?`,
					notice.reason,
					notice.session,
					notice.said,
					at,
					notice.key,
					notice.person,
					notice.issue,
				)
			}),

		/** Marks what an automation told this person read, unread or done; only theirs. */
		markFromAutomation: (id: number, state: NoticeState, actor: Actor) => {
			personOnly("Notice", actor)
			if (
				!any(
					sql,
					"SELECT 1 FROM automation_notices WHERE id = ? AND person = ?",
					id,
					personFor(actor),
				)
			) {
				throw refusal("NotFound")
			}
			sql.run("UPDATE automation_notices SET state = ? WHERE id = ?", state, id)
		},

		/** Follows an issue's or project's thread, or stops: an unfollow stands until the person posts there. */
		follow: (type: SubjectType, id: string, on: boolean, actor: Actor) => {
			personOnly("Follow", actor)
			// a channel is not followed whole: its threads are, by posting in them
			if (type === "channel") {
				throw refusal("BadInput", "A channel's threads are followed by replying in them.")
			}
			if (type === "bot") {
				throw refusal("BadInput", "A bot tells its own person; it isn't followed.")
			}
			if (type === "code_session") {
				throw refusal("BadInput", "A session tells its own person; it isn't followed.")
			}
			if (type === "automation") {
				throw refusal(
					"BadInput",
					"An automation tells the person who turned it on; it isn't followed.",
				)
			}
			const table = FOLLOWED_IN.get(type)
			if (table === undefined || !any(sql, `SELECT 1 FROM ${table} WHERE id = ?`, id)) {
				throw refusal("NotFound")
			}
			if (on) {
				follow(personFor(actor), type, id, actor.at, true)
			} else {
				sql.run(
					`INSERT INTO follows (person, subject_type, subject, following, at) VALUES (?, ?, ?, 0, ?)
					ON CONFLICT DO UPDATE SET following = 0, at = excluded.at`,
					personFor(actor),
					type,
					id,
					actor.at,
				)
			}
		},

		settings: settingsOf,

		/** Changes the caller's own choice. Personal: no history. */
		setSettings: (change: NotifyChange, actor: Actor): NotifySettings => {
			personOnly("Notifications", actor)
			const person = personFor(actor)
			// each choice writes its own column and leaves the others as they are
			if (change.browser !== undefined) {
				sql.run(
					`INSERT INTO person_settings (person, notify_browser) VALUES (?, ?)
					ON CONFLICT DO UPDATE SET notify_browser = excluded.notify_browser`,
					person,
					change.browser ? 1 : 0,
				)
			}
			if (change.sound !== undefined) {
				sql.run(
					`INSERT INTO person_settings (person, notify_sound) VALUES (?, ?)
					ON CONFLICT DO UPDATE SET notify_sound = excluded.notify_sound`,
					person,
					change.sound ? 1 : 0,
				)
			}
			return settingsOf(person)
		},

		/** Whether the person follows the thread. */
		following: (person: string, type: SubjectType, id: string): boolean =>
			any(
				sql,
				"SELECT 1 FROM follows WHERE person = ? AND subject_type = ? AND subject = ? AND following = 1",
				person,
				type,
				id,
			),

		/** Moves the person's read mark on a thread up to `at`; it never moves back. */
		seen: (type: SubjectType, id: string, actor: Actor) => {
			personOnly("Follow", actor)
			sql.run(
				`INSERT INTO read_marks (person, subject_type, subject, at) VALUES (?, ?, ?, ?)
				ON CONFLICT DO UPDATE SET at = MAX(at, excluded.at)`,
				personFor(actor),
				type,
				id,
				actor.at,
			)
		},

		/**
		 * A thread's unread count for a person: its messages after their read
		 * mark that aren't their own and aren't retracted. With no mark, what
		 * came before they joined is not news to them: a thread an import
		 * brought in, or one that was there already, starts read.
		 */
		unreadIn: (person: string, type: SubjectType, id: string): number =>
			rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				`SELECT COUNT(*) AS count FROM messages
				WHERE home_type = ? AND home = ? AND archived = 0 AND author != ?
					AND created_at > COALESCE(
						(SELECT at FROM read_marks WHERE person = ? AND subject_type = ? AND subject = ?),
						(SELECT joined_at FROM people WHERE email = ?), -1)`,
				type,
				id,
				person,
				person,
				type,
				id,
				person,
			)[0]?.count ?? 0,
	}
}
export type Notices = ReturnType<typeof makeNotices>
