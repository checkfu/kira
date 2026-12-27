import { Backups } from "./BotBackups.ts"
import { BotEngine } from "./BotEngine.ts"
import { BotId, ClientName, cannotRun } from "./Bots.ts"
import { SiteChange, Sites } from "./BotSites.ts"
import { ToolSwitch, ToolsOff } from "./BotTools.ts"
import { MachineFolderChange, MachineFolders } from "./MachineFolders.ts"
import { BotMode } from "./Outward.ts"
import type { Bot } from "./Bots.ts"
import { SentFiles } from "./SentWith.ts"
import type { KeptWith } from "./SentWith.ts"
import { SkillIds } from "./Skills.ts"
import { CodeEffort, SpendLimit } from "./SpendLimits.ts"
import { Email } from "./Values.ts"
import { Effect, Schema } from "effect"

export const BOT_INSTRUCTIONS_MOST = 8000

export const BOT_MESSAGE_MOST = 16_000

export const Instructions = Schema.String.check(Schema.isMaxLength(BOT_INSTRUCTIONS_MOST))

/** One emoji, or a short mark: what the bot looks like in a list. */
export const Mark = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))

/** The faces a bot is given, by the mark each is kept as: one of each shape, each in its own color. */
export const LOOKS = [
	"blob-orange",
	"drop-blue",
	"square-green",
	"cloud-purple",
	"hexagon-teal",
	"triangle-brown",
	"pill-pink",
	"circle-amber",
] as const

/** A text a bot was told to do, who wrote it (a member, or the bot itself) and when. */
export const BotVersion = Schema.Struct({
	/** which it is, counted from the one it was made with: 1 */
	number: Schema.Int,
	text: Schema.String,
	by: Schema.String,
	at: Schema.Int,
	/**
	 * There when somebody other than its person wrote it, since that person last put the bot on a machine
	 * of theirs and read what it is told: what they are to read before they put it on one again.
	 */
	byAnother: Schema.optionalKey(Schema.Literal(true)),
})
export type BotVersion = typeof BotVersion.Type

/** The most versions one list of them holds. */
export const BOT_VERSIONS_SHOWN = 50

/** A model id, as the host lists them. */
export const Model = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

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
	/** None: the model's own. */
	effort: Schema.optional(Schema.NullOr(CodeEffort)),
	/** Whether it may change things in kira: left out, it may. Off, it only reads and posts messages. */
	mayWrite: Schema.optional(Schema.Boolean),
})

export type NewHostedBot = typeof NewHostedBot.Type

/** Who may use a bot beside its person: every member, the ones its person chose, or nobody. */
export const Sharing = Schema.Union([
	Schema.TaggedStruct("Everyone", {}),
	Schema.TaggedStruct("People", { people: Schema.Array(Email).check(Schema.isMinLength(1)) }),
	Schema.TaggedStruct("Mine", {}),
])

export type Sharing = typeof Sharing.Type

/** What a member may change about their bot. Each field left out stays as it is. */
export const HostedBotChanges = Schema.Struct({
	name: Schema.optional(ClientName),
	emoji: Schema.optional(Mark),
	instructions: Schema.optional(Instructions),
	model: Schema.optional(Schema.NullOr(Model)),
	/** Whether teammates may copy it as a template. */
	offered: Schema.optional(Schema.Boolean),
	/** Who may chat with it, each in chats of their own, it acting for them. */
	sharing: Schema.optional(Sharing),
	/** The same from a page before `sharing`: true for everyone, false for nobody else. */
	shared: Schema.optional(Schema.Boolean),
	/** What it is for, in a line, as the list of shared bots says it. */
	purpose: Schema.optional(Schema.String.check(Schema.isMaxLength(PURPOSE_MOST))),
	/** The draft shown with Publish or Discard. Older pages omit it and must read again. */
	wasDraft: Schema.optional(Instructions),
	/** A shared bot's draft of what it should do becomes what it does: teammates get it whole. */
	publish: Schema.optional(Schema.Boolean),
	/** A shared bot's draft is let go of. */
	discard: Schema.optional(Schema.Boolean),
	/** The most it may spend in a month, in millionths of a dollar; null for no limit. */
	limit: Schema.optional(Schema.NullOr(SpendLimit)),
	/** How hard it thinks; null for the model's own. */
	effort: Schema.optional(Schema.NullOr(CodeEffort)),
	/** The models it goes over to when its own gives out, in the order they are tried. */
	backups: Schema.optional(Backups),
	/** How much it does without asking. */
	mode: Schema.optional(BotMode),
	/** The web, a browser and its computer, each turned on or off; one not named stays as it is. */
	tools: Schema.optional(Schema.Array(ToolSwitch)),
	/** Websites it may read, asks about or never reads; one not named stays as it is. */
	sites: Schema.optional(Schema.Array(SiteChange)),
	/** Whether it may make pictures, which the workspace's own key pays for: off until its person says. */
	pictures: Schema.optional(Schema.Boolean),
	/** Whether it may ask to make, change and retire its person's other bots. */
	mayManage: Schema.optional(Schema.Boolean),
	/** What runs its person's conversations with it: a tool on a machine of theirs; null for the service. */
	engine: Schema.optional(Schema.NullOr(BotEngine)),
	/** A folder on a machine of its person's that it may work in, given, changed or taken away. */
	machineFolder: Schema.optional(MachineFolderChange),
})

export type HostedBotChanges = typeof HostedBotChanges.Type

/** What a bot may change of itself. */
export type BotSelf = Pick<HostedBotChanges, "name" | "emoji" | "model" | "effort" | "backups">

/** What a bot may change of another of its person's, on their yes. */
export type BotSiblingChange = Pick<HostedBotChanges, "name" | "emoji" | "model" | "instructions">

/**
 * How a bot stands on the host: waiting to be made there, ready, or refused (with why). A bot
 * whose instructions changed since the host last heard them is ready and `behind` until it hears.
 */
export const HostedState = Schema.Literals(["making", "ready", "failed"])

export type HostedState = typeof HostedState.Type

/**
 * A bot's stay in kira. Live: it is here. Retired: its person ended its access and can give it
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
	/** Whether its person shares it, with everyone or with some: each chats with it in chats of their own. */
	shared: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** To its person alone, whom they chose to share it with: none where it is everyone's or only theirs. */
	people: Schema.Array(Email).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** What it is for, in a line: what a list of shared bots says of it. */
	purpose: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	/**
	 * What a shared bot is to be told, once published: edits to a shared bot's instructions wait here,
	 * so teammates never get half an edit. Null when there is none.
	 */
	draft: Schema.NullOr(Instructions).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** When its host was found not to know it any more, and kira made it there again; null if never. */
	remadeAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** How hard it thinks; null for the model's own. */
	effort: Schema.NullOr(CodeEffort).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The models it goes over to when its own gives out. */
	backups: Backups.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** How much it does without asking, as its person chose. */
	mode: BotMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("free"))),
	/** What its person turned off, of the web, a browser and its computer. */
	toolsOff: ToolsOff.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** Which websites it may read, asks about or never reads (BotSites.ts). */
	sites: Sites.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** Whether its person lets it make pictures (BotPictures.ts). */
	pictures: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Whether it may ask to make, change and retire its person's other bots (BotSiblings.ts). */
	mayManage: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** The tool on a machine of its person's that runs their conversations with it; null for the service. */
	engine: Schema.NullOr(BotEngine).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The folders on its person's own machines it may work in (MachineFolders.ts): none for a teammate. */
	machineFolders: MachineFolders.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** That a program its person gave it has no tool until they confirm them: theirs alone to read. */
	programsWait: Schema.optionalKey(Schema.Literal(true)),
	/** The skills it has, by id (Skills.ts). */
	skills: SkillIds.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})

export type HostedBot = typeof HostedBot.Type

/** Who may use a bot, as its person's own copy of it says. */
export const sharingOf = (bot: Pick<HostedBot, "shared" | "people">): Sharing => {
	if (!bot.shared) {
		return { _tag: "Mine" }
	}
	return bot.people.length === 0 ? { _tag: "Everyone" } : { _tag: "People", people: bot.people }
}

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

/** What a refusal calls a bot: the bot reads it, and so does the person who said yes too late. */
export const botCalled = (
	hosted: { readonly get: (id: string) => Pick<HostedBot, "name"> | undefined },
	id: string,
): string => hosted.get(id)?.name ?? "This bot"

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
	/** Whether its vault holds, or is about to hold, a secret its commands are sent with. */
	readonly secrets: boolean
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
	/** the conversation it is a side question of: it knows what was said there, and that never knows of it */
	asideOf: Schema.optional(ChatId),
	/** the files sent ahead of it, which its first message goes with */
	attached: Schema.optional(SentFiles),
})

export type NewBotChat = typeof NewBotChat.Type

/** The most chats a person's list of all their bots' chats holds, but for older ones that wait for them. */
export const CHATS_LISTED = 300

/** The same of their chats with one bot. */
export const CHATS_OF_BOT_LISTED = 200

/** What a chat's agent was made with that the host cannot change in a conversation under way. */
const ChatChange = Schema.Literals(["skills", "model", "effort"])

export type ChatChange = typeof ChatChange.Type

/** What a bot held on the host when it was told: each skill as the host keeps it, and its model. */
const Applied = Schema.Struct({
	skills: Schema.Array(Schema.String),
	model: Schema.String,
	/** how hard it thinks; absent for the model's own */
	effort: Schema.optional(CodeEffort),
	/** its name, as its agent held it or its conversation was last told it; absent before this was kept */
	name: Schema.optional(Schema.String),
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
	effort: CodeEffort | null = null,
	name?: string,
): string =>
	Schema.encodeSync(AppliedText)({
		skills: skills.toSorted(),
		model: model ?? "",
		...(effort === null ? {} : { effort }),
		...(name === undefined ? {} : { name }),
		instructions,
	})

export const readApplied = Schema.decodeUnknownOption(AppliedText)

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
		...(made.value.effort === now.value.effort ? [] : ["effort" as const]),
	]
}

/** How a chat's bot stands, as last seen: working on a turn, waiting for its person, or done. */
export const ChatStanding = Schema.Literals(["working", "waiting", "idle"])

export type ChatStanding = typeof ChatStanding.Type

/**
 * What a chat needs of its person: an `answer`, given in the chat alone (its host holds a question,
 * or the bot asked for a secret or offered an app), or a `yes` to a command kira holds, which the
 * inbox has a row of its own for.
 */
export const ChatNeeds = Schema.Literals(["answer", "yes"])

/** A teammate's key the server has to make on the host: whose, and the bot's name and door. */
export const KeyWanted = Schema.Struct({
	bot: BotId,
	person: Email,
	/**
	 * This key row's own life, as the host is told it: new each time a key is asked for again
	 * after the last one went (its row and its time), and nothing of the person's address.
	 */
	life: Schema.String,
	/** the vault their last key was in, kept while they were off the bot; null for a first key */
	vault: Schema.NullOr(Schema.String),
	name: Schema.String,
	door: Schema.NullOr(Schema.String),
})

export type KeyWanted = typeof KeyWanted.Type

/** Whether a begun chat's key is there, is still to be made, or went for good with its vault. */
export type ChatKey = "Ready" | "Making" | "Gone"

/** Where a chat on its person's machine runs: the names of the machine and of the tool there. */
const BotPlace = Schema.Struct({
	machine: Schema.String,
	tool: Schema.String,
	/** it began there and is over: it is read, and not written to. Absent from a server from before this was told */
	over: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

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
	 * What it needs of its person before its bot can go on, though its turn is over; null for
	 * nothing. Absent from a server from before this was read.
	 */
	needs: Schema.optional(Schema.NullOr(ChatNeeds)),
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
	/** The conversation it is a side question of; null for any other. */
	asideOf: Schema.NullOr(ChatId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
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
	/** The connected app that started it for its person; null where nobody but they or kira did. */
	askedBy: Schema.optional(Schema.NullOr(Schema.String)),
	/**
	 * What its person began it with, while it has not begun: no feed tells of it yet. Null once it has,
	 * and where kira wrote the words. Absent from a server from before this was told.
	 */
	first: Schema.optional(Schema.NullOr(Schema.String)),
	/** Where it runs, on a machine of its person's; null, or absent, for the agent service. */
	place: Schema.optional(Schema.NullOr(BotPlace)),
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})

export type BotChat = typeof BotChat.Type

/** What a person may change of a chat of theirs, one field at a time: its name, and whether it is put away. */
export const BotChatField = Schema.Literals(["title", "archived", "main"])

export type BotChatField = typeof BotChatField.Type

/**
 * Where a chat is, each state its own variant, read off its columns here and nowhere else:
 * it waits for its run; the host could not start it, and why in its words; or it has its run and
 * its bot is at work, waits for its person, or rests (it finished a turn, or nothing has said yet).
 * One whose turn is over and that needs its person waits, as one its host holds does.
 */
export type ChatLife =
	| { readonly _tag: "Starting" }
	| { readonly _tag: "NotStarted"; readonly why: string }
	| { readonly _tag: "Working"; readonly run: string }
	| { readonly _tag: "Waiting"; readonly run: string }
	| { readonly _tag: "Resting"; readonly run: string }

export const chatLifeOf = (
	chat: Pick<BotChat, "run" | "failure" | "standing" | "needs">,
): ChatLife => {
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
			return { _tag: (chat.needs ?? null) === null ? "Resting" : "Waiting", run: chat.run }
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

export const HeldFileInput = Schema.Struct({
	chat: ChatId,
	file: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
	path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
})

/** A chat waiting for its run, with what starting one needs. */
/** A chat whose bot is at work as far as kira knows, with the run to ask the host about. */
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
	/** its person does no work here now, or can no longer use the bot, or it is not here: its turn is stopped */
	readonly over: boolean
	/** its person archived it, or began their conversation anew: its turn is stopped */
	readonly putAway: boolean
}

/** A note told with a message: the whole of a short one, a part of a long one. */
export const Recalled = Schema.Struct({
	path: Schema.String,
	shared: Schema.Boolean,
	text: Schema.String,
	/** when the note was last saved, which says whether what was told is what it says now */
	saved: Schema.Int,
})
export type Recalled = typeof Recalled.Type

/**
 * What a conversation's first request to the agent service carried, beside its first message. The
 * service makes one session for one conversation and refuses a second request that carries anything
 * else, so each later try carries this and not what the bot keeps or knows by then.
 */
export const ChatStart = Schema.Struct({
	agent: Schema.String,
	vault: Schema.String,
	title: Schema.String,
	folder: Schema.NullOr(Schema.String),
	files: Schema.Array(Schema.Struct({ file: Schema.String, path: Schema.String })),
	recalled: Schema.Array(Recalled),
	/** a teammate's conversation, or one somebody else woke: the door its session holds alone, how its bot asks and what that goes without */
	teammate: Schema.NullOr(
		Schema.Struct({
			door: Schema.String,
			mode: BotMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("free"))),
			toolsOff: ToolsOff.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
			/** what its bot is told in place of what its agent is, which is its person's. None in one asked for before this was */
			system: Schema.optional(Schema.String),
			/** whether each page it reads is held, for its list of websites to answer */
			pagesHeld: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		}),
	),
	/** which credential on the service signs in each of its bot's apps */
	signIns: Schema.Array(
		Schema.Struct({ mcp_server_name: Schema.String, credential_id: Schema.String }),
	).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the model it runs on in place of its bot's; null for its bot's */
	model: Schema.NullOr(Model).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type ChatStart = typeof ChatStart.Type

const ChatStartText = Schema.fromJsonString(ChatStart)
export const startText = Schema.encodeSync(ChatStartText)
/** One kept by a release that wrote it otherwise reads as none: it is asked for anew. */
export const startIn = Schema.decodeUnknownOption(ChatStartText)

export interface UnstartedChat {
	/** what it was asked for with before, when no answer to that settled it; null when it is to be asked for anew */
	readonly starting: ChatStart | null
	readonly chat: BotChat
	/** what its person gave it before it started, to place in its session */
	readonly files: ReadonlyArray<HeldFile>
	readonly first: string
	/** what goes with its first message: that kira wrote it, or what kira tells the bot before it */
	readonly sentWith: KeptWith | null
	readonly agent: string
	readonly vault: string
	readonly model: string | null
	/** the model asked for this chat alone, by the automation it is for; null for its bot's */
	readonly ownModel: string | null
	readonly mode: BotMode
	readonly toolsOff: ToolsOff
	/** whether its bot has a list of websites, so each page it reads is held for that to answer */
	readonly pagesHeld: boolean
	/** a teammate's chat on a bot that is not theirs: it holds none of its owner's connections */
	readonly teammate: boolean
	/** one of its person's that somebody else woke: it has none of what is theirs alone */
	readonly bare: boolean
	/** where the bot's door is, as the screens knew when it was made */
	readonly door: string | null
	/** the session of the conversation it is a side question of, which it is made from; null for any other */
	readonly from: string | null
}

/** How long a side question stays among a person's conversations once nothing more is said in it. */
export const ASIDE_KEPT_MS = 7 * 24 * 60 * 60 * 1000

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

/** A file that is not text a bot keeps for a person, as the agent service holds it. */
export const KeptOnHost = Schema.Struct({
	/** as the bot named it, under its folder of files to keep */
	path: Schema.String,
	file: Schema.String,
	size: Schema.Int,
	at: Schema.Int,
})
export type KeptOnHost = typeof KeptOnHost.Type

/** How a person hears a bot's answers read aloud, on whatever device they are at. */
export const BotVoice = Schema.Struct({
	bot: BotId,
	/** the device's name for a voice; null for the device's own choice, as on one without it */
	voice: Schema.NullOr(Schema.String.check(Schema.isMaxLength(300))),
	/** how many times as fast as the voice speaks by itself */
	speed: Schema.Finite.check(Schema.isBetween({ minimum: 0.5, maximum: 2 })),
	/** each answer is read as it is finished, with its conversation open */
	aloud: Schema.Boolean,
})
export type BotVoice = typeof BotVoice.Type
