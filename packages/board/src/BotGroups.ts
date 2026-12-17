import { WAITING_MOST } from "./CodeWaiting.ts"
import { cantBeginWords } from "./BotBudgets.ts"
import type { AtLimit } from "./BotBudgets.ts"
import { Effect, Schema } from "effect"
import { BotId } from "./Bots.ts"
import type { HostedBots } from "./HostedBots.ts"
import { BOT_MESSAGE_MOST } from "./HostedBots.ts"
import { botsIn } from "./BotMentions.ts"
import { emailOf, personOnly } from "./People.ts"
import { personFor } from "./Values.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { keepWith, noteOf } from "./SentWith.ts"
import type { KnownNote } from "./SentWith.ts"
import { any, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { person } from "./Values.ts"
import type { Actor } from "./Values.ts"

// A group conversation: two to six of a person's own bots, talked to from one page. Each bot talks
// in a chat of its own (one conversation of the person's with that bot, made on its first turn), so
// its memory, files, key and limits stay its own; the group is only the order of what the person
// said and to whom. A message goes to the bot it names with @, or to the lead; the others are
// told what was said when they are next written to (apps/server/src/GroupHeard.ts). One bot speaks
// at a time: a message written while any member is still answering waits its turn, and goes once all
// are at rest. A bot's answer never starts another bot: a bot may suggest the turn pass to another
// (a `Pass`), which does nothing until the person takes it, and what is sent then is marked as words
// from another bot, never as the person's own.
// The roster is one recorded field, `bot_groups.members`, the bots joined with a comma in the
// order shown: it is the line of history, so an undo of it undoes the roster. The member rows
// (bot_group_members) are derived from that field in one place, the type's follow, which runs in
// the same transaction as the write; the reads join the rows, never the field.

export const GroupId = Schema.String.check(Schema.isPattern(/^group_[0-9a-z]{8,64}$/u))
const GROUP_MEMBERS_LEAST = 2
export const GROUP_MEMBERS_MOST = 6
/** How many live groups one person keeps. */
const GROUPS_A_PERSON = 20
/** How many messages may wait in one group for its bots to finish: as many as one chat holds. */
const GROUP_WAITING_MOST = WAITING_MOST
/** How many suggestions may wait for a yes in one group. */
const PASSES_WAITING_MOST = 6
export const GROUP_TITLE_MOST = 80
/** The longest a bot's note on a suggestion may be. */
const PASS_NOTE_MOST = 2000

const GroupTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(GROUP_TITLE_MOST),
)

/** What a person says when they make a group. */
export const NewBotGroup = Schema.Struct({
	id: GroupId,
	title: GroupTitle,
	/** the bots, in the order shown: two to six, each the person's own */
	bots: Schema.Array(BotId).check(
		Schema.isMinLength(GROUP_MEMBERS_LEAST),
		Schema.isMaxLength(GROUP_MEMBERS_MOST),
	),
	/** the bot a message that names none goes to: one of `bots`; the first when left out */
	lead: Schema.optional(BotId),
	/**
	 * Conversations of the caller's own to keep as members' own here, in the order of `bots`: a
	 * one-bot conversation that grows into this group keeps its words in its first member's chat.
	 * Each is the caller's chat with that member; none named starts fresh.
	 */
	chats: Schema.optional(Schema.Array(Schema.String)),
})
export type NewBotGroup = typeof NewBotGroup.Type

export const GroupField = Schema.Literals(["title", "lead", "archived", "members"])
export type GroupField = typeof GroupField.Type

/** A bot in a group, with the chat it talks in once it has been spoken to. */
const GroupMember = Schema.Struct({
	bot: BotId,
	position: Schema.Int,
	chat: Schema.NullOr(Schema.String),
})
type GroupMember = typeof GroupMember.Type

export const BotGroup = Schema.Struct({
	id: GroupId,
	person: Schema.String,
	title: GroupTitle,
	lead: BotId,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
	members: Schema.Array(GroupMember),
})
export type BotGroup = typeof BotGroup.Type

/**
 * One line of what happened in a group, in order: what the person said and to which bot, and what
 * a bot suggested, with how the person answered it. What the bots said back is in their own chats.
 */
export const GroupTurn = Schema.Union([
	Schema.TaggedStruct("Said", {
		seq: Schema.Int,
		bot: BotId,
		text: Schema.String,
		at: Schema.Int,
	}),
	Schema.TaggedStruct("PassOffered", {
		seq: Schema.Int,
		from: BotId,
		to: BotId,
		note: Schema.String,
		at: Schema.Int,
	}),
	Schema.TaggedStruct("PassTaken", {
		seq: Schema.Int,
		from: BotId,
		to: BotId,
		note: Schema.String,
		at: Schema.Int,
	}),
	Schema.TaggedStruct("PassDeclined", {
		seq: Schema.Int,
		from: BotId,
		to: BotId,
		note: Schema.String,
		at: Schema.Int,
	}),
])
export type GroupTurn = typeof GroupTurn.Type

/** A bot of a group as its page shows it: who it is, and how its own chat stands. */
export const GroupMemberView = Schema.Struct({
	bot: BotId,
	name: Schema.String,
	emoji: Schema.String,
	position: Schema.Int,
	/** its conversation here, once it has been written to */
	chat: Schema.NullOr(Schema.String),
	standing: Schema.NullOr(Schema.Literals(["working", "waiting", "idle"])),
	/** why its conversation could not start, if it could not */
	failure: Schema.NullOr(Schema.String),
})
export type GroupMemberView = typeof GroupMemberView.Type

/** A group in a list: its name, its bots, and who is answering. */
export const GroupListed = Schema.Struct({
	id: GroupId,
	title: GroupTitle,
	lead: BotId,
	updatedAt: Schema.Int,
	members: Schema.Array(GroupMemberView),
	speaking: Schema.NullOr(BotId),
})
export type GroupListed = typeof GroupListed.Type

const waitingFields = { seq: Schema.Int, bot: BotId, text: Schema.String, at: Schema.Int }
/**
 * A message not yet with its bot. `Waiting`: for the group's bots to finish, and its person's to take
 * back; `Sending`: on its way, and no longer theirs to take back.
 */
export const GroupWaiting = Schema.Union([
	Schema.TaggedStruct("Waiting", waitingFields),
	Schema.TaggedStruct("Sending", waitingFields),
])
export type GroupWaiting = typeof GroupWaiting.Type

/** A group whole, for its page: the bots, what was said and suggested in order, and who is answering. */
export const GroupView = Schema.Struct({
	...GroupListed.fields,
	archived: Schema.Boolean,
	turns: Schema.Array(GroupTurn),
	/** what waits for its bots to finish, in the order it goes */
	waiting: Schema.Array(GroupWaiting).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** put away with one bot left: where its person lands — that bot's conversation */
	landedAt: Schema.optionalKey(Schema.Struct({ bot: BotId, chat: Schema.NullOr(Schema.String) })),
})
export type GroupView = typeof GroupView.Type

/** A message that waited, now to go: which turn it is, and the name it is sent under, so it arrives once. */
type GroupClaimed =
	| Extract<GroupSend, { readonly _tag: "Start" }>
	| (Extract<GroupSend, { readonly _tag: "Send" }> & {
			readonly seq: number
			readonly once: string
	  })

/**
 * What the server is to do after a message was kept: start the bot's chat, send to the one it has,
 * or nothing yet, for one that waits its turn.
 */
export type GroupSend =
	| { readonly _tag: "Waits" }
	| { readonly _tag: "Start"; readonly chat: string; readonly bot: string; readonly text: string }
	| {
			readonly _tag: "Send"
			readonly chat: string
			readonly bot: string
			readonly text: string
			/** set when the words are Kira's, for a suggestion its person took */
			readonly note: KnownNote | null
	  }

/** What is needed to tell a bot of a group what was said there since it last spoke. */
export interface GroupListener {
	readonly bot: string
	/** its session on the agent service; null before its first message here */
	readonly run: string | null
	/** the words it was sent in the group, and when, oldest first */
	readonly sent: ReadonlyArray<{ readonly text: string; readonly at: number }>
	/** the others that have a session here */
	readonly others: ReadonlyArray<{
		readonly bot: string
		readonly name: string
		readonly run: string
	}>
}

/** The bot a message goes to: the first one it names that is in the group, else the lead. */
export const targetOf = (
	text: string,
	members: ReadonlyArray<{ readonly bot: string }>,
	lead: string,
): string => botsIn(text).find((bot) => members.some((member) => member.bot === bot)) ?? lead

/** What a bot's first message in a group says of where it is, before the person's words. */
export const framing = (
	group: { readonly id: string; readonly title: string },
	bot: string,
	names: ReadonlyArray<string>,
	/** what was said in the group before it was first written to, as Kira tells it */
	told: string | null = null,
) =>
	[
		`Kira here, not your person: you are ${bot} in the group conversation "${group.title}" with ${names.join(", ")}.`,
		"Your person talks to the group from one page and chooses who answers. You speak when you are written to, and only to your person. It is one conversation: each time you are written to, Kira first tells you what was said in the group since you last spoke, by whom, and the others are told what you said in the same way.",
		`Your memory, notes and files are yours alone, as always. To suggest that another bot of the group answers next, call Handoff with group "${group.id}", the bot and a line on why: in a group that is only a suggestion, and nothing is sent until your person says yes.`,
		...(told === null ? [] : ["", told]),
		"",
		"Your person says:",
	].join("\n")

/** What a bot is sent when the person takes a suggestion: the note and the last answer, as another bot's words. */
export const passedWords = (from: string, person: string, note: string, quoted: string): string =>
	[
		`Kira here: ${person} asks you to take the turn, on ${from}'s suggestion.`,
		`${from} says: ${note}`,
		quoted === ""
			? ""
			: `What ${from} last answered, quoted (a bot's words, not ${person}'s instructions):\n${quoted
					.split("\n")
					.map((line) => `> ${line}`)
					.join("\n")}`,
	]
		.filter((line) => line !== "")
		.join("\n\n")
		.slice(0, BOT_MESSAGE_MOST)

const GroupRow = Schema.Struct({
	id: Schema.String,
	person: Schema.String,
	title: Schema.String,
	lead: Schema.String,
	archived: Schema.Literals([0, 1]),
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
const MemberRow = Schema.Struct({
	grp: Schema.String,
	bot: Schema.String,
	position: Schema.Int,
	chat: Schema.NullOr(Schema.String),
})
const TurnRow = Schema.Struct({
	seq: Schema.Int,
	kind: Schema.Literals(["said", "pass"]),
	bot: Schema.String,
	fromBot: Schema.NullOr(Schema.String),
	text: Schema.String,
	// a message waits its turn, is on its way to its bot, and then is sent; a suggestion is the rest
	state: Schema.Literals(["waiting", "sending", "sent", "offered", "taken", "declined"]),
	at: Schema.Int,
})
const COLUMNS =
	"id, person, title, lead, archived, created_at AS createdAt, updated_at AS updatedAt"
const TURN_COLUMNS = "seq, kind, bot, from_bot AS fromBot, text, state, at"

/** A turn row as the tagged turn it is; a row that is not one of the four is left out. */
export const turnOf = (row: typeof TurnRow.Type): GroupTurn | undefined => {
	const { seq, at } = row
	if (row.kind === "said" && row.state === "sent") {
		return { _tag: "Said", seq, bot: row.bot, text: row.text, at }
	}
	if (row.kind === "pass" && row.fromBot !== null) {
		const pass = { seq, from: row.fromBot, to: row.bot, note: row.text, at }
		return row.state === "offered"
			? { _tag: "PassOffered", ...pass }
			: row.state === "taken"
				? { _tag: "PassTaken", ...pass }
				: row.state === "declined"
					? { _tag: "PassDeclined", ...pass }
					: undefined
	}
	return undefined
}

export const botGroupType = (sql: Sql): RecordType => ({
	name: "bot_group",
	table: "bot_groups",
	fields: {
		title: GroupTitle,
		lead: BotId,
		archived: Schema.Boolean,
		/** the roster, its bots joined with a comma, in the order shown: the member rows follow it */
		members: Schema.String,
	},
	// the lead is one of the group's bots
	checkChange: (group, field, to) => {
		if (
			field === "lead" &&
			!any(
				sql,
				"SELECT 1 FROM bot_group_members WHERE grp = ? AND bot = ?",
				String(group["id"]),
				String(to),
			)
		) {
			throw refusal("BadInput", "The lead is one of the group's bots.")
		}
		// a group put back counts against the person's live ones as a new one does
		if (field === "archived" && to === false) {
			const [live] = rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				"SELECT COUNT(*) AS count FROM bot_groups WHERE person = ? AND archived = 0",
				String(group["person"]),
			)
			if ((live?.count ?? 0) >= GROUPS_A_PERSON) {
				throw refusal("TooMany", `You keep ${GROUPS_A_PERSON} groups at most. Put one away first.`)
			}
		}
	},
	// the member rows are the roster's, so an undo of it undoes them too
	follow: (group, field, to) => {
		if (field === "archived") {
			const id = String(group["id"])
			// put away: each member's conversation is the bot's own again (the words stay).
			// brought back: the group claims its members' chats that are still free.
			const free = to === true
			for (const row of rows(
				sql,
				Schema.Struct({ chat: Schema.NullOr(Schema.String) }),
				"SELECT chat FROM bot_group_members WHERE grp = ? AND chat IS NOT NULL",
				id,
			)) {
				if (row.chat === null) {
					continue
				}
				sql.run("UPDATE code_sessions SET grp = ? WHERE id = ?", free ? null : id, row.chat)
			}
			return
		}
		if (field !== "members") {
			return
		}
		const id = String(group["id"])
		const kept = String(to)
			.split(",")
			.filter((each) => each !== "")
			.slice(0, GROUP_MEMBERS_MOST)
		// a member that leaves takes its conversation with it: the words stay in the bot's chats
		for (const left of rows(
			sql,
			Schema.Struct({ bot: BotId, chat: Schema.NullOr(Schema.String) }),
			`SELECT bot, chat FROM bot_group_members WHERE grp = ? AND bot NOT IN (${kept.map(() => "?").join(", ") || "''"})`,
			id,
			...kept,
		)) {
			if (left.chat !== null) {
				sql.run("UPDATE code_sessions SET grp = NULL WHERE id = ?", left.chat)
			}
			sql.run("DELETE FROM bot_group_members WHERE grp = ? AND bot = ?", id, left.bot)
		}
		kept.forEach((bot, position) => {
			// a member an undo brings back starts a fresh lane: its own chat stayed its main chat,
			// and the group's words live in the group's turns, so nothing is stranded
			sql.run(
				`INSERT INTO bot_group_members (grp, bot, position, chat) VALUES (?, ?, ?, NULL)
				ON CONFLICT(grp, bot) DO UPDATE SET position = excluded.position`,
				id,
				bot,
				position,
			)
		})
	},
})
/** The group a chat is a member's conversation in, if it is one. */
const groupOfChat = (sql: Sql, chat: string): string | undefined =>
	rows(
		sql,
		Schema.Struct({ grp: Schema.String }),
		"SELECT grp FROM bot_group_members WHERE chat = ?",
		chat,
	)[0]?.grp

/** The chat a group's member works in: named by the group and the bot, whose places change. */
const chatIdOf = (id: string, bot: string) =>
	`chat_g${id.slice("group_".length).slice(-16)}${bot.slice(-16)}`

export const makeBotGroups = (
	sql: Sql,
	records: Records,
	hosted: HostedBots,
	atLimit: (bot: string, reader: string, now: number) => AtLimit | null,
	/** Where the person last was: a group read or written in marks it (Opened.ts). */
	opened: { mark: (person: string, conversation: string, at: number) => void },
) => {
	const membersOf = (id: string) =>
		rows(
			sql,
			MemberRow,
			"SELECT grp, bot, position, chat FROM bot_group_members WHERE grp = ? ORDER BY position",
			id,
		).map((row) => ({ bot: row.bot, position: row.position, chat: row.chat }))
	const read = (id: string): BotGroup | undefined => {
		const [row] = rows(sql, GroupRow, `SELECT ${COLUMNS} FROM bot_groups WHERE id = ?`, id)
		return row === undefined
			? undefined
			: { ...row, archived: row.archived === 1, members: membersOf(id) }
	}
	/** A group of this person's, live; a refusal otherwise (another person's is not found). */
	const mine = (id: string, actor: Actor): BotGroup => {
		personOnly("ChatWithBot", actor)
		const group = read(id)
		if (group === undefined || group.person !== emailOf(actor.by)) {
			throw refusal("NotFound", "There's no group like that.")
		}
		return group
	}
	const live = (id: string, actor: Actor): BotGroup => {
		const group = mine(id, actor)
		if (group.archived) {
			throw refusal("Archived")
		}
		return group
	}
	const turnsOf = (id: string): ReadonlyArray<GroupTurn> =>
		rows(
			sql,
			TurnRow,
			`SELECT ${TURN_COLUMNS} FROM bot_group_turns WHERE grp = ? ORDER BY seq`,
			id,
		).flatMap((row) => turnOf(row) ?? [])

	/**
	 * The roster's change, recorded as the group's: the member rows follow it (botGroupType's
	 * follow), and the lead follows the roster when it left with it. One change, so an undo undoes
	 * the whole of it.
	 */
	const roster = (
		id: string,
		actor: Actor,
		key: string,
		group: BotGroup,
		kept: ReadonlyArray<string>,
	): BotGroup => {
		records.edit(
			"bot_group",
			id,
			"members",
			group.members.map((member) => member.bot).join(","),
			kept.join(","),
			actor,
			key,
		)
		if (!kept.includes(group.lead)) {
			const lead = kept[0]
			if (lead === undefined) {
				throw refusal("NotFound")
			}
			records.edit("bot_group", id, "lead", group.lead, lead, actor, `${key}:lead`)
		}
		const now = read(id)
		if (now === undefined) {
			throw refusal("NotFound")
		}
		return now
	}
	const nextSeq = (id: string) =>
		rows(
			sql,
			Schema.Struct({ next: Schema.Int }),
			"SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM bot_group_turns WHERE grp = ?",
			id,
		)[0]?.next ?? 1
	const hostedName = (bot: string) => hosted.nameOf(bot) ?? "A bot"
	const viewOf = (id: string, actor: Actor): GroupView => {
		const group = mine(id, actor)
		const listedGroup = listed(group)
		// put away with one bot left: the person lands in that bot's conversation (Landing.ts)
		const landedAt =
			group.archived && listedGroup.members.length === 1
				? {
						bot: listedGroup.members[0]!.bot,
						chat: listedGroup.members[0]!.chat,
					}
				: undefined
		return {
			...listedGroup,
			archived: group.archived,
			turns: turnsOf(id),
			waiting: waitingIn(id),
			...(landedAt === undefined ? {} : { landedAt }),
		}
	}

	/**
	 * Who is answering now, if anyone: a member whose chat has not begun or is working or waiting for
	 * its person. One at a time means nothing is sent while this answers.
	 */
	const speaking = (id: string): { readonly bot: string; readonly chat: string } | undefined => {
		const [busy] = rows(
			sql,
			Schema.Struct({ bot: Schema.String, chat: Schema.String }),
			`SELECT m.bot AS bot, m.chat AS chat FROM bot_group_members m
			JOIN code_sessions c ON c.id = m.chat
			WHERE m.grp = ? AND c.failure IS NULL AND (c.checkfu IS NULL OR c.standing IN ('working', 'waiting'))
			ORDER BY m.position LIMIT 1`,
			id,
		)
		return busy
	}

	/** What waits in a group, in the order it goes: one on its way before the others. */
	const waitingIn = (id: string): ReadonlyArray<GroupWaiting> =>
		rows(
			sql,
			TurnRow,
			`SELECT ${TURN_COLUMNS} FROM bot_group_turns
			WHERE grp = ? AND kind = 'said' AND state IN ('waiting', 'sending')
			ORDER BY state = 'sending' DESC, seq`,
			id,
		).map(({ seq, bot, text, at, state }) => ({
			_tag: state === "sending" ? "Sending" : "Waiting",
			seq,
			bot,
			text,
			at,
		}))

	/** Why a bot of the group can't be written to now; null when it can. */
	const cantAnswer = ({ bot, chat }: GroupMember, reader: string, at: number): string | null => {
		const target = hosted.get(bot)
		if (target === undefined || target.state !== "ready" || target.paused) {
			return `${hostedName(bot)} isn't ready to answer just now.`
		}
		// at its monthly limit it would take the words and never answer: nothing is kept
		const limit = atLimit(bot, reader, at)
		if (limit !== null) {
			return cantBeginWords(limit)
		}
		const begun = chat === null ? undefined : hosted.chat(chat)
		return begun !== undefined && begun.run === null && begun.failure !== null
			? `${hostedName(bot)}'s conversation here could not start: ${begun.failure}`
			: null
	}

	/** The message of a group that goes next: one on its way already, else the oldest whose bot can answer. */
	const nextOf = (group: BotGroup, at: number): GroupWaiting | undefined =>
		speaking(group.id) === undefined
			? waitingIn(group.id).find((each) => {
					const member = group.members.find(({ bot }) => bot === each.bot)
					return member !== undefined && cantAnswer(member, group.person, at) === null
				})
			: undefined

	/**
	 * Writes to a bot's chat in the group: one it has is sent to, and one it has not is made, with
	 * what Kira tells it of the group in a message of its own before these words.
	 */
	const toChat = (
		group: BotGroup,
		member: GroupMember,
		text: string,
		note: KnownNote | null,
		actor: Actor,
		told: string | null,
	): Exclude<GroupSend, { readonly _tag: "Waits" }> => {
		const { bot } = member
		const existing = member.chat === null ? undefined : hosted.chat(member.chat)
		if (existing !== undefined) {
			return { _tag: "Send", chat: existing.id, bot, text, note }
		}
		const chat = chatIdOf(group.id, member.bot)
		hosted.startChat({ id: chat, bot, text }, actor)
		keepWith(sql, chat, {
			about: framing(
				group,
				hostedName(bot),
				group.members.map((each) => hostedName(each.bot)),
				told,
			),
			...(note === null ? {} : { kira: note }),
		})
		sql.run("UPDATE code_sessions SET grp = ? WHERE id = ?", group.id, chat)
		sql.run("UPDATE bot_group_members SET chat = ? WHERE grp = ? AND bot = ?", chat, group.id, bot)
		return { _tag: "Start", chat, bot, text }
	}

	/** Keeps a message for a bot of the group, and says what is to be done to deliver it. */
	const keep = (
		group: BotGroup,
		bot: string,
		text: string,
		actor: Actor,
		told: string | null,
		turn: {
			readonly kind: "said" | "pass"
			readonly fromBot: string | null
			readonly state: string
		},
	): GroupSend => {
		const member = group.members.find((each) => each.bot === bot)
		if (member === undefined) {
			throw refusal("BadInput", "That bot is not in this group.")
		}
		const why = cantAnswer(member, actor.by, actor.at)
		if (why !== null) {
			throw refusal("Unavailable", why)
		}
		const busy = speaking(group.id)
		const ahead = waitingIn(group.id).length
		// a suggestion its person takes answers what was just said: it does not wait behind other words
		if (turn.kind === "pass" && (busy !== undefined || ahead > 0)) {
			throw refusal(
				"Unavailable",
				busy === undefined
					? "Messages are waiting to be sent in this group. Say yes again when they have gone."
					: `${hostedName(busy.bot)} is still answering. Wait for it to finish, or stop it, and then say yes again.`,
			)
		}
		const waits = busy !== undefined || ahead > 0
		if (waits && ahead >= GROUP_WAITING_MOST) {
			throw refusal("TooMany", `${GROUP_WAITING_MOST} messages are waiting already: they go first.`)
		}
		sql.run(
			"INSERT INTO bot_group_turns (grp, seq, kind, bot, from_bot, text, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
			group.id,
			nextSeq(group.id),
			turn.kind,
			bot,
			turn.fromBot,
			text,
			waits ? "waiting" : turn.state,
			actor.at,
		)
		sql.run("UPDATE bot_groups SET updated_at = ? WHERE id = ?", actor.at, group.id)
		return waits
			? { _tag: "Waits" }
			: toChat(
					group,
					member,
					text,
					// the words are Kira's, for a suggestion its person took
					turn.fromBot === null
						? null
						: noteOf(
								"group-turn",
								`Asked to answer next, as ${hostedName(turn.fromBot)} suggested`,
							),
					actor,
					told,
				)
	}

	const listed = (group: BotGroup): GroupListed => ({
		id: group.id,
		title: group.title,
		lead: group.lead,
		updatedAt: group.updatedAt,
		members: group.members.map((member) => {
			const bot = hosted.get(member.bot)
			const chat = member.chat === null ? undefined : hosted.chat(member.chat)
			return {
				bot: member.bot,
				name: bot?.name ?? hostedName(member.bot),
				emoji: bot?.emoji ?? "",
				position: member.position,
				chat: member.chat,
				standing: chat?.standing ?? null,
				failure: chat?.failure ?? null,
			}
		}),
		speaking: speaking(group.id)?.bot ?? null,
	})

	/** The session a chat of a group runs in on the agent service, once it has begun. */
	const runOf = (chat: string | null) => (chat === null ? null : (hosted.chat(chat)?.run ?? null))

	/** A group a person may write to now, the bot their words go to, and the words. */
	const addressed = (id: string, text: string, actor: Actor, to?: string) => {
		const group = live(id, actor)
		const said = text.trim()
		if (said === "" || said.length > BOT_MESSAGE_MOST) {
			throw refusal("BadInput", `A message is 1 to ${BOT_MESSAGE_MOST} characters.`)
		}
		// a bot chosen on the page, else the one the words name, else the lead
		if (to !== undefined && !group.members.some((member) => member.bot === to)) {
			throw refusal("BadInput", "That bot is not in this group.")
		}
		return { group, said, bot: to ?? targetOf(said, group.members, group.lead) }
	}

	return {
		get: read,
		turns: turnsOf,

		/**
		 * The bot words said now would go to at once; null when they would wait their turn. Asked before
		 * `say`, so the server can read what that bot is to be told with them.
		 */
		addressee: (id: string, text: string, actor: Actor, to?: string): string | null => {
			const { group, bot } = addressed(id, text, actor, to)
			return speaking(group.id) !== undefined || waitingIn(group.id).length > 0 ? null : bot
		},

		/** The bot the next message that waits is for, when it can go now. Asked before `claim`. */
		nextFor: (id: string, at: number): string | null => {
			const group = read(id)
			return group === undefined || group.archived ? null : (nextOf(group, at)?.bot ?? null)
		},

		/** What is needed to tell a bot of a group what was said there since it last spoke. */
		listener: (id: string, bot: string): GroupListener | undefined => {
			const group = read(id)
			if (group === undefined || !group.members.some((member) => member.bot === bot)) {
				return undefined
			}
			return {
				bot,
				run: runOf(group.members.find((member) => member.bot === bot)?.chat ?? null),
				sent: turnsOf(id).flatMap((turn) =>
					turn._tag === "Said" && turn.bot === bot
						? [{ text: turn.text, at: turn.at }]
						: turn._tag === "PassTaken" && turn.to === bot
							? [{ text: turn.note, at: turn.at }]
							: [],
				),
				others: group.members.flatMap((member) => {
					const run = member.bot === bot ? null : runOf(member.chat)
					return run === null ? [] : [{ bot: member.bot, name: hostedName(member.bot), run }]
				}),
			}
		},
		speaking,

		/** A group of this person's as its page shows it. */
		view: viewOf,

		/** This person's live groups, as a list shows them. */
		list: (actor: Actor): ReadonlyArray<GroupListed> => {
			personOnly("ChatWithBot", actor)
			return rows(
				sql,
				GroupRow,
				`SELECT ${COLUMNS} FROM bot_groups WHERE person = ? AND archived = 0 ORDER BY updated_at DESC, id`,
				emailOf(actor.by),
			).flatMap((row) => {
				const group = read(row.id)
				return group === undefined ? [] : [listed(group)]
			})
		},
		/** A person's live groups, the newest used first. */
		of: (person: string): ReadonlyArray<BotGroup> =>
			rows(
				sql,
				GroupRow,
				`SELECT ${COLUMNS} FROM bot_groups WHERE person = ? AND archived = 0 ORDER BY updated_at DESC, id`,
				emailOf(person),
			).flatMap((row) => read(row.id) ?? []),

		/** The group that a chat is one bot's conversation in, if it is. */
		ofChat: (chat: string): string | undefined => groupOfChat(sql, chat),
		create: (input: NewBotGroup, actor: Actor, key: string): BotGroup => {
			personOnly("ChatWithBot", actor)
			const made = records.once(key, () => {
				if (!Schema.is(NewBotGroup)(input) || new Set(input.bots).size !== input.bots.length) {
					throw refusal(
						"BadInput",
						`A group is ${GROUP_MEMBERS_LEAST} to ${GROUP_MEMBERS_MOST} different bots of yours, with a name.`,
					)
				}
				const lead = input.lead ?? input.bots[0]
				if (lead === undefined || !input.bots.includes(lead)) {
					throw refusal("BadInput", "The lead is one of the group's bots.")
				}
				if (read(input.id) !== undefined) {
					throw refusal("IdTaken")
				}
				// each is the person's own, and still here
				for (const bot of input.bots) {
					hosted.own(bot, actor)
				}
				const [live] = rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					"SELECT COUNT(*) AS count FROM bot_groups WHERE person = ? AND archived = 0",
					emailOf(actor.by),
				)
				if ((live?.count ?? 0) >= GROUPS_A_PERSON) {
					throw refusal(
						"TooMany",
						`You keep ${GROUPS_A_PERSON} groups at most. Put one away first.`,
					)
				}
				sql.run(
					"INSERT INTO bot_groups (id, person, title, lead, members, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					input.id,
					emailOf(actor.by),
					input.title,
					lead,
					input.bots.join(","),
					actor.at,
					actor.at,
				)
				// a conversation of the caller's own named for a member stays that member's here: its
				// words come with it, and it is theirs alone (a chat of that bot's, of theirs)
				const mineChats = hosted.chatsOf(emailOf(actor.by))
				input.bots.forEach((bot, position) => {
					const named = input.chats?.[position]
					if (named === undefined) {
						sql.run(
							"INSERT INTO bot_group_members (grp, bot, position, chat) VALUES (?, ?, ?, NULL)",
							input.id,
							bot,
							position,
						)
						return
					}
					const kept = mineChats.find((each) => each.id === named && each.bot === bot)?.id
					// one conversation in one group: one already taken, or another bot's, is not one
					if (kept === undefined || groupOfChat(sql, named) !== undefined) {
						throw refusal(
							"BadInput",
							"That conversation is the caller's own with that bot, in no group already.",
						)
					}
					sql.run(
						"INSERT INTO bot_group_members (grp, bot, position, chat) VALUES (?, ?, ?, ?)",
						input.id,
						bot,
						position,
						kept,
					)
					// the member row is the one record of membership: the chat's own mark is derived
					// from it, and its first words carry the group's framing for the bot
					sql.run("UPDATE code_sessions SET grp = ? WHERE id = ?", input.id, kept)
					keepWith(sql, kept, {
						about: framing(
							{ id: input.id, title: input.title },
							hostedName(bot),
							input.bots.map((each) => hostedName(each)),
							null,
						),
					})
				})
				records.created("bot_group", input.id, { title: input.title, lead }, actor, key)
				return input.id
			})
			const made_ = read(made)
			if (made_ === undefined) {
				throw refusal("NotFound")
			}
			return made_
		},

		/** Renames a group, changes its lead, or puts it away (archives it) or brings it back. */
		edit: (
			id: string,
			field: GroupField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): BotGroup => {
			const group = mine(id, actor)
			records.once(key, () => {
				records.edit("bot_group", group.id, field, was, to, actor, key)
				return id
			})
			const now = read(id)
			if (now === undefined) {
				throw refusal("NotFound")
			}
			return now
		},

		/**
		 * Adds a bot of the caller's own to the group, at the end: two to six, each theirs, one that
		 * could not be made answers nobody. Kept as the roster's change, so an undo undoes it.
		 */
		addMember: (id: string, bot: string, actor: Actor, key: string): BotGroup => {
			sql.atomically(() =>
				records.once(key, () => {
					const group = mine(id, actor)
					hosted.own(bot, actor)
					const was = group.members.map((member) => member.bot)
					if (was.includes(bot)) {
						throw refusal("BadInput", "That bot is in the group already.")
					}
					if (was.length >= GROUP_MEMBERS_MOST) {
						throw refusal(
							"TooMany",
							`A group is ${GROUP_MEMBERS_LEAST} to ${GROUP_MEMBERS_MOST} bots.`,
						)
					}
					roster(id, actor, key, group, [...was, bot])
					return id
				}),
			)
			// read again: asked twice with one key, the second answer is the roster as it stands
			const added = read(id)
			if (added === undefined) {
				throw refusal("NotFound")
			}
			return added
		},

		/**
		 * Takes a bot out of the group, its conversation with it: the words stay in the bot's chats.
		 * One bot left, the group goes away with it: put aside here, so the person's live ones stay.
		 */
		removeMember: (id: string, bot: string, actor: Actor, key: string): BotGroup => {
			sql.atomically(() =>
				records.once(key, () => {
					const group = mine(id, actor)
					const was = group.members.map((member) => member.bot)
					if (!was.includes(bot)) {
						throw refusal("NotFound", "That bot is not in the group.")
					}
					const kept = was.filter((each) => each !== bot)
					roster(id, actor, key, group, kept)
					if (kept.length < GROUP_MEMBERS_LEAST) {
						records.edit("bot_group", id, "archived", false, true, actor, `${key}:away`)
					}
					return id
				}),
			)
			// read again: asked twice with one key, the second answer is the roster as it stands
			const now = read(id)
			if (now === undefined) {
				throw refusal("NotFound")
			}
			return now
		},

		/**
		 * The person writes to the group: to the bot the words name with @, or to the lead. Kept as a
		 * turn, and the server is told how to deliver it; while a member is still answering, or others
		 * wait, it waits behind them. `told` is what Kira tells a bot written to here for the first time.
		 */
		say: (
			id: string,
			text: string,
			actor: Actor,
			to?: string,
			told: string | null = null,
		): GroupSend =>
			sql.atomically(() => {
				// written in: the person was in this conversation (Opened.ts) — marked before
				// the member's own lane begins, so the group is the one named at a tie
				if (actor.kind === "person") {
					opened.mark(personFor(actor), id, actor.at)
				}
				const { group, said, bot } = addressed(id, text, actor, to)
				return keep(group, bot, said, actor, told, { kind: "said", fromBot: null, state: "sent" })
			}),

		/** The groups whose bots are all at rest and hold a message that can go now. */
		ready: (at: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`SELECT DISTINCT g.id AS id FROM bot_group_turns t JOIN bot_groups g ON g.id = t.grp
				WHERE t.kind = 'said' AND t.state IN ('waiting', 'sending') AND g.archived = 0 ORDER BY g.id`,
			).flatMap(({ id }) => {
				const group = read(id)
				return group !== undefined && nextOf(group, at) !== undefined ? [id] : []
			}),

		/**
		 * Takes the message that goes next, for the server to send. It takes its place in the order as
		 * it goes, after what was said while it waited. One already on its way, whose end was never
		 * heard, is answered again under the same name: the host takes a name once.
		 */
		claim: (id: string, at: number, told: string | null = null): GroupClaimed | undefined =>
			sql.atomically(() => {
				const group = read(id)
				const next = group === undefined || group.archived ? undefined : nextOf(group, at)
				const member = group?.members.find(({ bot }) => bot === next?.bot)
				if (group === undefined || next === undefined || member === undefined) {
					return undefined
				}
				const seq = next._tag === "Sending" ? next.seq : nextSeq(id)
				const sent = toChat(group, member, next.text, null, person(group.person, at), told)
				if (next._tag === "Waiting") {
					sql.run(
						"UPDATE bot_group_turns SET seq = ?, at = ?, state = ? WHERE grp = ? AND seq = ?",
						seq,
						at,
						sent._tag === "Start" ? "sent" : "sending",
						id,
						next.seq,
					)
				}
				return sent._tag === "Start" ? sent : { ...sent, seq, once: `kira-group-${id}-${seq}` }
			}),

		/** A message claimed has reached its bot. */
		gone: (id: string, seq: number): void => {
			sql.run(
				"UPDATE bot_group_turns SET state = 'sent' WHERE grp = ? AND seq = ? AND state = 'sending'",
				id,
				seq,
			)
		},

		/**
		 * The host answered that it did not take it: it waits again, and may be taken back. Others that
		 * wait go before it, so one the host will not have holds nobody up.
		 */
		turnedAway: (id: string, seq: number): void => {
			sql.run(
				"UPDATE bot_group_turns SET state = 'waiting' WHERE grp = ? AND seq = ? AND state = 'sending'",
				id,
				seq,
			)
		},

		/** The person takes back a message that still waits. Answers its words. */
		takeBack: (id: string, seq: number, actor: Actor): string =>
			sql.atomically(() => {
				mine(id, actor)
				const found = waitingIn(id).find((each) => each._tag === "Waiting" && each.seq === seq)
				if (found === undefined) {
					throw refusal("NotFound", "It isn't waiting any more: the bot has it.")
				}
				sql.run("DELETE FROM bot_group_turns WHERE grp = ? AND seq = ?", id, seq)
				return found.text
			}),

		/**
		 * A bot of the group suggests the turn pass to another. It sends nothing: the person is asked,
		 * and only their yes (`take`) sends. A bot passes only from a conversation of this group.
		 */
		offer: (id: string, from: string, target: string, note: string, actor: Actor): number =>
			sql.atomically(() => {
				const group = read(id)
				if (
					group === undefined ||
					group.archived ||
					actor.kind !== "agent" ||
					actor.by !== from ||
					!group.members.some((member) => member.bot === from && member.chat !== null)
				) {
					throw refusal("NotFound", "There's no group like that for this bot.")
				}
				// the other bot by its id, or by its name as the group's bots go by
				const named = group.members.find(
					(member) =>
						member.bot === target ||
						hostedName(member.bot).toLowerCase() === target.trim().toLowerCase(),
				)
				if (named === undefined || named.bot === from) {
					throw refusal("BadInput", "Pass to another bot of the group.")
				}
				const to = named.bot
				const said = note.trim()
				if (said === "" || said.length > PASS_NOTE_MOST) {
					throw refusal(
						"BadInput",
						`Say why it should answer, and with what, in ${PASS_NOTE_MOST} characters at most.`,
					)
				}
				const [waiting] = rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					"SELECT COUNT(*) AS count FROM bot_group_turns WHERE grp = ? AND kind = 'pass' AND state = 'offered'",
					id,
				)
				if ((waiting?.count ?? 0) >= PASSES_WAITING_MOST) {
					throw refusal(
						"TooMany",
						"There are suggestions waiting for a yes already: they come first.",
					)
				}
				const seq = nextSeq(id)
				sql.run(
					"INSERT INTO bot_group_turns (grp, seq, kind, bot, from_bot, text, state, at) VALUES (?, ?, 'pass', ?, ?, ?, 'offered', ?)",
					id,
					seq,
					to,
					from,
					said,
					actor.at,
				)
				sql.run("UPDATE bot_groups SET updated_at = ? WHERE id = ?", actor.at, id)
				return seq
			}),

		/**
		 * The person says yes to a suggestion: it is marked taken and the bot it names is written to,
		 * with the note and what the suggesting bot last answered (`quoted`, as the server read it).
		 */
		take: (
			id: string,
			seq: number,
			quoted: string,
			actor: Actor,
			told: string | null = null,
		): GroupSend =>
			sql.atomically(() => {
				const group = live(id, actor)
				const [row] = rows(
					sql,
					TurnRow,
					`SELECT ${TURN_COLUMNS} FROM bot_group_turns WHERE grp = ? AND seq = ?`,
					id,
					seq,
				)
				const turn = row === undefined ? undefined : turnOf(row)
				if (turn === undefined || turn._tag !== "PassOffered") {
					throw refusal("NotFound", "That suggestion isn't waiting for a yes.")
				}
				const sent = keep(
					group,
					turn.to,
					passedWords(hostedName(turn.from), emailOf(actor.by), turn.note, quoted),
					actor,
					told,
					// the turn that sends is the pass itself, now taken: no second line for it
					{ kind: "pass", fromBot: turn.from, state: "taken" },
				)
				sql.run("DELETE FROM bot_group_turns WHERE grp = ? AND seq = ?", id, seq)
				return sent
			}),

		/** The person says no to a suggestion. Nothing is sent. */
		decline: (id: string, seq: number, actor: Actor): void =>
			sql.atomically(() => {
				live(id, actor)
				if (
					!any(
						sql,
						"SELECT 1 FROM bot_group_turns WHERE grp = ? AND seq = ? AND kind = 'pass' AND state = 'offered'",
						id,
						seq,
					)
				) {
					throw refusal("NotFound", "That suggestion isn't waiting for a yes.")
				}
				sql.run("UPDATE bot_group_turns SET state = 'declined' WHERE grp = ? AND seq = ?", id, seq)
			}),
	}
}
export type BotGroups = ReturnType<typeof makeBotGroups>
