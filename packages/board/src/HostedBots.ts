import { Effect, Schema } from "effect"
import { BotId, cannotRun, ClientName, MAY_ACT_NOW } from "./Bots.ts"
import { isZone } from "./Cron.ts"
import type { TaskHappened } from "./BotTasks.ts"
import type { Bot } from "./Bots.ts"
import { emailOf, personOnly } from "./People.ts"
import type { People } from "./People.ts"
import type { RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { SpendLimit } from "./SpendLimits.ts"
import { keepWith, KeptWithColumn, SentFiles } from "./SentWith.ts"
import type { KeptWith } from "./SentWith.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { SkillIds, SkillIdsText, skillIdsOf } from "./Skills.ts"

/**
 * Bots that live in Kira. A member makes one with a name and instructions; its brain runs on the
 * agents' host, and it reaches the board through the door like any connected bot: as itself,
 * acting for the member who made it, with that member's choices about what it may do. Its row in
 * `bots` is its identity. Its row here is what it is, and what the host made for it.
 *
 * A chat is one conversation between the member and their bot: one session on the host.
 */

export const BOT_INSTRUCTIONS_MOST = 8000
export const BOT_MESSAGE_MOST = 16_000

const Instructions = Schema.String.check(Schema.isMaxLength(BOT_INSTRUCTIONS_MOST))
/** One emoji, or a short mark: what the bot looks like in a list. */
const Mark = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))
/** A model id, as the host lists them. */
const Model = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** What a member says when they make a bot. */
/** The longest a bot's line of what it is for. */
export const PURPOSE_MOST = 140

export const NewHostedBot = Schema.Struct({
	id: BotId,
	name: ClientName,
	emoji: Mark,
	instructions: Instructions,
	/** None: the first model the host lists. */
	model: Schema.optional(Schema.NullOr(Model)),
	/** Whether it may change things in Kira: left out, it may. Off, it only reads and posts messages. */
	mayWrite: Schema.optional(Schema.Boolean),
})
export type NewHostedBot = typeof NewHostedBot.Type

/** What a member may change about their bot. Each field left out stays as it is. */
export const HostedBotChanges = Schema.Struct({
	name: Schema.optional(ClientName),
	emoji: Schema.optional(Mark),
	instructions: Schema.optional(Instructions),
	model: Schema.optional(Schema.NullOr(Model)),
	/** Whether teammates may copy it as a template. */
	offered: Schema.optional(Schema.Boolean),
	/** Whether every member may chat with it, each in chats of their own, it acting for them. */
	shared: Schema.optional(Schema.Boolean),
	/** What it is for, in a line, as the list of shared bots says it. */
	purpose: Schema.optional(Schema.String.check(Schema.isMaxLength(PURPOSE_MOST))),
	/** A shared bot's draft of what it should do becomes what it does: teammates get it whole. */
	publish: Schema.optional(Schema.Boolean),
	/** A shared bot's draft is let go of. */
	discard: Schema.optional(Schema.Boolean),
	/** The most it may spend in a month, in millionths of a dollar; null for no limit. */
	limit: Schema.optional(Schema.NullOr(SpendLimit)),
})
export type HostedBotChanges = typeof HostedBotChanges.Type

/**
 * How a bot stands on the host: waiting to be made there, ready, or refused (with why). A bot
 * whose instructions changed since the host last heard them is ready and `behind` until it hears.
 */
export const HostedState = Schema.Literals(["making", "ready", "failed"])
export type HostedState = typeof HostedState.Type

/**
 * A bot's stay in Kira. Live: it is here. Retired: its person ended its access and can give it
 * back, and nothing of it is lost. Gone: deleted for good. Retired or gone, it does nothing, and
 * what was said with it can still be read by whoever said it.
 */
export const BotStay = Schema.Literals(["live", "retired", "gone"])
export type BotStay = typeof BotStay.Type

export const HostedBot = Schema.Struct({
	id: BotId,
	name: ClientName,
	emoji: Mark,
	instructions: Instructions,
	model: Schema.NullOr(Model),
	owner: Email,
	state: HostedState,
	failure: Schema.NullOr(Schema.String),
	behind: Schema.Boolean,
	createdAt: Schema.Int,
	/** Whether it may change things, as its person chose: the door's rule, as for any bot. */
	mayWrite: Schema.Boolean,
	paused: Schema.Boolean,
	/** Whether its person offers it to teammates as a template to copy. */
	offered: Schema.Boolean,
	/** Whether its person shares it: every member chats with it in chats of their own. */
	shared: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** What it is for, in a line: what a list of shared bots says of it. */
	purpose: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	/**
	 * What a shared bot is to be told, once published: edits to a shared bot's instructions wait here,
	 * so teammates never get half an edit. Null when there is none.
	 */
	draft: Schema.NullOr(Instructions).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** When its host was found not to know it any more, and Kira made it there again; null if never. */
	remadeAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The skills it has, by id (Skills.ts). */
	skills: SkillIds.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type HostedBot = typeof HostedBot.Type

/** A bot that is not live, to whoever can still read what was said with it. */
export const RetiredBot = Schema.Struct({
	id: BotId,
	name: ClientName,
	emoji: Mark,
	owner: Email,
	stay: Schema.Literals(["retired", "gone"]),
	/** when its access ended; null where that was not kept */
	endedAt: Schema.NullOr(Schema.Int),
	/** how many conversations the reader had with it, not counting those they put away */
	chats: Schema.Int,
})
export type RetiredBot = typeof RetiredBot.Type

/**
 * Whether an automation can run as this bot now, as its person picks one under Runs as: what a
 * save checks (`cannotRun`), and a bot made here only once the host has made it.
 */
export const runsAutomations = (
	bot: Pick<Bot, "connected" | "paused" | "disconnectedAt" | "mayWrite">,
	made: Pick<HostedBot, "state"> | undefined,
): boolean => cannotRun(bot) === null && (made === undefined || made.state === "ready")

/**
 * A teammate's bot offered as a template: what a copy starts with. Its name, what it was told
 * and its model: nothing of its memory, its chats, or what it is connected to.
 */
export const BotTemplate = Schema.Struct({
	id: BotId,
	name: ClientName,
	emoji: Mark,
	instructions: Instructions,
	model: Schema.NullOr(Model),
	/** whose it is */
	by: Email,
})
export type BotTemplate = typeof BotTemplate.Type

/** What the server needs to make a bot on the host, or tell the host what changed. */
export interface HostedBotWork {
	readonly bot: HostedBot
	/** Where the door is, as the screens knew when it was made; null where they couldn't tell. */
	readonly door: string | null
	/** The host's agent and vault, once made. */
	readonly agent: string | null
	readonly vault: string | null
	/** When it last changed: what the host hears is as of then. */
	readonly asOf: number
}

export const ChatId = Schema.String.check(Schema.isPattern(/^chat_[0-9a-z]{8,64}$/u))

/** What a member says to start a chat with their bot. */
export const NewBotChat = Schema.Struct({
	id: ChatId,
	bot: BotId,
	text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(BOT_MESSAGE_MOST)),
	/** Where their clock is, as their browser says (an IANA time zone): kept for their bots. */
	zone: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
	/** the person's one conversation with this bot, not a chat of its own: there is one at a time */
	main: Schema.optional(Schema.Boolean),
	/** the files sent ahead of it, which its first message goes with */
	attached: Schema.optional(SentFiles),
})
export type NewBotChat = typeof NewBotChat.Type

/** The most chats a person's list of all their bots' chats holds. */
export const CHATS_LISTED = 300

/** What a chat's agent was made with that the host cannot change in a conversation under way. */
export const ChatChange = Schema.Literals(["skills", "model"])
export type ChatChange = typeof ChatChange.Type

/** What a bot held on the host when it was told: each skill as the host keeps it, and its model. */
const Applied = Schema.Struct({
	skills: Schema.Array(Schema.String),
	model: Schema.String,
	/** its instructions, as its agent held them, or as its conversation was last told them; absent before this was kept */
	instructions: Schema.optional(Schema.String),
	/** the full names of its connected apps' tools, sorted and joined by commas, as its agent held them or its conversation was last told them; absent until known */
	tools: Schema.optional(Schema.String),
})
const AppliedText = Schema.fromJsonString(Applied)
/** The text a bot's applied state is kept as: the same state is the same text, whatever order skills came in. */
export const appliedOf = (
	skills: ReadonlyArray<string>,
	model: string | null,
	instructions: string,
): string =>
	Schema.encodeSync(AppliedText)({ skills: skills.toSorted(), model: model ?? "", instructions })
const readApplied = Schema.decodeUnknownOption(AppliedText)
/**
 * What changed of a bot since its conversation began, by what each was kept as: none when either is
 * unknown (a conversation from before this was kept), skills and the model otherwise.
 */
export const changedSince = (
	madeWith: string | null,
	applied: string | null,
): ReadonlyArray<ChatChange> => {
	const made = madeWith === null ? undefined : readApplied(madeWith)
	const now = applied === null ? undefined : readApplied(applied)
	if (made === undefined || now === undefined || made._tag === "None" || now._tag === "None") {
		return []
	}
	return [
		...(made.value.skills.join("\n") === now.value.skills.join("\n") ? [] : ["skills" as const]),
		...(made.value.model === now.value.model ? [] : ["model" as const]),
	]
}

/** How a chat's bot stands, as last seen: working on a turn, waiting for its person, or done. */
export const ChatStanding = Schema.Literals(["working", "waiting", "idle"])
export type ChatStanding = typeof ChatStanding.Type

/** A teammate's key the server has to make on the host: whose, and the bot's name and door. */
export const KeyWanted = Schema.Struct({
	bot: BotId,
	person: Email,
	/**
	 * This key row's own life, as the host is told it: new each time a key is asked for again
	 * after the last one went (its row and its time), and nothing of the person's address.
	 */
	life: Schema.String,
	name: Schema.String,
	door: Schema.NullOr(Schema.String),
})
export type KeyWanted = typeof KeyWanted.Type

export const BotChat = Schema.Struct({
	id: ChatId,
	bot: BotId,
	person: Email,
	title: Schema.String,
	/** The host's session, once its run started. */
	run: Schema.NullOr(Schema.String),
	failure: Schema.NullOr(Schema.String),
	standing: Schema.NullOr(ChatStanding),
	/**
	 * What it has used of its model so far, in tokens, as its host last counted them when a turn
	 * of it ended: 0 before its first turn ends, and for a chat from before this was kept.
	 */
	tokens: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	/**
	 * It is its person's one conversation with the bot, which goes on from message to message. The
	 * rest are chats of their own, and what tasks and watches started. Absent from a server from
	 * before conversations, where none is.
	 */
	main: Schema.optional(Schema.Boolean),
	/**
	 * What its bot has changed since this conversation began that the host cannot give a conversation
	 * under way: its skills, its model. Reset to use them. Absent from a server from before this was kept.
	 */
	changed: Schema.optional(Schema.Array(ChatChange)),
	/**
	 * Put away by its person: it is left out of their lists, and its page still reads. Absent
	 * from a server from before chats were archived, where none is.
	 */
	archived: Schema.optional(Schema.Boolean),
	/**
	 * When its bot answered, while its person has not opened the chat since; null once they have.
	 * Absent from a server from before this was kept, where nothing is unread.
	 */
	unreadAt: Schema.optional(Schema.NullOr(Schema.Int)),
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type BotChat = typeof BotChat.Type

/** What a person may change of a chat of theirs, one field at a time: its name, and whether it is put away. */
export const BotChatField = Schema.Literals(["title", "archived", "main"])
export type BotChatField = typeof BotChatField.Type

/**
 * Where a chat is, each state its own variant, read off its three columns here and nowhere else:
 * it waits for its run; the host could not start it, and why in its words; or it has its run and
 * its bot is at work, waits for its person, or rests (it finished a turn, or nothing has said yet).
 */
export type ChatLife =
	| { readonly _tag: "Starting" }
	| { readonly _tag: "NotStarted"; readonly why: string }
	| { readonly _tag: "Working"; readonly run: string }
	| { readonly _tag: "Waiting"; readonly run: string }
	| { readonly _tag: "Resting"; readonly run: string }

export const chatLifeOf = (chat: Pick<BotChat, "run" | "failure" | "standing">): ChatLife => {
	if (chat.failure !== null) {
		return { _tag: "NotStarted", why: chat.failure }
	}
	if (chat.run === null) {
		return { _tag: "Starting" }
	}
	switch (chat.standing) {
		case "working": {
			return { _tag: "Working", run: chat.run }
		}
		case "waiting": {
			return { _tag: "Waiting", run: chat.run }
		}
		case "idle":
		case null: {
			return { _tag: "Resting", run: chat.run }
		}
	}
}

/**
 * A chat as its open page sees it. The page follows the run's feed, which says at once whether
 * the bot is at work; the stored standing is what the server last saw, and may be behind.
 */
export const chatLifeSeen = (life: ChatLife, atWork: boolean): ChatLife => {
	switch (life._tag) {
		case "Starting":
		case "NotStarted": {
			return life
		}
		case "Working":
		case "Waiting":
		case "Resting": {
			return atWork
				? { _tag: "Working", run: life.run }
				: life._tag === "Working"
					? { _tag: "Resting", run: life.run }
					: life
		}
	}
}

/** A chat's life in a word or two, wherever it is said. */
export const chatWord = (life: ChatLife): string => {
	switch (life._tag) {
		case "Starting": {
			return "starting"
		}
		case "NotStarted": {
			return "didn't start"
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "waiting for you"
		}
		case "Resting": {
			return "ready for you"
		}
	}
}

/** A file its person gave a chat before it started: the host's id for it, and where the bot finds it. */
export interface HeldFile {
	readonly file: string
	readonly path: string
}

/** The most files a chat is given before it starts. */
export const HELD_FILES_MOST = 8

const HeldFileInput = Schema.Struct({
	chat: ChatId,
	file: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
	path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
})

/** A chat waiting for its run, with what starting one needs. */
/** A chat whose bot is at work as far as Kira knows, with the run to ask the host about. */
export interface ChatAtWork {
	readonly chat: string
	readonly run: string
	/** when its row last moved */
	readonly movedAt: number
	readonly bot: string
	/** whose chat it is */
	readonly person: string
	/** its bot is paused, or no longer here: nothing is carried on for it */
	readonly paused: boolean
}

export interface UnstartedChat {
	readonly chat: BotChat
	/** what its person gave it before it started, to place in its session */
	readonly files: ReadonlyArray<HeldFile>
	readonly first: string
	/** what goes with its first message: that Kira wrote it, or what Kira tells the bot before it */
	readonly sentWith: KeptWith | null
	readonly agent: string
	readonly vault: string
	readonly model: string | null
	/** a teammate's chat on a bot that is not theirs: it holds none of its owner's connections */
	readonly teammate: boolean
	/** where the bot's door is, as the screens knew when it was made */
	readonly door: string | null
}

const TITLE_MOST = 80

/** A chat's title: its first line, cut at a word. */
export const titleOf = (text: string): string => {
	const line = text.trim().split("\n")[0]?.trim() ?? ""
	if (line.length <= TITLE_MOST) {
		return line
	}
	const cut = line.slice(0, TITLE_MOST)
	const space = cut.lastIndexOf(" ")
	return `${space > TITLE_MOST / 2 ? cut.slice(0, space) : cut}…`
}

const BotRow = Schema.Struct({
	id: BotId,
	name: ClientName,
	emoji: Mark,
	instructions: Instructions,
	model: Schema.NullOr(Model),
	owner: Email,
	agent: Schema.NullOr(Schema.String),
	vault: Schema.NullOr(Schema.String),
	door: Schema.NullOr(Schema.String),
	failure: Schema.NullOr(Schema.String),
	behind: Flag,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
	mayWrite: Flag,
	offered: Flag,
	paused: Flag,
	shared: Flag,
	purpose: Schema.String,
	draft: Schema.NullOr(Schema.String),
	limit: Schema.NullOr(Schema.Int),
	remadeAt: Schema.NullOr(Schema.Int),
	stay: BotStay,
	endedAt: Schema.NullOr(Schema.Int),
	skills: Schema.String,
})
/**
 * A bot's stay in Kira, as the one word the rest of this file and its queries ask for: it is read
 * off its columns here and nowhere else. `hosted_bots` is `h` and `bots` is `b`.
 */
const STAY = `CASE WHEN b.connected = 1 THEN 'live' WHEN h.retired_at IS NOT NULL THEN 'retired' ELSE 'gone' END`
const BOT_SELECT = `SELECT h.bot AS id, h.name, h.emoji, h.instructions, h.model, b.owner, h.agent, h.vault,
	h.door, h.failure, h.behind, h.created_at AS createdAt, h.updated_at AS updatedAt, b.may_write AS mayWrite, b.paused, h.offered, h.shared,
	h.purpose, h.draft, h.spend_limit AS "limit", h.remade_at AS remadeAt, ${STAY} AS stay, b.disconnected_at AS endedAt, h.skills
	FROM hosted_bots h JOIN bots b ON b.id = h.bot`

/**
 * Where a bot that lives here is, each state its own variant, read off its columns here and
 * nowhere else.
 *
 * - Making: the host has yet to make it.
 * - Failed, and why: the host refused it or could not be reached. `made` says whether the host
 *   had made it before (a change it could not hear) or never has. Its person can try again.
 * - Ready: made, and nothing wrong. Then one of: Paused by its person; Updating, while the host
 *   has yet to hear what changed (its next chat waits for that); or Live, when a chat may start.
 *
 * That a change is yet to be heard (`behind`) can also sit on a bot that failed or is not made:
 * it matters only once the bot is Ready, so it is not a state of its own there.
 */
export type HostedLife =
	| ({ readonly _tag: "Making" } & MadeAgain)
	| ({ readonly _tag: "Failed"; readonly why: string; readonly made: boolean } & MadeAgain)
	| ({ readonly _tag: "Ready"; readonly now: "Paused" | "Updating" | "Live" } & MadeAgain)

/**
 * In every state: when its host last forgot it and it was let go of to be made there again, or
 * null if it never was. Part of its life, not a mark beside it: being made, it is being made
 * again; ready, it was; failed, it was once, and a host that forgets it again soon is why.
 */
interface MadeAgain {
	readonly again: number | null
}

export const hostedLifeOf = (bot: {
	readonly agent: string | null
	readonly failure: string | null
	readonly behind: boolean
	readonly paused: boolean
	readonly remadeAt: number | null
}): HostedLife => {
	const again = bot.remadeAt
	if (bot.failure !== null) {
		return { _tag: "Failed", why: bot.failure, made: bot.agent !== null, again }
	}
	if (bot.agent === null) {
		return { _tag: "Making", again }
	}
	if (bot.paused) {
		return { _tag: "Ready", now: "Paused", again }
	}
	return { _tag: "Ready", now: bot.behind ? "Updating" : "Live", again }
}

/**
 * Ready and Live, as a condition in a query that joins `hosted_bots` as `h` and `bots` as `b`:
 * a chat of such a bot may start. The one place it is written out for a query. (Its vault is
 * set with its agent, and asked for too, since a chat needs it.)
 */
const LIVE = `h.failure IS NULL AND h.agent IS NOT NULL AND h.vault IS NOT NULL AND h.behind = 0 AND ${MAY_ACT_NOW("b")}`

/** A bot's life from the day it is made: on the host while it is live, then retired, then gone. */
export type BotLife = HostedLife | { readonly _tag: "Retired" } | { readonly _tag: "Gone" }

const lifeOfRow = (row: typeof BotRow.Type): HostedLife =>
	hostedLifeOf({
		agent: row.agent,
		failure: row.failure,
		behind: row.behind === 1,
		paused: row.paused === 1,
		remadeAt: row.remadeAt,
	})

/** A life as the answer's one word for it. */
const STATE_OF = { Making: "making", Failed: "failed", Ready: "ready" } as const satisfies {
	readonly [Tag in HostedLife["_tag"]]: HostedState
}

const shownBot = (row: typeof BotRow.Type): HostedBot => ({
	id: row.id,
	name: row.name,
	emoji: row.emoji,
	instructions: row.instructions,
	model: row.model,
	owner: row.owner,
	state: STATE_OF[lifeOfRow(row)._tag],
	failure: row.failure,
	behind: row.behind === 1,
	createdAt: row.createdAt,
	mayWrite: row.mayWrite === 1,
	paused: row.paused === 1,
	offered: row.offered === 1,
	shared: row.shared === 1,
	purpose: row.purpose,
	draft: row.draft,
	remadeAt: lifeOfRow(row).again,
	skills: skillIdsOf(row.skills),
})

const ChatRow = Schema.Struct({
	...BotChat.fields,
	standing: Schema.NullOr(Schema.String),
	archived: Schema.Int,
	main: Schema.NullOr(Schema.Int),
	madeWith: Schema.NullOr(Schema.String),
	applied: Schema.NullOr(Schema.String),
})
// a chat is a session with a bot: its person is the session's owner, its run the host's
const CHAT_SELECT = `SELECT id, bot, owner AS person, title, checkfu AS run, failure, standing, tokens, archived, main,
	CASE WHEN answered_at > COALESCE(read_at, 0) THEN answered_at END AS unreadAt,
	made_with AS madeWith, (SELECT applied FROM hosted_bots WHERE bot = code_sessions.bot) AS applied,
	created_at AS createdAt, updated_at AS updatedAt FROM code_sessions`
const shownChat = ({ madeWith, applied, ...row }: typeof ChatRow.Type): BotChat => ({
	...row,
	standing: Schema.is(ChatStanding)(row.standing) ? row.standing : null,
	archived: row.archived === 1,
	main: row.main === 1,
	changed: changedSince(madeWith, applied),
})

/** How long after a bot is made again that its host forgetting it again is a failure, not a host replaced. */
export const REMADE_AGAIN_AFTER = 60 * 60 * 1000

/** What a bot says when its host forgot it again, soon after it was made there again. */
export const HOST_FORGOT_AGAIN =
	"The agent service doesn't know it, though Kira made it there again within the hour. Try again, or ask whoever runs this workspace whether the agent service is changing."

/** Said of a change to a bot its person retired. */
const RETIRED_FIRST = "It is retired: restore it first."

/** Whether a person who is a member acts on a bot its person has shared with every member. */
const memberOfShared = (sql: Sql, bot: string, actor: Actor): boolean =>
	actor.kind === "person" &&
	any(
		sql,
		`SELECT 1 FROM hosted_bots h JOIN people p ON p.email = ?2
		WHERE h.bot = ?1 AND h.shared = 1 AND p.state = 'active'`,
		bot,
		emailOf(actor.by),
	)

/**
 * What a bot is told, as a record with history: every change of it (its person's on its page, its
 * own at the door) is a line, and can be put back. Its person, or the bot acting for them, may change
 * or put it back, and any member may change the instructions of a bot that is shared; the host hears of the change before the bot's next chat (`behind`).
 */
export const hostedBotType = (
	sql: Sql,
	/** What ending a bot's access does, and giving it back: the board's, as it reaches other records. */
	access: {
		readonly end: (bot: string, actor: Actor) => void
		readonly giveBack: (bot: string, actor: Actor) => void
	},
): RecordType => ({
	name: "hosted_bot",
	table: "hosted_bots",
	key: "bot",
	fields: {
		instructions: Instructions,
		skills: SkillIdsText,
		// when its person retired it: setting it retires the bot, clearing it brings the bot back
		retired_at: Schema.NullOr(Schema.Int),
		spend_limit: Schema.NullOr(SpendLimit),
	},
	mayChange: (record, actor, field) => {
		const [owned] = rows(
			sql,
			Schema.Struct({ owner: Email, stay: BotStay }),
			`SELECT b.owner, ${STAY} AS stay FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ?`,
			String(record["bot"]),
		)
		const owner = owned?.owner
		const own =
			owner !== undefined &&
			(actor.kind === "person" ? emailOf(actor.by) === owner : actor.for === owner)
		// what a shared bot is told is any member's to change, as everything in Kira is
		if (!own && !(field === "instructions" && memberOfShared(sql, String(record["bot"]), actor))) {
			throw refusal("NotYours")
		}
		if (owned?.stay === "gone") {
			throw refusal("NotFound", "The bot was deleted for good")
		}
		// what it may spend is not for the bot itself to raise
		if (field === "spend_limit") {
			personOnly("ChangeBot", actor)
		}
		if (field === "retired_at") {
			personOnly("DisconnectBot", actor)
		} else if (owned?.stay === "retired") {
			throw refusal("NotFound", RETIRED_FIRST)
		}
	},
	follow: (record, field, to, actor) => {
		const bot = String(record["bot"])
		if (field === "retired_at") {
			if (to === null) {
				access.giveBack(bot, actor)
			} else {
				access.end(bot, actor)
			}
			return
		}
		// the agent itself is told its instructions and its skills; its limit is its budget's to hold (BotBudgets.ts)
		if (field === "instructions" || field === "skills") {
			sql.run("UPDATE hosted_bots SET behind = 1 WHERE bot = ?", bot)
		}
	},
})

/** Writes one change of what a bot is told, or may spend, as a line of history, which changes it. */
export type HostedBotChanged = (
	id: string,
	field: "instructions" | "spend_limit",
	was: string | number | null,
	to: string | number | null,
	actor: Actor,
	key: string,
) => void

/** The bot, if its person is who acts: anyone else's is refused. */
const ownedBy = <A extends { readonly owner: string }>(found: A, actor: Actor): A => {
	if (found.owner !== emailOf(actor.by)) {
		throw refusal("NotYours")
	}
	return found
}

export const makeHostedBots = (
	sql: Sql,
	people: People,
	bots: { readonly get: (id: string) => Bot | undefined },
	/** Moves the pulse, so open pages read again what the host answered: no change of a person's. */
	beat: () => void = () => undefined,
	/** Tells automations that a time a task ran couldn't start. */
	happened: TaskHappened = () => undefined,
	/** Changes a bot's instructions or limit with a line of history; the board gives it the records. */
	changed: HostedBotChanged = () => undefined,
) => {
	const row = (id: string) => rows(sql, BotRow, `${BOT_SELECT} WHERE h.bot = ?`, id)[0]
	const live = (id: string) => {
		const found = row(id)
		return found?.stay === "live" ? found : undefined
	}
	/** What only a bot's person decides: whether it is shared or offered, and what it may spend. */
	const PERSON_ONLY: ReadonlyArray<keyof HostedBotChanges> = ["shared", "offered", "limit"]
	/** The bot to change: its person's, or a shared one any member changes but for what is its person's. */
	const mayEdit = (id: string, actor: Actor, edit: HostedBotChanges) => {
		const found = row(id)
		if (
			found !== undefined &&
			found.stay === "live" &&
			found.shared === 1 &&
			found.owner !== emailOf(actor.by) &&
			people.has(actor.by) &&
			PERSON_ONLY.every((field) => edit[field] === undefined)
		) {
			return found
		}
		return own(id, actor)
	}
	const get = (id: string): HostedBot | undefined => {
		const found = live(id)
		return found === undefined ? undefined : shownBot(found)
	}
	/** A bot only its person may change or talk to. */
	const own = (id: string, actor: Actor, stay: BotStay = "live") => {
		const found = row(id)
		if (found === undefined || found.stay === "gone") {
			throw refusal("NotFound")
		}
		ownedBy(found, actor)
		if (found.stay !== stay) {
			throw refusal(
				"NotFound",
				stay === "live" ? RETIRED_FIRST : "It isn't retired: retire it first.",
			)
		}
		return found
	}
	/**
	 * A bot a member may chat with: their own, or one its person shares, whose every teammate
	 * chats with it in chats of their own. Changing it stays its person's (`own`).
	 */
	const mayChat = (id: string, actor: Actor) => {
		const found = live(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		if (found.owner !== emailOf(actor.by) && (found.shared !== 1 || !people.has(actor.by))) {
			throw refusal("NotYours")
		}
		return found
	}
	const chat = (id: string): BotChat | undefined => {
		const [found] = rows(sql, ChatRow, `${CHAT_SELECT} WHERE id = ? AND bot IS NOT NULL`, id)
		return found === undefined ? undefined : shownChat(found)
	}
	/** What the host holds for a bot that is gone, queued for the server to clear there. */
	const goneOnHost = (held: { readonly agent: string | null; readonly vault: string | null }) => {
		if (held.agent !== null) {
			sql.run("INSERT OR IGNORE INTO hosted_agents_gone (agent) VALUES (?)", held.agent)
		}
		if (held.vault !== null) {
			sql.run("INSERT OR IGNORE INTO hosted_vaults_gone (vault) VALUES (?)", held.vault)
		}
	}
	/** A person's own chat, and the bot it is with, whatever became of the bot. */
	const chatWith = (id: string, actor: Actor) => {
		const found = chat(id)
		const bot = found === undefined ? undefined : row(found.bot)
		if (
			found === undefined ||
			bot === undefined ||
			found.person !== emailOf(actor.by) ||
			// a teammate has a chat with a live bot only while its person shares it
			(bot.stay === "live" && bot.owner !== found.person && bot.shared !== 1)
		) {
			throw refusal("NotFound")
		}
		return { chat: found, bot }
	}

	return {
		get,

		/** A bot's name, whatever became of it: what it did is told under it. */
		nameOf: (id: string): string | undefined => row(id)?.name,

		/**
		 * Makes a bot for the member who asks, on a screen. Made again with the same id it answers
		 * with the bot; someone else's id is refused. It may change things and is trusted, as a bot
		 * its person wrote the instructions for: its person can change either, like any bot's.
		 */
		make: (input: NewHostedBot, actor: Actor, door: string | null): HostedBot =>
			sql.atomically(() => {
				personOnly("MakeBot", actor)
				if (!Schema.is(NewHostedBot)(input)) {
					throw refusal("BadInput")
				}
				const before = row(input.id)
				if (before !== undefined) {
					if (before.owner !== emailOf(actor.by)) {
						throw refusal("NotYours")
					}
					return shownBot(before)
				}
				if (bots.get(input.id) !== undefined) {
					throw refusal("IdTaken")
				}
				if (!people.has(actor.by)) {
					throw refusal("NotAMember")
				}
				sql.run(
					"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, ?, ?, 1, ?, ?, 1)",
					input.id,
					input.name,
					emailOf(actor.by),
					actor.at,
					input.mayWrite === false ? 0 : 1,
				)
				sql.run(
					`INSERT INTO hosted_bots (bot, name, emoji, instructions, model, door, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
					input.id,
					input.name,
					input.emoji,
					input.instructions,
					input.model ?? null,
					door,
					actor.at,
					actor.at,
				)
				const made = get(input.id)
				if (made === undefined) {
					throw refusal("NotFound")
				}
				return made
			}),

		/**
		 * Changes what a bot is: its name, look, instructions or model. Its person, or any member where
		 * it is shared (not its sharing, its limit or its offer as a template). The host
		 * hears of it before the bot's next chat starts; chats already going keep what they had.
		 */
		edit: (id: string, edit: HostedBotChanges, actor: Actor): HostedBot =>
			sql.atomically(() => {
				personOnly("ChangeBot", actor)
				if (!Schema.is(HostedBotChanges)(edit)) {
					throw refusal("BadInput")
				}
				// its person changes all of it; any other member, what a shared bot is and is told
				const before = mayEdit(id, actor, edit)
				const next = {
					name: edit.name ?? before.name,
					emoji: edit.emoji ?? before.emoji,
					instructions: before.instructions,
					model: edit.model === undefined ? before.model : edit.model,
				}
				const told = next.model !== before.model || next.name !== before.name
				sql.run(
					`UPDATE hosted_bots SET name = ?, emoji = ?, instructions = ?, model = ?, behind = ?, updated_at = ?
					WHERE bot = ?`,
					next.name,
					next.emoji,
					next.instructions,
					next.model,
					told || before.behind === 1 ? 1 : 0,
					actor.at,
					id,
				)
				sql.run("UPDATE bots SET client = ? WHERE id = ?", next.name, id)
				// its instructions are a record of their own: a line says what they were and became. A bot that
				// is shared takes an edit as a draft, which waits for Publish, so teammates never get half of one
				if (edit.instructions !== undefined) {
					const words = edit.instructions.trim()
					if (before.shared === 1) {
						sql.run(
							"UPDATE hosted_bots SET draft = ? WHERE bot = ?",
							words === before.instructions ? null : words,
							id,
						)
					} else if (words !== before.instructions) {
						changed(
							id,
							"instructions",
							before.instructions,
							words,
							actor,
							`${actor.by}:bot-instructions:${actor.at}:${id}`,
						)
					}
				}
				if (edit.publish === true && before.draft !== null) {
					if (before.draft !== before.instructions) {
						changed(
							id,
							"instructions",
							before.instructions,
							before.draft,
							actor,
							`${actor.by}:bot-publish:${actor.at}:${id}`,
						)
					}
					sql.run("UPDATE hosted_bots SET draft = NULL WHERE bot = ?", id)
				}
				if (edit.discard === true) {
					sql.run("UPDATE hosted_bots SET draft = NULL WHERE bot = ?", id)
				}
				if (edit.limit !== undefined && edit.limit !== before.limit) {
					changed(
						id,
						"spend_limit",
						before.limit,
						edit.limit,
						actor,
						`${actor.by}:bot-limit:${actor.at}:${id}`,
					)
				}
				if (edit.purpose !== undefined) {
					sql.run("UPDATE hosted_bots SET purpose = ? WHERE bot = ?", edit.purpose.trim(), id)
				}
				if (edit.offered !== undefined) {
					sql.run("UPDATE hosted_bots SET offered = ? WHERE bot = ?", edit.offered ? 1 : 0, id)
				}
				// unshared, every teammate's key goes in this write (a trigger), and their chats rest
				if (edit.shared !== undefined) {
					sql.run("UPDATE hosted_bots SET shared = ? WHERE bot = ?", edit.shared ? 1 : 0, id)
				}
				return get(id) ?? shownBot(before)
			}),

		/**
		 * A bot writes its own standing instructions, as its person told it to in a chat: only the bot
		 * itself, acting for its person. The host hears of them before its next chat, as when
		 * its person changes them. Answers with the bot as it is.
		 */
		setInstructions: (id: string, text: string, actor: Actor, key: string): HostedBot =>
			sql.atomically(() => {
				const found = live(id)
				if (found === undefined) {
					throw refusal("NotFound")
				}
				if (actor.kind !== "agent" || actor.by !== id || actor.for !== found.owner) {
					throw refusal(actor.kind === "agent" ? "NotYours" : "PeopleOnly")
				}
				const { length } = text
				if (!Schema.is(Instructions)(text)) {
					throw refusal(
						"BadInput",
						`Instructions are at most ${BOT_INSTRUCTIONS_MOST} characters: this has ${length}.`,
					)
				}
				if (text.trim() !== found.instructions) {
					changed(id, "instructions", found.instructions, text.trim(), actor, key)
				}
				return get(id) ?? shownBot(found)
			}),

		/** Where a bot is: see `BotLife`. Undefined for a bot that does not live in Kira. */
		life: (id: string): BotLife | undefined => {
			const found = row(id)
			switch (found?.stay) {
				case undefined:
					return undefined
				case "live":
					return lifeOfRow(found)
				case "retired":
					return { _tag: "Retired" }
				case "gone":
					return { _tag: "Gone" }
			}
		},

		/**
		 * The bots that are retired or gone whose conversations a person can still read, and those of
		 * their own they can bring back: the last to go first.
		 */
		retired: (person: string): ReadonlyArray<RetiredBot> =>
			rows(
				sql,
				RetiredBot,
				`SELECT h.bot AS id, h.name, h.emoji, b.owner, ${STAY} AS stay, b.disconnected_at AS endedAt,
					(SELECT COUNT(*) FROM code_sessions c
						WHERE c.bot = h.bot AND c.owner = ?1 AND c.archived = 0 AND c.grp IS NULL) AS chats
				FROM hosted_bots h JOIN bots b ON b.id = h.bot
				WHERE b.connected = 0 AND ((b.owner = ?1 AND h.retired_at IS NOT NULL)
					OR EXISTS (SELECT 1 FROM code_sessions c
						WHERE c.bot = h.bot AND c.owner = ?1 AND c.archived = 0 AND c.grp IS NULL))
				ORDER BY b.disconnected_at DESC, h.bot LIMIT 200`,
				emailOf(person),
			),

		/** The runs of a bot at work now, whoever's chat each is in: what retiring it stops. */
		atWorkNow: (id: string): ReadonlyArray<{ readonly chat: string; readonly run: string }> =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, run: Schema.String }),
				`SELECT id AS chat, checkfu AS run FROM code_sessions
				WHERE bot = ? AND checkfu IS NOT NULL AND standing IN ('working', 'waiting') ORDER BY id`,
				id,
			),

		/**
		 * Deletes a retired bot for good: the host is to archive its agent and drop its vault, and
		 * Kira forgets both. Its row stays, as its name is on what it did, and so do the chats. A bot
		 * let go before bots could be retired reads as gone and still holds its agent and vault: it is
		 * deleted the same way, and what it held is queued for the host then.
		 */
		letGo: (id: string, actor: Actor): void => {
			personOnly("DisconnectBot", actor)
			const before = row(id)
			const found =
				before?.stay === "gone" && (before.agent !== null || before.vault !== null)
					? ownedBy(before, actor)
					: own(id, actor, "retired")
			goneOnHost(found)
			sql.run(
				`UPDATE hosted_bots SET retired_at = NULL, agent = NULL, vault = NULL, key_digest = NULL, applied = NULL,
					failure = NULL, behind = 0, shared = 0, offered = 0, updated_at = ? WHERE bot = ?`,
				actor.at,
				id,
			)
		},

		/** Agents of bots deleted for good, for the server to archive on the host; `agentArchived` when done. */
		agentsGone: (take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ agent: Schema.String }),
				"SELECT agent FROM hosted_agents_gone ORDER BY agent LIMIT ?",
				take,
			).map((each) => each.agent),

		agentArchived: (agent: string) => {
			sql.run("DELETE FROM hosted_agents_gone WHERE agent = ?", agent)
		},

		/** Refuses unless the bot is here and the caller's own: asked before it is removed. */
		own: (id: string, actor: Actor, stay: BotStay = "live"): void => {
			own(id, actor, stay)
		},

		/** When its person retired it, as its record holds it; null while it is not retired. */
		retiredAt: (id: string): number | null =>
			rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT retired_at AS at FROM hosted_bots WHERE bot = ?",
				id,
			)[0]?.at ?? null,

		/** A person's own bots, newest first. */
		of: (person: string): ReadonlyArray<HostedBot> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.owner = ? AND b.connected = 1 ORDER BY h.created_at DESC, h.bot`,
				emailOf(person),
			).map(shownBot),

		/** The bots teammates share, to anyone but their own person: newest first. */
		sharedWith: (person: string): ReadonlyArray<HostedBot> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE h.shared = 1 AND b.owner <> ? AND b.connected = 1 ORDER BY h.created_at DESC, h.bot`,
				emailOf(person),
			)
				.map(shownBot)
				// why the host failed it is about its person's setup, theirs to read: a teammate hears it failed
				.map((bot) => ({ ...bot, failure: null })),

		/** The bots teammates offer as templates, to anyone but their own person: newest first. */
		templates: (person: string): ReadonlyArray<BotTemplate> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE h.offered = 1 AND b.owner <> ? AND b.connected = 1 ORDER BY h.created_at DESC, h.bot`,
				emailOf(person),
			).map((row) => ({
				id: row.id,
				name: row.name,
				emoji: row.emoji,
				instructions: row.instructions,
				model: row.model,
				by: row.owner,
			})),

		/** Bots the host has yet to make, or to hear about since they changed: the server's work. */
		/**
		 * The bots that live on the host and may act, with where their agents are: what the server
		 * reads to keep an agent's connections as the board has them. Not those still being made, or
		 * failed.
		 */
		onTheHost: (take = 200): ReadonlyArray<HostedBotWork> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.connected = 1 AND h.failure IS NULL AND h.agent IS NOT NULL AND h.vault IS NOT NULL
				ORDER BY h.created_at, h.bot LIMIT ?`,
				take,
			).map((found) => ({
				bot: shownBot(found),
				door: found.door,
				agent: found.agent,
				vault: found.vault,
				asOf: found.updatedAt,
			})),

		/** Something outside the board moved what an agent should hold (a key set): looked at again. */
		nudge: (id: string, at: number): void => {
			sql.run("UPDATE hosted_bots SET updated_at = ? WHERE bot = ? AND updated_at < ?", at, id, at)
			beat()
		},

		work: (): ReadonlyArray<HostedBotWork> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.connected = 1 AND h.failure IS NULL AND (h.agent IS NULL OR h.behind = 1)
				ORDER BY h.created_at, h.bot LIMIT 10`,
			).map((found) => ({
				bot: shownBot(found),
				door: found.door,
				agent: found.agent,
				vault: found.vault,
				asOf: found.updatedAt,
			})),

		/**
		 * The host made the bot: its agent, the vault its door key is kept in, and the key's digest,
		 * which the door checks. Made once; a bot already made keeps what it has. A failure kept from
		 * before goes: what exists on the host outranks an older "couldn't", as with a chat's run.
		 */
		made: (id: string, host: { agent: string; vault: string; keyDigest: string }, at: number) => {
			// deleted for good while the host was making it: what was made is cleared there
			if (row(id)?.stay === "gone") {
				goneOnHost(host)
				return
			}
			sql.run(
				// its skills are told to it once it is made, before its first chat
				`UPDATE hosted_bots SET agent = ?, vault = ?, key_digest = ?, behind = skills <> '[]', failure = NULL, updated_at = ?
				WHERE bot = ? AND agent IS NULL`,
				host.agent,
				host.vault,
				host.keyDigest,
				at,
				id,
			)
			// made with no skills to tell it, it holds its model and nothing else; with some, it is told them first
			sql.run(
				"UPDATE hosted_bots SET applied = ? WHERE bot = ? AND applied IS NULL AND behind = 0",
				appliedOf([], row(id)?.model ?? null, row(id)?.instructions ?? ""),
				id,
			)
			beat()
		},
		/**
		 * The host heard what changed, as it stood when `asOf` began; `applied` is what it now holds
		 * that a conversation under way cannot be given (`appliedOf`).
		 */
		heard: (id: string, asOf: number, applied: string | null = null) => {
			if (applied !== null) {
				// the tools it holds are told apart from these (toolsHeld): what is kept of them stays
				sql.run(
					`UPDATE hosted_bots SET applied = CASE
						WHEN json_extract(applied, '$.tools') IS NULL THEN ?1
						ELSE json_set(?1, '$.tools', json_extract(applied, '$.tools')) END
					WHERE bot = ?2`,
					applied,
					id,
				)
			}
			sql.run("UPDATE hosted_bots SET behind = 0 WHERE bot = ? AND updated_at <= ?", id, asOf)
			beat()
		},
		/** The host refused the bot, or couldn't be reached to make it. Its person can try again. */
		failed: (id: string, why: string, at: number) => {
			sql.run(
				"UPDATE hosted_bots SET failure = ?, updated_at = ? WHERE bot = ?",
				why.slice(0, 500),
				at,
				id,
			)
			beat()
		},
		/**
		 * The host answered that it doesn't know this bot's agent, or its vault: a host replaced, or
		 * emptied. In one write the bot lets go of what it held there (its agent, its vault, its door
		 * key's digest, and every teammate's key), so it is made there again as if new, its teammates'
		 * keys after it. Only while it still holds the agent the host forgot: one made again since is
		 * kept. Made again within the hour and forgotten again, it fails instead, saying so, rather
		 * than be made over and over. Answers whether it is to be made again.
		 */
		hostLost: (id: string, agent: string, at: number): boolean =>
			sql.atomically(() => {
				const found = row(id)
				if (found === undefined || found.agent !== agent) {
					return false
				}
				const { again } = lifeOfRow(found)
				if (again !== null && at - again < REMADE_AGAIN_AFTER) {
					sql.run(
						"UPDATE hosted_bots SET failure = ?, updated_at = ? WHERE bot = ?",
						HOST_FORGOT_AGAIN,
						at,
						id,
					)
					beat()
					return false
				}
				sql.run(
					`UPDATE hosted_bots SET agent = NULL, vault = NULL, key_digest = NULL, applied = NULL, behind = 0,
						failure = NULL, remade_at = ?, updated_at = ? WHERE bot = ?`,
					at,
					at,
					id,
				)
				// teammates' keys were in vaults on that host too: each is made again, after the bot
				sql.run(
					"UPDATE hosted_bot_keys SET vault = NULL, key_digest = NULL, failure = NULL WHERE bot = ?",
					id,
				)
				beat()
				return true
			}),

		/** Its person asks for it to be made again, after a failure. */
		retry: (id: string, actor: Actor) => {
			personOnly("ChangeBot", actor)
			own(id, actor)
			sql.run("UPDATE hosted_bots SET failure = NULL, updated_at = ? WHERE bot = ?", actor.at, id)
		},

		/**
		 * The bot a door key belongs to, by the key's digest: a bot still connected, made on the
		 * host. The door's way in for a bot that lives here; its person is whoever made it.
		 */
		byKey: (keyDigest: string): { readonly bot: string; readonly person: string } | undefined => {
			const [found] = rows(
				sql,
				Schema.Struct({ bot: BotId, person: Email }),
				`SELECT h.bot, b.owner AS person FROM hosted_bots h JOIN bots b ON b.id = h.bot
				WHERE h.key_digest = ?1 AND b.connected = 1
				UNION ALL
				-- a teammate's key acts for that teammate, only while the bot is shared and both are members
				SELECT k.bot, k.person FROM hosted_bot_keys k
				JOIN hosted_bots h ON h.bot = k.bot JOIN bots b ON b.id = k.bot
				JOIN people p ON p.email = k.person JOIN people o ON o.email = b.owner
				WHERE k.key_digest = ?1 AND h.shared = 1 AND b.connected = 1
					AND p.state = 'active' AND o.state = 'active'
				LIMIT 1`,
				keyDigest,
			)
			return found
		},

		/**
		 * Teammates' door keys still to make on the host, oldest first: a key and a vault each, for a
		 * shared bot the host has made. The server's work, as `work` is for bots.
		 */
		keysWanted: (take: number): ReadonlyArray<KeyWanted> =>
			rows(
				sql,
				KeyWanted,
				`SELECT k.bot, k.person, 'key-' || k.rowid || '-' || k.created_at AS life, h.name, h.door
				FROM hosted_bot_keys k JOIN hosted_bots h ON h.bot = k.bot
				JOIN bots b ON b.id = k.bot
				WHERE k.key_digest IS NULL AND k.failure IS NULL AND h.shared = 1 AND b.connected = 1
					AND h.agent IS NOT NULL
				ORDER BY k.created_at, k.bot, k.person LIMIT ?`,
				take,
			),

		/** A teammate's key was made on the host: the vault holding it, and its digest. Once. */
		keyMade: (bot: string, person: string, made: { vault: string; keyDigest: string }) => {
			sql.run(
				`UPDATE hosted_bot_keys SET vault = ?, key_digest = ?, failure = NULL
				WHERE bot = ? AND person = ? AND key_digest IS NULL`,
				made.vault,
				made.keyDigest,
				bot,
				emailOf(person),
			)
			beat()
		},

		/**
		 * The host would not make a teammate's key: their waiting chats say why, and trying one
		 * again (`retryChat`) asks for the key again.
		 */
		keyFailed: (bot: string, person: string, why: string, at: number) => {
			sql.atomically(() => {
				sql.run(
					"UPDATE hosted_bot_keys SET failure = ? WHERE bot = ? AND person = ? AND key_digest IS NULL",
					why.slice(0, 500),
					bot,
					emailOf(person),
				)
				// only a teammate's chats, that wait on this key: never its person's own
				sql.run(
					`UPDATE code_sessions SET failure = ?1, updated_at = ?2
					WHERE bot = ?3 AND owner = ?4 AND checkfu IS NULL AND failure IS NULL AND archived = 0
						AND EXISTS (SELECT 1 FROM hosted_bot_keys k
							WHERE k.bot = ?3 AND k.person = ?4 AND k.key_digest IS NULL)`,
					why.slice(0, 500),
					at,
					bot,
					emailOf(person),
				)
			})
			beat()
		},

		/** Vaults of keys that went, for the server to drop on the host; `vaultDropped` when done. */
		vaultsGone: (take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ vault: Schema.String }),
				"SELECT vault FROM hosted_vaults_gone ORDER BY vault LIMIT ?",
				take,
			).map((row) => row.vault),

		vaultDropped: (vault: string) => {
			sql.run("DELETE FROM hosted_vaults_gone WHERE vault = ?", vault)
		},

		/** Whether a person chats with this bot as a teammate, not as its person. */
		teammate: (bot: string, person: string): boolean => {
			const found = row(bot)
			return found !== undefined && found.owner !== emailOf(person)
		},

		chat,

		/** Where a person's clock is, as their browser last said when they started a chat; null before. */
		zoneOf: (person: string): string | null =>
			rows(
				sql,
				Schema.Struct({ timezone: Schema.NullOr(Schema.String) }),
				"SELECT timezone FROM person_settings WHERE person = ?",
				person,
			)[0]?.timezone ?? null,

		/**
		 * Starts a chat with a bot, with its first message. Only the bot's person, on a screen.
		 * Started again with the same id it answers with the chat. The server then starts its run.
		 */
		/**
		 * Keeps a file for a chat that hasn't begun: its person sends their files first, then starts
		 * the chat, and its session starts with them in place. A chat that exists takes files itself.
		 */
		holdFile: (input: typeof HeldFileInput.Type, actor: Actor): void =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				if (!Schema.is(HeldFileInput)(input)) {
					throw refusal("BadInput")
				}
				if (chat(input.chat) !== undefined) {
					throw refusal("BadInput", "That chat has begun: attach the file in it.")
				}
				const person = emailOf(actor.by)
				const [{ held = 0 } = {}] = rows(
					sql,
					Schema.Struct({ held: Schema.Int }),
					"SELECT count(*) AS held FROM bot_chat_files WHERE chat = ? AND person = ?",
					input.chat,
					person,
				)
				if (held >= HELD_FILES_MOST) {
					throw refusal("BadInput", `A chat starts with ${HELD_FILES_MOST} files at most.`)
				}
				sql.run(
					"INSERT OR IGNORE INTO bot_chat_files (chat, person, file, path, created_at) VALUES (?, ?, ?, ?, ?)",
					input.chat,
					person,
					input.file,
					input.path,
					actor.at,
				)
			}),

		startChat: (input: NewBotChat, actor: Actor): BotChat =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				if (!Schema.is(NewBotChat)(input)) {
					throw refusal("BadInput")
				}
				const before = chat(input.id)
				if (before !== undefined) {
					if (before.person !== emailOf(actor.by)) {
						throw refusal("NotYours")
					}
					return before
				}
				const bot = mayChat(input.bot, actor)
				// their one conversation with the bot: there is one at a time, made by their first message
				if (
					input.main === true &&
					any(
						sql,
						"SELECT 1 FROM code_sessions WHERE bot = ? AND owner = ? AND main = 1",
						input.bot,
						emailOf(actor.by),
					)
				) {
					throw refusal(
						"IdTaken",
						"You already have a conversation with this bot: send your message to it.",
					)
				}
				// a teammate's chat waits for a door key of their own: asked for here, made by the server
				if (bot.owner !== emailOf(actor.by)) {
					sql.run(
						"INSERT OR IGNORE INTO hosted_bot_keys (bot, person, created_at) VALUES (?, ?, ?)",
						input.bot,
						emailOf(actor.by),
						actor.at,
					)
				}
				// a zone the clock doesn't know is not kept; the chat starts all the same
				if (input.zone !== undefined && isZone(input.zone)) {
					sql.run(
						`INSERT INTO person_settings (person, timezone) VALUES (?, ?)
						ON CONFLICT DO UPDATE SET timezone = excluded.timezone`,
						emailOf(actor.by),
						input.zone,
					)
				}
				sql.run(
					`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, created_at, updated_at, main)
					VALUES (?, ?, ?, ?, ?, 'pi', ?, ?, ?)`,
					input.id,
					input.bot,
					emailOf(actor.by),
					titleOf(input.text),
					input.text,
					actor.at,
					actor.at,
					input.main === true ? 1 : null,
				)
				if (input.attached !== undefined && input.attached.length > 0) {
					keepWith(sql, input.id, { files: input.attached })
				}
				const started = chat(input.id)
				if (started === undefined) {
					throw refusal("NotFound")
				}
				return started
			}),

		/**
		 * A person's one conversation with a bot: the chat marked main, if they have sent it a first
		 * message (or since Reset, a new one). Chats of before are not promoted into it.
		 */
		conversation: (bot: string, person: string): BotChat | undefined => {
			const [found] = rows(
				sql,
				ChatRow,
				`${CHAT_SELECT} WHERE bot = ? AND owner = ? AND main = 1`,
				bot,
				emailOf(person),
			)
			return found === undefined ? undefined : shownChat(found)
		},

		/** A person's chats with one of their bots, newest first: not those they put away. */
		chats: (bot: string, person: string): ReadonlyArray<BotChat> =>
			rows(
				sql,
				ChatRow,
				// a teammate's chats with a bot no longer shared are not listed, as `chatsOf` has it
				`${CHAT_SELECT} WHERE bot = ?1 AND owner = ?2 AND archived = 0 AND grp IS NULL
				-- and with one that is retired or gone, their own are still theirs to read
				AND EXISTS (SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot
					WHERE h.bot = ?1 AND (b.owner = ?2 OR h.shared = 1 OR b.connected = 0))
				ORDER BY updated_at DESC, id LIMIT 200`,
				bot,
				emailOf(person),
			).map(shownChat),

		/**
		 * All a person's chats, with every bot of theirs that is still here, newest first: what a
		 * list of their bots shows under each, but for those they put away. The newest `CHATS_LISTED` in all.
		 */
		chatsOf: (person: string): ReadonlyArray<BotChat> =>
			rows(
				sql,
				ChatRow,
				`${CHAT_SELECT} WHERE bot IN (SELECT h.bot FROM hosted_bots h JOIN bots b ON b.id = h.bot
					WHERE b.connected = 1 AND (b.owner = ?1 OR h.shared = 1))
				AND owner = ?1 AND archived = 0 AND grp IS NULL ORDER BY updated_at DESC, id LIMIT ?2`,
				emailOf(person),
				CHATS_LISTED,
			).map(shownChat),

		/** A chat its person may talk in: theirs, with a bot that is live. */
		ownChat: (id: string, actor: Actor): BotChat => {
			const found = chatWith(id, actor)
			if (found.bot.stay !== "live") {
				throw refusal(
					"NotFound",
					`${found.bot.name} ${found.bot.stay === "retired" ? "is retired" : "was deleted"}, so this conversation can be read and not changed.`,
				)
			}
			return found.chat
		},

		/** A chat its person may read: theirs, whatever became of its bot. */
		readChat: (id: string, actor: Actor): BotChat => chatWith(id, actor).chat,

		/** Chats whose run hasn't started, with a bot the host has made: the server starts them. */
		unstarted: (take: number): ReadonlyArray<UnstartedChat> =>
			rows(
				sql,
				Schema.Struct({
					...ChatRow.fields,
					first: Schema.String,
					sentWith: KeptWithColumn,
					agent: Schema.String,
					vault: Schema.String,
					model: Schema.NullOr(Schema.String),
					teammate: Flag,
					door: Schema.NullOr(Schema.String),
				}),
				`SELECT c.id, c.bot, c.owner AS person, c.title, c.checkfu AS run, c.failure, c.standing, c.tokens, c.archived, c.main,
					NULL AS madeWith, NULL AS applied, c.created_at AS createdAt,
					c.updated_at AS updatedAt, c.prompt AS first, c.sent_with AS sentWith, h.agent,
					CASE WHEN c.owner = b.owner THEN h.vault ELSE k.vault END AS vault, h.model,
					c.owner <> b.owner AS teammate, h.door AS door
				FROM code_sessions c JOIN hosted_bots h ON h.bot = c.bot JOIN bots b ON b.id = c.bot
				LEFT JOIN hosted_bot_keys k ON k.bot = c.bot AND k.person = c.owner
				WHERE c.bot IS NOT NULL AND c.checkfu IS NULL AND c.failure IS NULL AND ${LIVE}
					-- a teammate's chat starts on their own key, never its person's: once it is made
					AND (c.owner = b.owner OR (h.shared = 1 AND k.key_digest IS NOT NULL AND k.vault IS NOT NULL))
				ORDER BY c.created_at, c.id LIMIT ?`,
				take,
			).map(({ first, sentWith, agent, vault, model, teammate, door, ...found }) => ({
				teammate: teammate === 1,
				door,
				chat: shownChat(found),
				files: rows(
					sql,
					Schema.Struct({ file: Schema.String, path: Schema.String }),
					"SELECT file, path FROM bot_chat_files WHERE chat = ? AND person = ? ORDER BY created_at, file",
					found.id,
					found.person,
				),
				first,
				sentWith,
				agent,
				vault,
				model,
			})),

		/**
		 * Its run started on the host: one run, never another. A run outranks an older "wouldn't
		 * start", so the failure goes: no move leaves a chat with both.
		 */
		attach: (id: string, run: string, at: number) => {
			sql.run(
				`UPDATE code_sessions SET checkfu = ?, failure = NULL, standing = 'working', updated_at = ?,
					made_with = (SELECT applied FROM hosted_bots WHERE bot = code_sessions.bot)
				WHERE id = ? AND bot IS NOT NULL AND checkfu IS NULL`,
				run,
				at,
				id,
			)
			beat()
		},
		/**
		 * The instructions its bot has now, when its person changed them since this conversation began or
		 * last heard them: the conversation's agent keeps what it was made with, so it is told with its next
		 * message. None when they are as it has them, and for one whose instructions are not known.
		 */
		instructionsToTell: (chat: string): string | null => {
			const [found] = rows(
				sql,
				Schema.Struct({ madeWith: Schema.NullOr(Schema.String), instructions: Schema.String }),
				`SELECT c.made_with AS madeWith, h.instructions FROM code_sessions c
				JOIN hosted_bots h ON h.bot = c.bot WHERE c.id = ?`,
				chat,
			)
			const made =
				found === undefined || found.madeWith === null ? undefined : readApplied(found.madeWith)
			if (found === undefined || made === undefined || made._tag === "None") {
				return null
			}
			const held = made.value.instructions
			return held === undefined || held === found.instructions ? null : found.instructions
		},
		/** What its agent holds of its connected apps' tools now, by their full names: kept with what it holds of the rest. */
		toolsHeld: (bot: string, names: ReadonlyArray<string>): void => {
			sql.run(
				"UPDATE hosted_bots SET applied = json_set(applied, '$.tools', ?) WHERE bot = ? AND applied IS NOT NULL",
				names.toSorted().join(","),
				bot,
			)
		},
		/**
		 * The tools of its bot's connected apps, when they are not those this conversation began with or
		 * last heard (a conversation that began with none has none): all of them as they stand, none when
		 * the apps are gone. Null when they are as it has them, and when they are not known.
		 */
		toolsToTell: (chat: string): ReadonlyArray<string> | null => {
			const [found] = rows(
				sql,
				Schema.Struct({
					madeWith: Schema.NullOr(Schema.String),
					applied: Schema.NullOr(Schema.String),
				}),
				`SELECT c.made_with AS madeWith, h.applied FROM code_sessions c
				JOIN hosted_bots h ON h.bot = c.bot WHERE c.id = ?`,
				chat,
			)
			const made =
				found?.madeWith === undefined || found.madeWith === null
					? undefined
					: readApplied(found.madeWith)
			const now =
				found?.applied === undefined || found.applied === null
					? undefined
					: readApplied(found.applied)
			if (made === undefined || now === undefined || made._tag === "None" || now._tag === "None") {
				return null
			}
			const wanted = now.value.tools
			if (wanted === undefined || wanted === (made.value.tools ?? "")) {
				return null
			}
			return wanted === "" ? [] : wanted.split(",")
		},
		/** The conversation was told these tools: it holds them now. */
		toolsTold: (chat: string, names: ReadonlyArray<string>): void => {
			sql.run(
				"UPDATE code_sessions SET made_with = json_set(made_with, '$.tools', ?) WHERE id = ? AND made_with IS NOT NULL",
				names.toSorted().join(","),
				chat,
			)
		},
		/** The conversation was told these instructions: it holds them now. */
		instructionsTold: (chat: string, instructions: string): void => {
			sql.run(
				"UPDATE code_sessions SET made_with = json_set(made_with, '$.instructions', ?) WHERE id = ? AND made_with IS NOT NULL",
				instructions,
				chat,
			)
		},
		/** The host wouldn't start its run. Its person can try again. */
		failChat: (id: string, why: string, at: number) => {
			// a task's that had not failed before: the host may refuse the same one again
			const [task] = rows(
				sql,
				Schema.Struct({ bot: Schema.String, person: Schema.String, task: Schema.String }),
				`SELECT bot, owner AS person, task FROM code_sessions
				WHERE id = ? AND bot IS NOT NULL AND checkfu IS NULL AND task IS NOT NULL AND failure IS NULL`,
				id,
			)
			sql.run(
				"UPDATE code_sessions SET failure = ?, updated_at = ? WHERE id = ? AND bot IS NOT NULL AND checkfu IS NULL",
				why.slice(0, 500),
				at,
				id,
			)
			if (task !== undefined) {
				happened({ ...task, chat: id }, "task_failed", at)
			}
			beat()
		},
		retryChat: (id: string, actor: Actor) => {
			personOnly("ChatWithBot", actor)
			const found = chat(id)
			if (found === undefined || found.person !== emailOf(actor.by)) {
				throw refusal("NotFound")
			}
			sql.atomically(() => {
				sql.run(
					"UPDATE code_sessions SET failure = NULL, updated_at = ? WHERE id = ? AND bot IS NOT NULL",
					actor.at,
					id,
				)
				// a teammate's chat that waited on their key asks for it again
				sql.run(
					"UPDATE hosted_bot_keys SET failure = NULL WHERE bot = ? AND person = ? AND key_digest IS NULL",
					found.bot,
					found.person,
				)
			})
		},
		/**
		 * How its bot stands, as the feed last said: rows show it without opening the chat. Only of
		 * a chat that has its run: a standing with no run means nothing. One that was at work, or
		 * waited, and now rests has answered: unread until its person opens it.
		 */
		stood: (id: string, standing: ChatStanding, at: number) => {
			sql.run(
				`UPDATE code_sessions SET standing = ?1, updated_at = ?2,
				answered_at = CASE WHEN ?1 = 'idle' AND standing IN ('working', 'waiting')
					THEN MAX(COALESCE(answered_at, 0), ?2) ELSE answered_at END
				WHERE id = ?3 AND bot IS NOT NULL AND checkfu IS NOT NULL AND standing IS NOT ?1`,
				standing,
				at,
				id,
			)
			beat()
		},
		/**
		 * Its person has the chat open, with the answer of `at` in it. Personal state: no history. It
		 * only moves forward, and never past the newest answer: a tab that saw less undoes no read,
		 * and reads no answer it did not show.
		 */
		seen: (id: string, at: number, actor: Actor): void => {
			personOnly("ChatWithBot", actor)
			if (chat(id)?.person !== emailOf(actor.by)) {
				throw refusal("NotFound")
			}
			sql.run(
				`UPDATE code_sessions SET read_at = MAX(COALESCE(read_at, 0), MIN(?, answered_at))
				WHERE id = ? AND answered_at IS NOT NULL`,
				at,
				id,
			)
		},
		/**
		 * Mutes a bot for the person, or stops: muted, its answers go to no inbox of theirs. What
		 * needs their yes still does. Theirs or one shared with them. Personal state: no history.
		 */
		mute: (id: string, on: boolean, actor: Actor): void => {
			personOnly("ChangeBot", actor)
			const person = emailOf(actor.by)
			const bot = live(id)
			if (bot === undefined || (bot.owner !== person && bot.shared !== 1)) {
				throw refusal("NotFound")
			}
			if (on) {
				sql.run(
					"INSERT OR IGNORE INTO bot_mutes (person, bot, at) VALUES (?, ?, ?)",
					person,
					id,
					actor.at,
				)
			} else {
				sql.run("DELETE FROM bot_mutes WHERE person = ? AND bot = ?", person, id)
			}
		},
		/** The bots a person muted. */
		muted: (person: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ bot: BotId }),
				"SELECT bot FROM bot_mutes WHERE person = ? ORDER BY bot",
				emailOf(person),
			).map((row) => row.bot),
		/** A bot that is removed, or a person who left, leaves no mute behind. */
		unmuteAllOf: (gone: { readonly bot: string } | { readonly person: string }): void => {
			if ("bot" in gone) {
				sql.run("DELETE FROM bot_mutes WHERE bot = ?", gone.bot)
			} else {
				sql.run("DELETE FROM bot_mutes WHERE person = ?", emailOf(gone.person))
			}
		},
		/**
		 * What a chat has used so far, as its host counts it: a total, so it only grows, and a
		 * count that is not more than the one kept changes nothing (and wakes no screen).
		 */
		used: (id: string, tokens: number) => {
			if (!Number.isSafeInteger(tokens) || tokens <= 0) {
				return
			}
			const before = rows(
				sql,
				Schema.Struct({ tokens: Schema.Int }),
				"SELECT tokens FROM code_sessions WHERE id = ? AND bot IS NOT NULL",
				id,
			)[0]
			if (before === undefined || before.tokens >= tokens) {
				return
			}
			sql.run("UPDATE code_sessions SET tokens = ? WHERE id = ?", tokens, id)
			beat()
		},
		/**
		 * Chats left at work that nothing else looks after, oldest first: their run began, they
		 * last moved at or before `before`, and Kira did not wake them (one it woke is asked after
		 * until its person is told). A chat's open page keeps its standing as it follows the run;
		 * with the page closed, only asking the host can say its turn is over.
		 */
		atWork: (before: number, take = 20): ReadonlyArray<ChatAtWork> =>
			rows(
				sql,
				Schema.Struct({
					chat: Schema.String,
					run: Schema.String,
					movedAt: Schema.Int,
					bot: Schema.String,
					person: Schema.String,
					paused: Flag,
				}),
				`SELECT s.id AS chat, s.checkfu AS run, s.updated_at AS movedAt, s.bot AS bot, s.owner AS person, (b.paused = 1 OR b.connected = 0) AS paused
				FROM code_sessions s JOIN bots b ON b.id = s.bot
				WHERE s.bot IS NOT NULL AND s.standing = 'working' AND s.checkfu IS NOT NULL AND s.woken_at IS NULL
				AND s.updated_at <= ? ORDER BY s.updated_at, s.id LIMIT ?`,
				before,
				take,
			).map((row) => ({ ...row, paused: row.paused === 1 })),
		/**
		 * The agent and vault on the host a bot runs as, once the host made it: what an automation of
		 * its runs its agent steps as, so they work in Kira with its door key. Null for a bot that
		 * connects from outside, or one not made yet.
		 */
		onHost: (bot: string): { readonly agent: string; readonly vault: string } | null =>
			rows(
				sql,
				Schema.Struct({ agent: Schema.String, vault: Schema.String }),
				"SELECT agent, vault FROM hosted_bots WHERE bot = ? AND agent IS NOT NULL AND vault IS NOT NULL",
				bot,
			)[0] ?? null,
		/**
		 * The bot's chat a host session is, and whose it is: undefined for a session that is no bot's chat
		 * (a coding session, an automation step) or has not been kept yet.
		 */
		chatOnSession: (
			session: string,
		): { readonly chat: string; readonly bot: string; readonly person: string } | undefined =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, bot: Schema.String, person: Schema.String }),
				"SELECT id AS chat, bot, owner AS person FROM code_sessions WHERE checkfu = ? AND bot IS NOT NULL",
				session,
			)[0],
		/**
		 * The host sessions of a person's chats with one of their bots, newest first, as far back as `since`:
		 * those a change to the bot's agent has still to reach. Archived ones too, for a link to one writes to it again.
		 */
		sessionsOf: (bot: string, person: string, since: number, take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ run: Schema.String }),
				`SELECT checkfu AS run FROM code_sessions
				WHERE bot = ? AND owner = ? AND checkfu IS NOT NULL AND updated_at >= ?
				ORDER BY updated_at DESC LIMIT ?`,
				bot,
				emailOf(person),
				since,
				take,
			).map((row) => row.run),
		/**
		 * The vault a person's chats with a bot run under, with the bot's agent: the bot's own for its person,
		 * a teammate's own for a teammate, never the owner's. Null while there is none yet.
		 */
		vaultFor: (
			bot: string,
			person: string,
		): { readonly agent: string; readonly vault: string } | null => {
			const owner = row(bot)
			const agent = rows(
				sql,
				Schema.Struct({ agent: Schema.String }),
				"SELECT agent FROM hosted_bots WHERE bot = ? AND agent IS NOT NULL",
				bot,
			)[0]?.agent
			if (owner === undefined || agent === undefined) {
				return null
			}
			if (owner.owner === emailOf(person)) {
				return owner.vault === null ? null : { agent, vault: owner.vault }
			}
			const vault = rows(
				sql,
				Schema.Struct({ vault: Schema.String }),
				"SELECT vault FROM hosted_bot_keys WHERE bot = ? AND person = ? AND vault IS NOT NULL",
				bot,
				emailOf(person),
			)[0]?.vault
			return vault === undefined ? null : { agent, vault }
		},
		/** Where the door is, as the screens knew when the bot was made; null where they couldn't tell. */
		doorOf: (bot: string): string | null => live(bot)?.door ?? null,
		/** Its person said something more: the chat moves to the top. */
		touched: (id: string, at: number) => {
			sql.run("UPDATE code_sessions SET updated_at = ? WHERE id = ? AND bot IS NOT NULL", at, id)
		},
	}
}
export type HostedBots = ReturnType<typeof makeHostedBots>
