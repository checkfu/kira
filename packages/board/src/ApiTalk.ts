import { Asked } from "./Approvals.ts"
import {
	Channel,
	ChannelField,
	ChannelListed,
	NewChannel,
	NewDirect,
	ThreadMine,
} from "./Channels.ts"
import { OutsideWhy } from "./Bots.ts"
import { EmojiMark } from "./Emoji.ts"
import { File } from "./Files.ts"
import {
	Edge,
	HomeType,
	ImportedMessage,
	Message,
	MessageField,
	NewMessage,
	PageFrom,
	PageWay,
	ProjectThread,
	Replies,
} from "./Messages.ts"
import { Preferences, PreferencesChange } from "./Preferences.ts"
import { Inbox, NoticeState, NotifyChange, NotifySettings, SubjectType } from "./Notices.ts"
import { PinnedMessage } from "./Pins.ts"
import { Refused } from "./Refused.ts"
import { Value } from "./Sql.ts"
import { Change, Id, ViaRun } from "./Values.ts"
import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Gated, Key } from "./ApiShared.ts"

/**
 * A key a command took after pages were already sending it: a page from before a deploy sends
 * none, and the handler then keys that one send itself, so it runs as it did then, once for
 * each send.
 */
const KeyTakenLater = Schema.optional(Key)

/** The files on the messages of a channel or a direct conversation, newest first. Whoever may read it. */
export class ChannelFiles extends Rpc.make("ChannelFiles", {
	payload: { id: Id },
	success: Schema.Array(File),
	error: Refused,
}) {}

/**
 * Moves the caller's read position in a channel back to just before a message, so it and what
 * came after read as new again. Personal state: no history. Answers how many are new to them.
 */
export class ChannelUnseen extends Rpc.make("ChannelUnseen", {
	payload: { id: Id, message: Id },
	success: Schema.Struct({ unread: Schema.Int }),
	error: Refused,
}) {}

/** The messages pinned in a channel or direct conversation, the newest pin first. Whoever may read it. */
export class ChannelPins extends Rpc.make("ChannelPins", {
	payload: { id: Id },
	success: Schema.Array(PinnedMessage),
	error: Refused,
}) {}

/** Pins a message to its channel, or takes its pin off. Anyone in the channel; it is undone like any change. */
export class PinSet extends Rpc.make("PinSet", {
	payload: { message: Id, on: Schema.Boolean, key: Key },
	/** whether the message is pinned now */
	success: Schema.Struct({ pinned: Schema.Boolean }),
	error: Refused,
}) {}

/** The channels, by name, each with how much is new to the caller. */
export class Channels extends Rpc.make("Channels", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(ChannelListed),
	error: Refused,
}) {}

/** The projects whose thread holds a message, latest talk first: what Chat lists beside the channels. */
export class ProjectThreads extends Rpc.make("ProjectThreads", {
	success: Schema.Array(ProjectThread),
	error: Refused,
}) {}

/** A channel, with its history. What is said in it is its `Thread`. */
export class ChannelGet extends Rpc.make("ChannelGet", {
	payload: { id: Id },
	success: Schema.Struct({ channel: Channel, history: Schema.Array(Change) }),
	error: Refused,
}) {}

/**
 * Starts a direct conversation with the people named, or opens the one they have: one for each
 * set of people, fixed when it starts. A person's alone; only its members read it.
 */
export class DirectStart extends Rpc.make("DirectStart", {
	payload: { direct: NewDirect, key: Key },
	success: Channel,
	error: Refused,
}) {}

/** Makes a channel. A person's alone. */
export class ChannelCreate extends Rpc.make("ChannelCreate", {
	payload: { channel: NewChannel, key: Key },
	success: Channel,
	error: Refused,
}) {}

/**
 * From before every channel was open: refused, with words that say every channel is open to
 * everyone; one asked for as private is never made open in its stead. Kept so a page or an agent
 * from before is answered. A person's alone.
 */
export class PrivateChannelCreate extends Rpc.make("PrivateChannelCreate", {
	payload: { channel: NewChannel, key: Key },
	success: Channel,
	error: Refused,
}) {}

/**
 * From before every channel was open: refused, with words that say channels are open to everyone
 * (a direct conversation's people are fixed). Kept so a page or an agent from before is answered.
 */
export class ChannelMemberAdd extends Rpc.make("ChannelMemberAdd", {
	payload: { id: Id, person: Schema.String, key: KeyTakenLater },
	success: Channel,
	error: Refused,
}) {}

/**
 * From before every channel was open: refused, with words that say channels are open to everyone
 * (a direct conversation keeps its people). Kept so a page or an agent from before is answered.
 */
export class ChannelLeave extends Rpc.make("ChannelLeave", {
	payload: { id: Id, key: KeyTakenLater },
	success: Schema.Void,
	error: Refused,
}) {}

/** Renames or describes a channel, or archives or restores it. A person's alone. */
export class ChannelEdit extends Rpc.make("ChannelEdit", {
	payload: { id: Id, field: ChannelField, was: Value, to: Value, key: Key },
	success: Channel,
	error: Refused,
}) {}

/** Mutes a channel for the caller, or stops: muted, it tells them only of a mention. Personal state. */
export class ChannelMute extends Rpc.make("ChannelMute", {
	payload: { id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/** The live channels that name a project: what its page lists beside its own thread. */
export class ProjectChannels extends Rpc.make("ProjectChannels", {
	payload: { project: Id },
	success: Schema.Array(Channel),
	error: Refused,
}) {}

/** The channel threads the caller follows, latest talk first, each with what is new to them. */
export class ThreadsMine extends Rpc.make("ThreadsMine", {
	success: Schema.Array(ThreadMine),
	error: Refused,
}) {}

/** The caller has seen a channel thread's replies up to now. Personal state: no history. */
export class ThreadReplySeen extends Rpc.make("ThreadReplySeen", {
	payload: { top: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Erases an archived channel and everything said in it. A person's alone. */
export class ChannelPurge extends Rpc.make("ChannelPurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** The caller's inbox: their notices, newest first, and how many are unread. */
/** How the caller hears of things. */
export class NotificationsGet extends Rpc.make("NotificationsGet", {
	success: NotifySettings,
	error: Refused,
}) {}

/** Changes how the caller hears of things. A person's own. */
export class NotificationsSet extends Rpc.make("NotificationsSet", {
	payload: NotifyChange.fields,
	success: NotifySettings,
	error: Refused,
}) {}

/** How the app is for the caller, on every device: the keys they changed, the colors they picked. */
export class PreferencesGet extends Rpc.make("PreferencesGet", {
	success: Preferences,
	error: Refused,
}) {}

/** Changes how the app is for the caller. A person's own. */
export class PreferencesSet extends Rpc.make("PreferencesSet", {
	payload: PreferencesChange.fields,
	success: Preferences,
	error: Refused,
}) {}

export class InboxRead extends Rpc.make("InboxRead", {
	success: Inbox,
	error: Refused,
}) {}

/** Marks one of the caller's notices read, unread or done. Personal state: no history. */
export class NoticeMark extends Rpc.make("NoticeMark", {
	// `until`: when it wakes, if it is put to sleep now; null wakes it; none leaves it as it is
	payload: {
		id: Schema.Int,
		state: NoticeState,
		until: Schema.optional(Schema.NullOr(Schema.Int)),
	},
	success: Schema.Void,
	error: Refused,
}) {}

/** Whether the caller follows an issue's or project's thread. */
export class Following extends Rpc.make("Following", {
	payload: { type: SubjectType, id: Id },
	success: Schema.Boolean,
	error: Refused,
}) {}

/**
 * The caller has seen a thread or a channel up to now: what is there is no
 * longer new to them. Personal state: no history, and it never moves back.
 */
export class ThreadSeen extends Rpc.make("ThreadSeen", {
	payload: { type: SubjectType, id: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Follows a thread for the caller, or stops. Personal state: no history. */
export class FollowSet extends Rpc.make("FollowSet", {
	payload: { type: SubjectType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/** A message as a thread shows it: with everything it carries. */
const MessageShown = Schema.Struct({
	...Message.fields,
	/** Its words were written by a bot its person doesn't trust. */
	outside: Schema.Boolean,
	/** Why its words are marked as from outside, when they are. An older server leaves it out: null. */
	outsideWhy: Schema.NullOr(OutsideWhy).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** What its bot's session read that day that marked it ("KIR-806"), when that is why. */
	outsideRead: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** The automation run that posted it; null for one no run posted. An older server leaves it out: null. */
	run: Schema.NullOr(ViaRun).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The files it carries; their bytes are at /api/files/:id. */
	files: Schema.Array(File),
	/** The emoji on it, each with the members who put it there. */
	emoji: Schema.Array(Schema.Struct({ emoji: EmojiMark, members: Schema.Array(Schema.String) })),
	/** The Code sessions asked for in it, oldest first: what came of the asking. */
	sessions: Schema.Array(Id),
	/** It is pinned to its channel now. */
	pinned: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Who pinned it: the address of the person or the id of the bot; left out when it is not pinned. */
	pinnedBy: Schema.optional(Schema.String),
})

/** An issue's or project's thread, oldest first. */
export class Thread extends Rpc.make("Thread", {
	payload: { homeType: HomeType, home: Id },
	success: Schema.Array(MessageShown),
	error: Refused,
}) {}

/**
 * One page of the thread of anything but a channel: the conversations spoken in last, whole, their
 * messages oldest first. `next` asks for the page before it. The newest page also has every open
 * comment of a doc, and the conversation the message `named` is in. `Thread` is the same whole, for
 * pages from before this was.
 */
export class ThreadPage extends Rpc.make("ThreadPage", {
	payload: {
		homeType: HomeType,
		home: Id,
		before: Schema.optional(Edge),
		named: Schema.optional(Id),
	},
	success: Schema.Struct({ messages: Schema.Array(MessageShown), next: Schema.NullOr(Edge) }),
	error: Refused,
}) {}

/**
 * One page of a channel's messages, going out from where reading starts: older ones newest first,
 * newer ones oldest first. Replies are left out, and each message says what its thread holds. A
 * start at a message that is not in the channel reads from the newest. Whoever may read it.
 */
export class ChannelPage extends Rpc.make("ChannelPage", {
	payload: {
		id: Id,
		from: PageFrom,
		way: PageWay,
		/** where the page before this one ended; left out for the first */
		after: Schema.optional(Edge),
	},
	success: Schema.Struct({
		messages: Schema.Array(
			Schema.Struct({ ...MessageShown.fields, replies: Schema.NullOr(Replies) }),
		),
		/** where the next page this way begins, or null when there is none */
		next: Schema.NullOr(Edge),
	}),
	error: Refused,
}) {}

/**
 * The thread a message of a channel is in: its first message, then every reply, oldest first. Empty
 * when the channel has no such message. Whoever may read the channel.
 */
export class ChannelThread extends Rpc.make("ChannelThread", {
	payload: { id: Id, message: Id },
	success: Schema.Array(MessageShown),
	error: Refused,
}) {}

/**
 * Brings in a message from elsewhere, with its author (a member or a
 * contact) and its time. The id comes from the source, so a second run adds
 * nothing. Nobody is told. People only.
 */
export class MessageImport extends Rpc.make("MessageImport", {
	payload: { message: ImportedMessage, key: Key },
	success: Schema.Struct({ message: Message, added: Schema.Boolean }),
	error: Refused,
}) {}

/** Puts the caller's emoji on a message, or takes it off. A person's own. */
export class EmojiSet extends Rpc.make("EmojiSet", {
	payload: { message: Id, emoji: EmojiMark, on: Schema.Boolean },
	error: Refused,
}) {}

/**
 * One standing message, with who wrote it and where in words: what a
 * screen needs to start something from it. A retracted or purged message is
 * not found.
 */
export class MessageGet extends Rpc.make("MessageGet", {
	payload: { id: Id },
	success: Schema.Struct({ message: Message, asked: Schema.NullOr(Asked) }),
	error: Refused,
}) {}

export class MessagePost extends Rpc.make("MessagePost", {
	payload: { message: NewMessage, key: Key },
	success: Message,
	error: Refused,
}) {}

export class MessageEdit extends Rpc.make("MessageEdit", {
	payload: { id: Id, field: MessageField, was: Value, to: Value, key: Key },
	success: Message,
	error: Refused,
}) {}

/** Channels, messages, threads and the inbox. */
export const TalkCalls = RpcGroup.make(
	Channels,
	ProjectThreads,
	ChannelGet,
	ChannelCreate,
	PrivateChannelCreate,
	ChannelMemberAdd,
	ChannelLeave,
	DirectStart,
	ChannelEdit,
	ChannelPurge,
	ChannelMute,
	ProjectChannels,
	ThreadsMine,
	ThreadReplySeen,
	ChannelFiles,
	ChannelPins,
	PinSet,
	ChannelUnseen,
	InboxRead,
	NotificationsGet,
	NotificationsSet,
	PreferencesGet,
	PreferencesSet,
	NoticeMark,
	Following,
	FollowSet,
	ThreadSeen,
	Thread,
	ThreadPage,
	ChannelPage,
	ChannelThread,
	MessageImport,
	EmojiSet,
	MessageGet,
	MessagePost,
	MessageEdit,
).middleware(Gated)
