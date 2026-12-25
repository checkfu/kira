import type { Opened } from "./Opened.ts"
import { WAITING_MOST } from "./CodeWaiting.ts"
import { cantBeginWords } from "./BotBudgets.ts"
import type { AtLimit } from "./BotBudgets.ts"
import { Effect, Schema, SchemaTransformation } from "effect"
import { BotId } from "./Bots.ts"
import type { HostedBots } from "./HostedBots.ts"
import { BOT_MESSAGE_MOST, chatLifeOf, ChatNeeds, ChatStanding } from "./HostedBots.ts"
import { botsIn } from "./BotMentions.ts"
import { emailOf, personOnly } from "./People.ts"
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
// said and to whom. A message goes to each bot it names with @, in the roster's order, or to all of
// them for @everyone; one that names nobody goes where the group says (`GroupAnswers`). The others are
// told what was said when they are next written to (apps/server/src/GroupHeard.ts). One bot speaks
// at a time: a message written while any member is still answering waits its turn, and goes once all
// are at rest. A bot's answer never starts another bot: a bot may suggest the turn pass to another
// (a `Pass`), which does nothing until the person takes it, and what is sent then is marked as words
// from another bot, never as the person's own.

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

export const GroupTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(GROUP_TITLE_MOST),
)

/** The most a group's own instructions may be. */
export const GROUP_INSTRUCTIONS_MOST = 2000
export const GroupInstructions = Schema.String.check(Schema.isMaxLength(GROUP_INSTRUCTIONS_MOST))

/** Who answers a message that names no bot: the lead, each in turn, nobody, or the one kira picks. */
export const GroupAnswers = Schema.Literals(["lead", "everyone", "mentions", "automatic"])
export type GroupAnswers = typeof GroupAnswers.Type

/** Who a message is for, as its person chose on the page: a bot, several, or all of them. */
export const GroupTo = Schema.Union([
	BotId,
	Schema.Literal("everyone"),
	Schema.Array(BotId).check(Schema.isMinLength(1), Schema.isMaxLength(GROUP_MEMBERS_MOST)),
])
export type GroupTo = typeof GroupTo.Type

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

/** The fields of a group a caller edits one at a time; the roster changes through `addMember` and `removeMember`. */
export const GroupField = Schema.Literals(["title", "lead", "answers", "instructions", "archived"])
export type GroupField = typeof GroupField.Type

/**
 * The roster as the group's row keeps it: the member rows are the record, and this is them, joined
 * with a comma in the order shown. It is written whenever they change, so that the change has its
 * line in history and an undo of it puts the rows back (`follow`, the one reader of the column).
 * One codec reads and writes it: nothing else splits or joins it.
 */
const ROSTER = "members"
const Roster = Schema.String.pipe(
	Schema.decodeTo(
		Schema.Array(Schema.String),
		SchemaTransformation.transform({
			decode: (text: string): ReadonlyArray<string> => (text === "" ? [] : text.split(",")),
			encode: (bots: ReadonlyArray<string>): string => bots.join(","),
		}),
	),
)
const rosterOf = Schema.decodeSync(Roster)
const rosterAs = Schema.encodeSync(Roster)

/** A bot in a group, with the chat it talks in once it has been spoken to. */
const GroupMember = Schema.Struct({
	bot: BotId,
	position: Schema.Int,
	chat: Schema.NullOr(Schema.String),
	/** the group's instructions as this bot was last told them */
	toldInstructions: Schema.String,
})
type GroupMember = typeof GroupMember.Type

export const BotGroup = Schema.Struct({
	id: GroupId,
	person: Schema.String,
	title: GroupTitle,
	lead: BotId,
	answers: GroupAnswers,
	instructions: GroupInstructions,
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
		/** kira chose the bot: the words named nobody */
		picked: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	/** Words that named nobody, where only a bot that is named answers: no bot has them. */
	Schema.TaggedStruct("Unheard", { seq: Schema.Int, text: Schema.String, at: Schema.Int }),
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
	standing: Schema.NullOr(ChatStanding),
	/** what its chat waits for, of one that waits; an older server says none */
	needs: Schema.optional(Schema.NullOr(ChatNeeds)),
	/** why its conversation could not start, if it could not */
	failure: Schema.NullOr(Schema.String),
	/** when it last answered, if its person has not read that answer; an older server says none */
	unreadAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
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
	/** what its person last said in it, for its row; the bots' answers are with the agent service */
	said: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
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
	answers: GroupAnswers.pipe(Schema.withDecodingDefaultKey(Effect.succeed("lead" as const))),
	instructions: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	turns: Schema.Array(GroupTurn),
	/** what waits for its bots to finish, in the order it goes */
	waiting: Schema.Array(GroupWaiting).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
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
 * or nothing yet, for one that waits its turn, words for several bots, and words no bot has. A chat that began outside the group (kept at its
 * making) is told of the group beside the first words sent to it here (`about`), as a lane the
 * group made is told before its first words (SentWith.ts); never after.
 */
export type GroupSend =
	| { readonly _tag: "Waits" }
	| { readonly _tag: "Start"; readonly chat: string; readonly bot: string; readonly text: string }
	| {
			readonly _tag: "Send"
			readonly chat: string
			readonly bot: string
			readonly text: string
			/** set when the words are kira's, for a suggestion its person took */
			readonly note: KnownNote | null
			/** what kira tells a chat of the group it was not told yet: where it is, or new instructions */
			readonly about: string | null
			/** the group's instructions `about` leaves it knowing, kept once it has it (`told`) */
			readonly instructions: string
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

const EVERYONE = /(?<![\w@])@everyone(?!\w)/iu

/** Who a message's words are for: the bots of the group they name, in its order, all, or nobody named. */
export const targetsOf = (
	text: string,
	members: ReadonlyArray<{ readonly bot: string }>,
):
	| { readonly _tag: "Named"; readonly bots: ReadonlyArray<string> }
	| { readonly _tag: "Everyone" }
	| { readonly _tag: "Default" } => {
	if (EVERYONE.test(text)) {
		return { _tag: "Everyone" }
	}
	const named = new Set(botsIn(text))
	const bots = members.flatMap(({ bot }) => (named.has(bot) ? [bot] : []))
	return bots.length === 0 ? { _tag: "Default" } : { _tag: "Named", bots }
}

/**
 * The names a group's bots go by, in its order: from the second of one name on, a number after it
 * ("Max", "Max 2"), so that words naming one with @ say which. A number that is another's own name
 * is passed over.
 */
export const numbered = (names: ReadonlyArray<string>): ReadonlyArray<string> => {
	const taken = new Set(names.map((name) => name.toLowerCase()))
	const met = new Set<string>()
	return names.map((name) => {
		const first = !met.has(name.toLowerCase())
		met.add(name.toLowerCase())
		let called = name
		for (let n = 2; !first && taken.has(called.toLowerCase()); n++) {
			called = `${name} ${n}`
		}
		taken.add(called.toLowerCase())
		return called
	})
}

/** Someone the words may be given to, as the one who picks is told of them. */
export interface GroupCandidate {
	readonly bot: string
	readonly name: string
	readonly purpose: string
}

/** What a bot's first message in a group says of where it is, before the person's words. */
export const framing = (
	group: { readonly id: string; readonly title: string; readonly instructions?: string },
	bot: string,
	names: ReadonlyArray<string>,
	/** what was said in the group before it was first written to, as kira tells it */
	told: string | null = null,
) =>
	[
		`kira here, not your person: you are ${bot} in the group conversation "${group.title}" with ${names.join(", ")}.`,
		"Your person talks to the group from one page and chooses who answers. You speak when you are written to, and only to your person. It is one conversation: each time you are written to, kira first tells you what was said in the group since you last spoke, by whom, and the others are told what you said in the same way.",
		`Your memory, notes and files are yours alone, as always. To suggest that another bot of the group answers next, call Handoff with group "${group.id}", the bot and a line on why: in a group that is only a suggestion, and nothing is sent until your person says yes.`,
		...((group.instructions ?? "") === ""
			? []
			: ["", "Your person's instructions for every bot in this group:", group.instructions]),
		...(told === null ? [] : ["", told]),
		"",
		"Your person says:",
	].join("\n")

/** What a bot already in the group is told once its instructions changed. */
const instructionsChanged = (group: { readonly title: string; readonly instructions: string }) =>
	group.instructions === ""
		? `Your person took away the instructions for the group conversation "${group.title}": what they said no longer holds.`
		: `Your person changed the instructions for every bot in the group conversation "${group.title}". They are now:\n${group.instructions}`

/** What a bot is sent when the person takes a suggestion: the note and the last answer, as another bot's words. */
export const passedWords = (from: string, person: string, note: string, quoted: string): string =>
	[
		`kira here: ${person} asks you to take the turn, on ${from}'s suggestion.`,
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
	answers: GroupAnswers,
	instructions: Schema.String,
	archived: Schema.Literals([0, 1]),
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
const MemberRow = Schema.Struct({
	grp: Schema.String,
	bot: Schema.String,
	position: Schema.Int,
	chat: Schema.NullOr(Schema.String),
	toldInstructions: Schema.String,
})
const TurnRow = Schema.Struct({
	seq: Schema.Int,
	kind: Schema.Literals(["said", "pass"]),
	bot: Schema.String,
	fromBot: Schema.NullOr(Schema.String),
	text: Schema.String,
	// a message waits its turn, is on its way to its bot, and then is sent, or no bot has it; a suggestion is the rest
	state: Schema.Literals(["waiting", "sending", "sent", "offered", "taken", "declined", "unheard"]),
	at: Schema.Int,
	picked: Schema.Literals([0, 1]),
})
const COLUMNS =
	"id, person, title, lead, answers, instructions, archived, created_at AS createdAt, updated_at AS updatedAt"
const TURN_COLUMNS = "seq, kind, bot, from_bot AS fromBot, text, state, at, picked"

/** A turn row as the tagged turn it is; a row that is none of them is left out. */
export const turnOf = (row: typeof TurnRow.Type): GroupTurn | undefined => {
	const { seq, at } = row
	if (row.kind === "said" && row.state === "sent") {
		return { _tag: "Said", seq, bot: row.bot, text: row.text, at, picked: row.picked === 1 }
	}
	if (row.state === "unheard") {
		return { _tag: "Unheard", seq, text: row.text, at }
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
		answers: GroupAnswers,
		instructions: GroupInstructions,
		archived: Schema.Boolean,
		/**
		 * the roster, as `Roster` writes it: read by `follow` alone, when a change of it or its undo
		 * puts the member rows in its order
		 */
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
			throw refusal("BadInput", "The lead is one of the conversation's bots.")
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
				throw refusal(
					"TooMany",
					`You keep ${GROUPS_A_PERSON} conversations with several bots at most. Put one away first.`,
				)
			}
		}
	},
	// the member rows follow the roster's column: a change of it, or an undo of one, puts them as it says
	follow: (group, field, to) => {
		if (field !== ROSTER) {
			return
		}
		const id = String(group["id"])
		const kept = rosterOf(String(to)).slice(0, GROUP_MEMBERS_MOST)
		// a member that leaves takes its conversation with it: the words stay in the bot's chats
		for (const left of rows(
			sql,
			Schema.Struct({ bot: BotId, chat: Schema.NullOr(Schema.String) }),
			`SELECT bot, chat FROM bot_group_members WHERE grp = ? AND bot NOT IN (${kept.map(() => "?").join(", ") || "''"})`,
			id,
			...kept,
		)) {
			// its row goes, and with it the chat's being a lane: it is an ordinary chat again
			sql.run("DELETE FROM bot_group_members WHERE grp = ? AND bot = ?", id, left.bot)
		}
		kept.forEach((bot, position) => {
			// a bot that comes back (an undo of its leaving) takes up the lane it made here, if it made one
			sql.run(
				`INSERT INTO bot_group_members (grp, bot, position, chat)
				VALUES (?1, ?2, ?3, (SELECT id FROM code_sessions WHERE id = ?4 AND bot = ?2 AND archived = 0))
				ON CONFLICT(grp, bot) DO UPDATE SET position = excluded.position`,
				id,
				bot,
				position,
				chatIdOf(id, bot),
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

const memberOf = (group: BotGroup, bot: string): GroupMember => {
	const member = group.members.find((each) => each.bot === bot)
	if (member === undefined) {
		throw refusal("BadInput", "That bot is not in this conversation.")
	}
	return member
}

/** What is said of a change to a conversation that was put away. */
const PUT_AWAY = "This conversation is put away. You can still read it. Start another to go on."

export const makeBotGroups = (
	sql: Sql,
	records: Records,
	hosted: HostedBots,
	atLimit: (bot: string, reader: string, now: number) => AtLimit | null,
	/** Where the person last was: a group read or written in marks it (Opened.ts). */
	opened: Pick<Opened, "mark">,
) => {
	const membersOf = (id: string) =>
		rows(
			sql,
			MemberRow,
			"SELECT grp, bot, position, chat, told_instructions AS toldInstructions FROM bot_group_members WHERE grp = ? ORDER BY position",
			id,
		).map(({ grp: _, ...member }) => member)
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
			throw refusal("NotFound", "There's no conversation like that.")
		}
		return group
	}
	const live = (id: string, actor: Actor): BotGroup => {
		const group = mine(id, actor)
		if (group.archived) {
			throw refusal("Archived", PUT_AWAY)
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
			ROSTER,
			rosterAs(group.members.map((member) => member.bot)),
			rosterAs(kept),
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
	/** What a bot goes by in the group (`numbered`). */
	const nameIn = (group: Pick<BotGroup, "members">, bot: string): string => {
		const names = numbered(group.members.map((member) => hosted.nameOf(member.bot) ?? "A bot"))
		return (
			names[group.members.findIndex((member) => member.bot === bot)] ??
			hosted.nameOf(bot) ??
			"A bot"
		)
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
	const cantAnswer = (
		group: BotGroup,
		{ bot, chat }: GroupMember,
		reader: string,
		at: number,
	): string | null => {
		const target = hosted.get(bot)
		if (target === undefined || target.state !== "ready" || target.paused) {
			return `${nameIn(group, bot)} isn't ready to answer just now.`
		}
		// at its monthly limit it would take the words and never answer: nothing is kept
		const limit = atLimit(bot, reader, at)
		if (limit !== null) {
			return cantBeginWords(limit)
		}
		const begun = chat === null ? undefined : hosted.chat(chat)
		return begun !== undefined && begun.run === null && begun.failure !== null
			? `${nameIn(group, bot)}'s conversation here could not start: ${begun.failure}`
			: null
	}

	/** The message of a group that goes next: one on its way already, else the oldest whose bot can answer. */
	const nextOf = (group: BotGroup, at: number): GroupWaiting | undefined =>
		speaking(group.id) === undefined
			? waitingIn(group.id).find((each) => {
					const member = group.members.find(({ bot }) => bot === each.bot)
					return member !== undefined && cantAnswer(group, member, group.person, at) === null
				})
			: undefined

	/**
	 * Whether a bot of the group was written to in it before the turn named: a turn of its own that
	 * went to it. One that waits, or a suggestion offered to it and not taken, reached nobody.
	 */
	const writtenIn = (id: string, bot: string, turn: number): boolean =>
		any(
			sql,
			"SELECT 1 FROM bot_group_turns WHERE grp = ? AND bot = ? AND seq != ? AND state IN ('sent', 'sending', 'taken')",
			id,
			bot,
			turn,
		)

	/**
	 * Writes to a bot's chat in the group, for the turn named: one it has is sent to, and one it has
	 * not is made, with what kira tells it of the group in a message of its own before these words.
	 * A chat the person already had with the bot, kept as its lane at the group's making, is told of
	 * the group beside the first words sent to it here: what was said since goes beside them too.
	 */
	const toChat = (
		group: BotGroup,
		member: GroupMember,
		text: string,
		note: KnownNote | null,
		actor: Actor,
		told: string | null,
		turn: number,
	): Exclude<GroupSend, { readonly _tag: "Waits" }> => {
		const { bot } = member
		const existing = member.chat === null ? undefined : hosted.chat(member.chat)
		if (existing !== undefined) {
			const written = writtenIn(group.id, bot, turn)
			return {
				_tag: "Send",
				chat: existing.id,
				bot,
				text,
				note,
				instructions: group.instructions,
				about: written
					? member.toldInstructions === group.instructions
						? null
						: instructionsChanged(group)
					: framing(
							group,
							nameIn(group, bot),
							group.members.map((each) => nameIn(group, each.bot)),
						),
			}
		}
		const chat = chatIdOf(group.id, member.bot)
		hosted.startChat({ id: chat, bot, text }, actor)
		keepWith(sql, chat, {
			about: framing(
				group,
				nameIn(group, bot),
				group.members.map((each) => nameIn(group, each.bot)),
				told,
			),
			...(note === null ? {} : { kira: note }),
		})
		sql.run(
			"UPDATE bot_group_members SET chat = ?, told_instructions = ? WHERE grp = ? AND bot = ?",
			chat,
			group.instructions,
			group.id,
			bot,
		)
		return { _tag: "Start", chat, bot, text }
	}

	const mayAnswer = (group: BotGroup, bot: string, actor: Actor): GroupMember => {
		const member = memberOf(group, bot)
		const why = cantAnswer(group, member, actor.by, actor.at)
		if (why !== null) {
			throw refusal("Unavailable", why)
		}
		return member
	}
	const roomFor = (id: string, more: number): void => {
		if (waitingIn(id).length + more > GROUP_WAITING_MOST) {
			throw refusal("TooMany", `${GROUP_WAITING_MOST} messages are waiting already: they go first.`)
		}
	}
	const keepTurn = (
		group: BotGroup,
		turn: {
			readonly kind: "said" | "pass"
			readonly bot: string
			readonly fromBot: string | null
			readonly text: string
			readonly state: string
			readonly picked: boolean
		},
		at: number,
	): number => {
		const seq = nextSeq(group.id)
		sql.run(
			"INSERT INTO bot_group_turns (grp, seq, kind, bot, from_bot, text, state, at, picked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
			group.id,
			seq,
			turn.kind,
			turn.bot,
			turn.fromBot,
			turn.text,
			turn.state,
			at,
			turn.picked ? 1 : 0,
		)
		sql.run("UPDATE bot_groups SET updated_at = ? WHERE id = ?", at, group.id)
		return seq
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
			readonly picked: boolean
		},
	): GroupSend => {
		const member = mayAnswer(group, bot, actor)
		const busy = speaking(group.id)
		const ahead = waitingIn(group.id).length
		// a suggestion its person takes answers what was just said: it does not wait behind other words
		if (turn.kind === "pass" && (busy !== undefined || ahead > 0)) {
			throw refusal(
				"Unavailable",
				busy === undefined
					? "Messages are waiting to be sent in this conversation. Say yes again when they have gone."
					: `${nameIn(group, busy.bot)} is still answering. Wait for it to finish, or stop it, and then say yes again.`,
			)
		}
		const waits = busy !== undefined || ahead > 0
		if (waits) {
			roomFor(group.id, 1)
		}
		const seq = keepTurn(
			group,
			{ ...turn, bot, text, state: waits ? "waiting" : turn.state },
			actor.at,
		)
		return waits
			? { _tag: "Waits" }
			: toChat(
					group,
					member,
					text,
					// the words are kira's, for a suggestion its person took
					turn.fromBot === null
						? null
						: noteOf(
								"group-turn",
								`Asked to answer next, as ${nameIn(group, turn.fromBot)} suggested`,
							),
					actor,
					told,
					seq,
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
				name: nameIn(group, member.bot),
				emoji: bot?.emoji ?? "",
				position: member.position,
				chat: member.chat,
				standing:
					chat !== undefined && chatLifeOf(chat)._tag === "Waiting"
						? "waiting"
						: (chat?.standing ?? null),
				needs: chat?.needs ?? null,
				failure: chat?.failure ?? null,
				unreadAt: chat?.unreadAt ?? null,
			}
		}),
		speaking: speaking(group.id)?.bot ?? null,
		said:
			rows(
				sql,
				Schema.Struct({ text: Schema.String }),
				"SELECT text FROM bot_group_turns WHERE grp = ? AND kind = 'said' AND state IN ('sent', 'unheard') ORDER BY seq DESC LIMIT 1",
				group.id,
			)[0]?.text ?? null,
	})

	/** The session a chat of a group runs in on the agent service, once it has begun. */
	const runOf = (chat: string | null) => (chat === null ? null : (hosted.chat(chat)?.run ?? null))

	/**
	 * A group a person may write to now, the bots their words go to in the order they answer, and the
	 * words. No bot at all is a message kept that nobody has (`mentions`).
	 */
	const addressed = (id: string, text: string, actor: Actor, to?: GroupTo) => {
		const group = live(id, actor)
		const said = text.trim()
		if (said === "" || said.length > BOT_MESSAGE_MOST) {
			throw refusal("BadInput", `A message is 1 to ${BOT_MESSAGE_MOST} characters.`)
		}
		// who was chosen on the page, else those the words name, else as the group says
		const target =
			to === undefined
				? targetsOf(said, group.members)
				: to === "everyone"
					? { _tag: "Everyone" as const }
					: { _tag: "Named" as const, bots: typeof to === "string" ? [to] : to }
		switch (target._tag) {
			case "Named": {
				const named = new Set(target.bots.map((bot) => memberOf(group, bot).bot))
				const bots = group.members.flatMap(({ bot }) => (named.has(bot) ? [bot] : []))
				return { group, said, bots, unnamed: false }
			}
			case "Everyone":
				return { group, said, bots: ableIn(group, actor), unnamed: false }
			case "Default":
				return {
					group,
					said,
					bots:
						group.answers === "everyone"
							? ableIn(group, actor)
							: group.answers === "mentions"
								? []
								: [group.lead],
					unnamed: true,
				}
		}
	}

	/** Those of a group that can answer now; the first one's reason where none can. */
	const ableIn = (group: BotGroup, actor: Actor): ReadonlyArray<string> => {
		const able = group.members.filter(
			(each) => cantAnswer(group, each, actor.by, actor.at) === null,
		)
		const [first] = group.members
		return able.length === 0 && first !== undefined
			? [mayAnswer(group, first.bot, actor).bot]
			: able.map((each) => each.bot)
	}

	return {
		get: read,
		turns: turnsOf,

		/**
		 * The bot words said now would go to at once; null when they would wait their turn. Asked before
		 * `say`, so the server can read what that bot is to be told with them.
		 */
		addressee: (id: string, text: string, actor: Actor, to?: GroupTo): string | null => {
			const { group, bots } = addressed(id, text, actor, to)
			const [bot] = bots
			return bot === undefined ||
				bots.length > 1 ||
				speaking(group.id) !== undefined ||
				waitingIn(group.id).length > 0
				? null
				: bot
		},

		/** Those kira picks one of for these words; null where the words, or the group, say who answers. */
		candidates: (
			id: string,
			text: string,
			actor: Actor,
			to?: GroupTo,
		): ReadonlyArray<GroupCandidate> | null => {
			const { group, unnamed } = addressed(id, text, actor, to)
			if (!unnamed || group.answers !== "automatic") {
				return null
			}
			const able = ableIn(group, actor)
			return able.length < 2
				? null
				: able.map((bot) => ({
						bot,
						name: nameIn(group, bot),
						purpose: hosted.get(bot)?.purpose ?? "",
					}))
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
					return run === null ? [] : [{ bot: member.bot, name: nameIn(group, member.bot), run }]
				}),
			}
		},
		speaking,

		/** The person has the group open (Opened.ts): where they last were. Personal state: no history. */
		open: (id: string, actor: Actor): void => {
			mine(id, actor)
			opened.mark(actor.by, id, actor.at)
		},

		/** A group of this person's as its page shows it. */
		view: (id: string, actor: Actor): GroupView => {
			const group = mine(id, actor)
			return {
				...listed(group),
				archived: group.archived,
				answers: group.answers,
				instructions: group.instructions,
				turns: turnsOf(id),
				waiting: waitingIn(id),
			}
		},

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
						`A conversation with several bots is ${GROUP_MEMBERS_LEAST} to ${GROUP_MEMBERS_MOST} different bots of yours.`,
					)
				}
				const lead = input.lead ?? input.bots[0]
				if (lead === undefined || !input.bots.includes(lead)) {
					throw refusal("BadInput", "The lead is one of the conversation's bots.")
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
						`You keep ${GROUPS_A_PERSON} conversations with several bots at most. Put one away first.`,
					)
				}
				sql.run(
					"INSERT INTO bot_groups (id, person, title, lead, members, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					input.id,
					emailOf(actor.by),
					input.title,
					lead,
					rosterAs(input.bots),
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
							"Name a conversation of your own with that bot, one that isn't with several bots already.",
						)
					}
					if (hosted.onMachine(named)) {
						throw refusal(
							"BadInput",
							"That conversation runs on your own machine, where no other bot's words go. Start the group without it.",
						)
					}
					sql.run(
						"INSERT INTO bot_group_members (grp, bot, position, chat) VALUES (?, ?, ?, ?)",
						input.id,
						bot,
						position,
						kept,
					)
				})
				records.created("bot_group", input.id, { title: input.title, lead }, actor, key)
				return input.id
			})
			// a person who makes a group lands in it: it is where they last were (Opened.ts)
			opened.mark(actor.by, made, actor.at)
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
			// once for its key, and all of it or none: a retry of the same press changes nothing more
			records.once(key, () => {
				const group = mine(id, actor)
				hosted.own(bot, actor)
				const was = group.members.map((member) => member.bot)
				if (was.includes(bot)) {
					throw refusal("BadInput", "That bot is in the group already.")
				}
				if (group.archived) {
					throw refusal("Archived", PUT_AWAY)
				}
				if (was.length >= GROUP_MEMBERS_MOST) {
					throw refusal(
						"TooMany",
						`A conversation with several bots is ${GROUP_MEMBERS_LEAST} to ${GROUP_MEMBERS_MOST} bots.`,
					)
				}
				roster(id, actor, key, group, [...was, bot])
				return id
			})
			return mine(id, actor)
		},

		/**
		 * Takes a bot out of the group, its conversation with it: the words stay in the bot's chats.
		 * One bot left, the group goes away with it: put aside here, so the person's live ones stay.
		 */
		removeMember: (id: string, bot: string, actor: Actor, key: string): BotGroup => {
			// once for its key, and all of it or none: a retry of the same press changes nothing more
			records.once(key, () => {
				const group = mine(id, actor)
				const was = group.members.map((member) => member.bot)
				if (!was.includes(bot)) {
					throw refusal("NotFound", "That bot is not in the group.")
				}
				const kept = was.filter((each) => each !== bot)
				roster(id, actor, key, group, kept)
				if (kept.length < GROUP_MEMBERS_LEAST) {
					// one bot left: the group goes away, and the bot's lane is an ordinary chat again
					records.edit("bot_group", id, "archived", false, true, actor, `${key}:away`)
				}
				return id
			})
			return mine(id, actor)
		},

		/**
		 * The person writes to the group: to those the words name with @, or as the group says where
		 * they name nobody. Kept as a turn for each bot, and the server is told how to deliver it; while
		 * a member is still answering, or others wait, it waits behind them, and words for several bots
		 * wait from the start, so that each hears the ones before it. `told` is what kira tells a bot
		 * written to here for the first time; `picked`, that kira chose the bot.
		 */
		say: (
			id: string,
			text: string,
			actor: Actor,
			to?: GroupTo,
			told: string | null = null,
			picked = false,
		): GroupSend =>
			sql.atomically(() => {
				const { group, said, bots } = addressed(id, text, actor, to)
				// written in: the person was in this conversation (Opened.ts)
				opened.mark(actor.by, id, actor.at)
				const turn = { kind: "said", fromBot: null, picked } as const
				const [bot] = bots
				if (bot === undefined) {
					keepTurn(group, { ...turn, bot: "", text: said, state: "unheard" }, actor.at)
					return { _tag: "Waits" }
				}
				if (bots.length === 1) {
					return keep(group, bot, said, actor, told, { ...turn, state: "sent" })
				}
				roomFor(id, bots.length)
				for (const each of bots) {
					mayAnswer(group, each, actor)
					keepTurn(group, { ...turn, bot: each, text: said, state: "waiting" }, actor.at)
				}
				return { _tag: "Waits" }
			}),

		/** The person gives words nobody has to a bot of the group: they go as any that wait. */
		give: (id: string, seq: number, bot: string, actor: Actor): void =>
			sql.atomically(() => {
				const group = live(id, actor)
				if (!turnsOf(id).some((turn) => turn._tag === "Unheard" && turn.seq === seq)) {
					throw refusal("NotFound", "That message has gone to a bot already.")
				}
				mayAnswer(group, bot, actor)
				roomFor(id, 1)
				sql.run(
					"UPDATE bot_group_turns SET bot = ?, state = 'waiting' WHERE grp = ? AND seq = ?",
					bot,
					id,
					seq,
				)
			}),

		/** A bot of a group has what it was told of the group's instructions, in its chat there. */
		told: (chat: string, instructions: string): void => {
			sql.run(
				"UPDATE bot_group_members SET told_instructions = ? WHERE chat = ?",
				instructions,
				chat,
			)
		},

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
				const sent = toChat(
					group,
					member,
					next.text,
					null,
					person(group.person, at),
					told,
					next.seq,
				)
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
					throw refusal("NotFound", "There's no conversation like that for this bot.")
				}
				// the other bot by its id, or by its name as the group's bots go by
				const named = group.members.find(
					(member) =>
						member.bot === target ||
						nameIn(group, member.bot).toLowerCase() === target.trim().toLowerCase(),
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
					passedWords(nameIn(group, turn.from), emailOf(actor.by), turn.note, quoted),
					actor,
					told,
					// the turn that sends is the pass itself, now taken: no second line for it
					{ kind: "pass", fromBot: turn.from, state: "taken", picked: false },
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
