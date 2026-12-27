import type { File as StoredFile } from "@kira/board/Files"
import type { OutsideWhy } from "@kira/board/Bots"
import type { ViaRun } from "@kira/board/Values"
import type { Message as Stored, Replies } from "@kira/board/Messages"
import { PageWay } from "@kira/board/Messages"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { HeldFiles } from "../MessageFiles.ts"
import { Showing } from "./Finding.ts"

/** A message as the Thread read gives it: whether its words are from outside, and its files, come with it. */
export type Message = Stored & {
	readonly outside?: boolean
	readonly outsideWhy?: OutsideWhy | null
	readonly outsideRead?: string | null
	/** The automation run that posted it, or null. */
	readonly run?: ViaRun | null
	readonly files?: ReadonlyArray<StoredFile>
	/** It is pinned to its channel now. */
	readonly pinned?: boolean
	/** Who pinned it: an address or a bot's id. */
	readonly pinnedBy?: string | undefined
	/** In a channel, whose replies are read apart: what its thread holds, or null for none. */
	readonly replies?: Replies | null
	/** The Code sessions asked for in it. */
	readonly sessions?: ReadonlyArray<string>
	readonly emoji?: ReadonlyArray<{
		readonly emoji: string
		readonly members: ReadonlyArray<string>
	}>
}

// What a thread's screen parts say: the panel answers them, a message's drawing sends them.
export const ThreadMessage = UiSchema.TaggedEnum({
	Sent: {
		box: Schema.String,
		text: Schema.String,
		request: Schema.String,
		/** the message's own name, the same for every send of the same words after one that got no answer */
		id: Schema.optional(Schema.String),
		files: Schema.Array(Schema.String),
		/** the composer's mode: "agent" also tells the session the reply is under */
		mode: Schema.NullOr(Schema.String),
		/** from a channel's own composer: a new message, whatever thread is open beside it */
		top: Schema.optional(Schema.Boolean),
	},
	/** the letters after an "@" or "#" in a box here, by the box's key; null once none are typed */
	Named: { box: Schema.String, query: Schema.NullOr(Schema.String) },
	/** the session a reply was also for heard it, or why not */
	Told: { error: Schema.NullOr(Schema.String) },
	/** the composer's files now, and the browser's `File`s for any just added */
	Attached: {
		box: Schema.String,
		ids: Schema.Array(Schema.String),
		added: HeldFiles,
	},
	Posted: { box: Schema.String, request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** a posted picture's thumbnail: the viewer opens on it, by its place among the message's pictures */
	OpenedPicture: { message: Schema.String, index: Schema.Int },
	/** Left or Right in the viewer, or its buttons: another of the message's pictures */
	MovedPicture: { index: Schema.Int },
	/** Escape or a press outside the viewer */
	ClosedPicture: {},
	ClickedReply: { id: Schema.String },
	ChangedThread: {},
	CanceledReply: {},
	/** Escape on the page while a thread is open beside its channel, and nothing in it took the key */
	PressedLeaveThread: {},
	/** the open thread was read: a channel not showing its message goes to it */
	ReadThread: { first: Schema.NullOr(Schema.String) },
	/** the reader neared an end of what a channel shows: the page after it, that way */
	NearedEnd: { way: PageWay },
	/** Jump to latest, where the newest messages are not here */
	AskedLatest: {},
	/** in a channel: the view came to its last message, or its reader scrolled back from it */
	Followed: { following: Schema.Boolean },
	SawNewest: {},
	ClickedEdit: { id: Schema.String, body: Schema.String },
	/** ↑ in an empty box: edit the last message I said there, at the top or in the thread open */
	PressedEditLast: { parent: Schema.NullOr(Schema.String) },
	TypedEdit: { body: Schema.String, caret: Schema.NullOr(Schema.Int) },
	MovedEditCaret: { caret: Schema.NullOr(Schema.Int) },
	/** Down or Up in what an "@" or "#" offers in the edit box: the one lit moves by this much */
	MovedEditName: { by: Schema.Int },
	/** Enter, Tab or a press on one of them: it goes in where the mark was typed */
	PickedEditName: { index: Schema.Int },
	/** Escape: the names are put away until more is typed */
	DismissedEditNames: {},
	CanceledEdit: {},
	SavedEdit: { id: Schema.String, was: Schema.String },
	ClickedRetract: { id: Schema.String, archived: Schema.Boolean },
	/** Start a session, from a message's More: Code's start with its words */
	PickedStartSession: { id: Schema.String },
	/** Mark unread from here, from a channel message's More */
	PickedUnseen: { id: Schema.String },
	/** Pin to channel, or Unpin, from a message's More */
	PickedPin: { id: Schema.String, on: Schema.Boolean },
	/** Copy link, from a message's More: an address that lands on it */
	PickedCopyLink: { id: Schema.String },
	/** the link was copied, or the clipboard refused */
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	Edited: { reason: Schema.NullOr(Schema.String) },
	/** what came of a Retract or Restore, once the thread is read again */
	Retracted: { reason: Schema.NullOr(Schema.String), deleted: Schema.NullOr(Schema.String) },
	/** Undo on the notice of a message deleted here: it is brought back */
	UndoneDelete: { id: Schema.String },
	/** the write of a message's rewritten words has its answer: kept, or why not */
	SavedWords: { reason: Schema.NullOr(Schema.String) },
	/** the emoji picker under one message opened or closed */
	ToggledPicker: { id: Schema.String, open: Schema.Boolean },
	PickedEmoji: { id: Schema.String, emoji: Schema.String, on: Schema.Boolean },
	/** a doc's comment thread settled, or opened again */
	ClickedResolve: { id: Schema.String, resolved: Schema.Boolean },
	ToggledResolved: {},
	/** the thread's reply box is ticked to send to the channel too, or not */
	ToggledAlso: { box: Schema.String, on: Schema.Boolean },
	/** which threads to show: those open, those settled, or all */
	PickedShowing: { showing: Showing },
	/** typed in the search over them */
	TypedSought: { words: Schema.String },
	/** the button over a record's thread: the conversations before these */
	AskedEarlier: {},
	/** the button over the first of the caller's lines: those before them */
	AskedEarlierLines: {},
	/** the address opens the page at a message, or at none */
	Landed: { message: Schema.NullOr(Schema.String) },
	CanceledSpot: {},
	ClickedQuote: { id: Schema.String },
	PressedLine: { line: Schema.String, action: Schema.String },
	/** a press on the message list's own empty space: the caret goes back to the box */
	PressedListSpace: {},
	/** the workspace says a message here was saved: the thread is read again once no reading is on its way */
	Nudged: {},
	/** nudged since the last reading, and nothing is being read: read it again now */
	RereadDue: {},
})
export type ThreadMessage = typeof ThreadMessage.Type
