import { lookingOf, lookingSource } from "./Looking.ts"
import { nowOf, nowSource } from "./Now.ts"
import { CloseButton } from "./CloseButton.ts"
import { archivedWords } from "./ArchivedBanner.ts"
import { keptAs } from "./Drafts.ts"
import { docsNamed, issuesNamed, OFFERED_FIRST, thingsNamed } from "./Naming.ts"
import {
	Editing,
	editingOf,
	movedIn,
	namingOf,
	offeredTo,
	putAway,
	takenIn,
} from "./thread/EditNaming.ts"

import { HomeType, PageFrom, SETTLED_IN, Spot } from "@kira/board/Messages"
import { ThreadMessage } from "./thread/Messages.ts"
import type { Message } from "./thread/Messages.ts"
import type { PageWay } from "@kira/board/Messages"
import { asksFor, channelRead, Left, leftOf, threadOf } from "./thread/ChannelRead.ts"
import { CLOSED, pictureViewer, picturesOf, viewingField } from "./thread/PictureViewer.ts"
import { SHOWINGS, Showing, threadsShown } from "./thread/Finding.ts"
import { EditBox, messageView, namedIn, writerOf } from "./thread/MessageView.ts"
import type { Shown } from "./thread/MessageView.ts"
import * as stylex from "@stylexjs/stylex"
import { Context, Effect, Option, Queue, Schema, Stream } from "effect"
import { Command, Component, Mount, Router, Subscription, UiSchema } from "effect/ui"
import { MarkUnseen } from "./Chat.ts"
import { CopyText, linkCopied } from "./Clipboard.ts"
import { AppRoute, atMessage, messageAnchor, messageAt, messageLinkPath } from "./routes.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { deletedToast } from "./thread/DeletedToast.ts"
import { lostWordsToast } from "./LostWords.ts"
import { touch } from "./ui/uicontext/components/Touch.ts"
import { Html, HtmlCommand } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { mentionablesOf, storedMentions } from "./Mentions.ts"
import {
	actorsOf,
	Bots,
	BotNames,
	CONTACTS_A_READ,
	Contacts,
	Docs,
	Issues,
	Projects,
	EditMessage,
	SetEmoji,
	SetPin,
	GetMe,
	People,
	PostMessage,
	keyPrefixes,
	RereadThread,
	ReadingChannels,
	Thread,
	ChannelPages,
	ChannelThreadOf,
	nameOf,
	settledAs,
	TeamCodeSessions,
} from "./Kira.ts"
import { failedRead } from "./NotLoaded.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { SendCode } from "./CodeSend.ts"
import { Presence } from "./PulseLine.ts"
import { STEER, STEER_MODES, steerableOf } from "./thread/Steer.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { ago, dayHeading, sameDay } from "./Dates.ts"
import {
	ConversationViewport,
	ConversationViewportEvents,
} from "./ui/uicontext/components/ConversationViewport.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { StreamLine, streamLine } from "./StreamLines.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, typography } from "./ui/uicontext/components/tokens.stylex.ts"
import { markedName } from "./ChannelMark.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { isElement } from "./ui/uicontext/components/Nodes.ts"
import { PRESS_CONTROLS } from "./ui/uicontext/components/PressControls.ts"
import { READ_BACK } from "./Archiving.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sendOutcome } from "./bots/Send.ts"
import { filesFor, HeldFiles, withoutSent } from "./MessageFiles.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// An issue's or project's thread: what people and bots said about it. Replies go one level deep.
// Who wrote a message can edit its words or retract it; a retracted message keeps its place, and
// its writer can bring it back.

const styles = stylex.create({
	// a container its messages measure: their actions float only where the thread has the room
	thread: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		fontSize: font.base,
		containerType: "inline-size",
		containerName: "thread",
	},
	head: { margin: 0, fontSize: font.base, fontWeight: 500 },
	// a channel's conversation takes the page's height: it scrolls, the dock under it stays
	chat: { flexGrow: 1, minHeight: 0, gap: 0, flexDirection: "row" },
	chatMain: { flexGrow: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" },
	// on a narrow page the open thread takes the whole width; the channel is a press of Close away
	chatMainCovered: { display: { default: "flex", "@container thread (max-width: 720px)": "none" } },
	threadRow: {
		display: "inline-flex",
		alignItems: "center",
		alignSelf: "flex-start",
		gap: 8,
		marginBlockStart: -4,
		marginInlineStart: 22,
		paddingBlock: 4,
		paddingInline: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: "transparent",
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		font: "inherit",
		// secondary to the message above it: the size of the time beside a name, never its words
		fontSize: font.base,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	threadRowOpen: { backgroundColor: color.selected, borderColor: color.line },
	repliers: { display: "inline-flex", gap: 2 },
	replyCount: { color: color.accent, fontWeight: 500 },
	replyAt: { color: color.muted },
	pane: {
		display: "flex",
		flexDirection: "column",
		flexShrink: 0,
		minHeight: 0,
		inlineSize: { default: 380, "@container thread (max-width: 720px)": "100%" },
		marginInlineStart: { default: 16, "@container thread (max-width: 720px)": 0 },
		paddingInlineStart: { default: 16, "@container thread (max-width: 720px)": 0 },
		borderInlineStartWidth: { default: 1, "@container thread (max-width: 720px)": 0 },
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	paneHead: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		paddingBlockEnd: 8,
	},
	paneTitle: { margin: 0, fontSize: font.base, fontWeight: 600 },
	paneBody: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		paddingBlockEnd: 12,
	},
	paneDock: { flexShrink: 0, paddingBlockStart: 8 },
	// the open thread alone, the inbox's panel around it: the whole width, no rule beside it
	paneAlone: {
		flexGrow: 1,
		inlineSize: "100%",
		marginInlineStart: 0,
		// each side by name: the pane's own start padding, none on a phone, would win over both at once
		paddingInlineStart: 16,
		paddingInlineEnd: 16,
		paddingBlockStart: 12,
		borderInlineStartWidth: 0,
	},
	paneCount: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		fontSize: font.prose,
		color: color.muted,
		"::after": {
			content: "''",
			flexGrow: 1,
			borderBlockStartWidth: 1,
			borderBlockStartStyle: "solid",
			borderBlockStartColor: color.line,
		},
	},
	chatViewport: { flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "column" },
	// more of the channel on its way, or not read: said at the end it is missing from
	left: { display: "flex", justifyContent: "center", minBlockSize: 28 },
	chatList: { display: "flex", flexDirection: "column", gap: 12, paddingBlock: 12 },
	// where a day begins in a channel
	day: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		marginBlock: 4,
		fontSize: font.meta,
		fontWeight: 500,
		color: color.muted,
	},
	dayRule: { flexGrow: 1, blockSize: 1, backgroundColor: color.line },
	dayName: { flexShrink: 0 },
	// over a channel message that is a reply sent to the channel too: what it answers
	repliedTo: {
		alignSelf: "flex-start",
		fontSize: font.meta,
		color: color.accent,
		backgroundColor: "transparent",
		borderWidth: 0,
		padding: 0,
		cursor: "pointer",
	},
	// under a reply in its thread that went to the channel too
	alsoNote: { fontSize: font.meta, color: color.muted, paddingInline: 12 },
	// the line over what is new to the reader: the day line's shape, in the colour that calls
	newLine: { color: color.danger },
	newRule: { backgroundColor: color.danger },
	chatDock: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		flexShrink: 0,
		paddingBlockStart: 8,
	},
	finding: { display: "flex", flexDirection: "column", gap: 8 },
	headRow: { display: "flex", alignItems: "baseline" },
	/** a record's whole stream, set apart from what is above it */
	stream: {
		marginBlockStart: 4,
		paddingBlockStart: 28,
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	streamHead: { marginBlockEnd: 4, fontSize: font.prose, fontWeight: 600 },
	/** under a record, a comment and its replies are one card, with a row to reply inside it */
	card: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		paddingBlockStart: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		overflow: "hidden",
	},
	cardBody: { display: "flex", flexDirection: "column", gap: 12, paddingInline: 12 },
	replyRow: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		inlineSize: "100%",
		boxSizing: "border-box",
		minBlockSize: 44,
		paddingBlock: 0,
		paddingInline: 12,
		borderWidth: 0,
		borderBlockStartWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		font: "inherit",
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	count: { color: color.muted, fontWeight: 400, marginInlineStart: 8 },
	nobody: { margin: 0, color: color.muted, textAlign: "center" },
	// a channel's first page while nobody has written: the kit's compact empty state, drawn here
	// because its title is words only and this one ends with the channel's marked name
	opening: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		flexGrow: 1,
		gap: space.xs,
		paddingBlock: space.xxl,
		paddingInline: space.xxl,
		textAlign: "center",
	},
	openingTitle: {
		margin: 0,
		fontFamily: typography.controlFamily,
		fontSize: typography.controlSize,
		fontWeight: typography.controlWeight,
		lineHeight: typography.controlLineHeight,
		letterSpacing: typography.controlTracking,
		color: color.fg,
	},
	openingHint: {
		margin: 0,
		maxWidth: "48ch",
		fontFamily: typography.bodyFamily,
		fontSize: typography.bodySize,
		lineHeight: typography.bodyLineHeight,
		color: color.muted,
	},
	replying: { display: "flex", gap: 8, alignItems: "center", color: color.muted },
	/** the words of the doc a comment is about, above it */
	quote: {
		display: "block",
		font: "inherit",
		textAlign: "start",
		color: color.muted,
		backgroundColor: "transparent",
		borderWidth: 0,
		borderInlineStartWidth: 2,
		borderStyle: "solid",
		borderColor: color.line,
		paddingBlock: 2,
		paddingInline: 8,
		cursor: "pointer",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		maxWidth: "100%",
	},
	quoteOpen: { borderColor: color.accent, color: color.fg },
	quotePending: { cursor: "default", flexGrow: 1, minWidth: 0 },
	goneMark: { fontStyle: "italic" },
})

/** How far, in CSS pixels, a press may move before it is a drag (to select words), not a press. */
export const DRAG_FROM = 4

/** What the listener reads off a press in the message list as it ends. */
interface ListPress {
	/** the press's `pointerType`: "mouse", "pen" or "touch" */
	readonly pointer: string
	/** it ended on a control (PRESS_CONTROLS) or inside one */
	readonly onControl: boolean
	/** words are selected on the page: it chose them to copy */
	readonly selected: boolean
	/** how far it moved between going down and coming up */
	readonly moved: number
}

/**
 * Whether a press in the message list gives the caret to the box: anywhere in the list, words or
 * blank, that is not a control, ended with no drag and no words selected. A finger's never does
 * (the keyboard would cover the list).
 */
export const pressGivesCaret = (press: ListPress): boolean =>
	press.pointer !== "touch" && !press.onControl && !press.selected && press.moved < DRAG_FROM

/**
 * A press of a mouse or a pen in the message list that gives the caret back to the box
 * (`pressGivesCaret`), so the next keys are a message, not the page's keys. Read on click, once
 * the press has ended and any words it chose are selected: the list scrolls and can be focused, so
 * the press first focuses it, and the box then takes the caret from it. Tab still reaches the list
 * and its keys still scroll it.
 */
export const PressedListSpace = Mount.makeStream(
	"ThreadPanel.PressedListSpace",
	{},
	(node: HTMLElement) =>
		Stream.callback<void>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					// where the press went down, and with what: a click carries neither everywhere
					let from = { x: 0, y: 0, pointer: "mouse" }
					const down = (event: PointerEvent) => {
						from = { x: event.clientX, y: event.clientY, pointer: event.pointerType }
					}
					const click = (event: MouseEvent) => {
						const target = event.target
						if (
							event.button === 0 &&
							isElement(target) &&
							pressGivesCaret({
								pointer: from.pointer,
								onControl: target.closest(PRESS_CONTROLS) !== null,
								selected: node.ownerDocument.getSelection()?.isCollapsed === false,
								moved: Math.hypot(event.clientX - from.x, event.clientY - from.y),
							})
						) {
							Queue.offerUnsafe(queue, undefined)
						}
					}
					node.addEventListener("pointerdown", down)
					node.addEventListener("click", click)
					return () => {
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("click", click)
					}
				}),
				(stop) => Effect.sync(stop),
			),
		),
)

const linkedMessage = Stream.unwrap(Effect.map(Router.Router, (router) => router.changes)).pipe(
	Stream.map(({ hash }) => messageAt(hash)),
)

/** A canvas mounts its thread only when its comments are open. */
export const onCommentLink = <M>(home: string, open: (id: string) => M) =>
	Subscription.make("comment-link", home, () =>
		linkedMessage.pipe(
			Stream.filter((id): id is string => id !== null),
			Stream.map(open),
		),
	)

/**
 * When the composer takes the caret, in view: each time `asked` changes (a quote to comment on, the
 * page's bar) and each time a press in the list gives it back (`again`).
 */
const revealOf = (asked: string | undefined, again: number) =>
	asked === undefined && again === 0 ? {} : { reveal: `${asked ?? ""}|${again}` }

/** A channel's first page while nobody has written in it: what this is, ending with the channel's marked name, and who reads it. */
const opening = <M>(
	h: Html.H<M>,
	given: {
		readonly title: string
		readonly channel?: { readonly title: string } | undefined
		readonly hint: string
	},
) =>
	h.div
		.attrs(sx(styles.opening))
		.children(
			h.p
				.attrs(sx(styles.openingTitle))
				.children(given.title, given.channel !== undefined && [" ", markedName(h, given.channel)]),
			h.p.attrs(sx(styles.openingHint)).children(given.hint),
		)

/** Dated things in time order, oldest first: messages and lines as one stream. */
interface Dated<A> {
	readonly at: number
	readonly view: () => ReadonlyArray<A>
}
/** How soon after a person's last message their next one reads as part of it. */
const FOLLOWS_WITHIN = 5 * 60_000

const byTime = <A, B>(
	said: ReadonlyArray<Dated<A>>,
	lines: ReadonlyArray<Dated<B>>,
): ReadonlyArray<A | B> =>
	[...said, ...lines]
		.toSorted((a, b) => a.at - b.at)
		.flatMap((each): ReadonlyArray<A | B> => each.view())

/** What the page hears from a doc's comments. */
const ThreadEvents = UiSchema.TaggedEnum({
	/** a message went: the words a new comment was about are used up */
	Posted: {},
	/** the person no longer wants to comment on the words they chose */
	CanceledSpot: {},
	/** a comment's quoted words were pressed: show them in the text */
	OpenedSpot: { id: Schema.String },
	/** one of the caller's lines had an action pressed */
	PressedLine: { line: Schema.String, action: Schema.String },
	/** in a channel: its newest message is in view, said every few seconds while it is */
	SawNewest: {},
	/** the reader wants the lines before the caller's first */
	AskedEarlierLines: {},
})

/** How often a channel says its newest message is in view: what marks it seen (ChatPage.ts). */
const SEEN_EVERY = "3 seconds"

/**
 * The message the panel is sending, one state at a time: none; one on its way, with the session
 * it is also for and its words when its person chose to tell its agent; one the board refused,
 * with why; or one that is in the thread. What is to be told exists only while the message is on
 * its way: it is told once the message is posted, and dropped if it is refused.
 */
const Send = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Pending", {
		request: Schema.String,
		files: Schema.Array(Schema.String),
		/** it answers in a thread: that thread goes to it, and the channel beside it stays put */
		reply: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		telling: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
	}),
	Schema.TaggedStruct("Refused", { request: Schema.String, reason: Schema.String }),
	Schema.TaggedStruct("Accepted", { request: Schema.String }),
])
const Box = Schema.Struct({ send: Send, held: HeldFiles, also: Schema.Boolean })
type Box = typeof Box.Type
const EMPTY_BOX: Box = { send: { _tag: "Idle" }, held: [], also: false }

const told = Command.match({
	onSuccess: () => ThreadMessage.Told({ error: null }),
	onFailure: (error: string) => ThreadMessage.Told({ error }),
})
const settle = (box: string, request: string) =>
	settledAs((reason) => ThreadMessage.Posted({ box, request, reason }))
const edited = settledAs((reason) => ThreadMessage.Edited({ reason }))
/** What came of a Retract (`deleted` names the message, to say so) or of a Restore (null). */
const retracted = (deleted: string | null) =>
	settledAs((reason) => ThreadMessage.Retracted({ reason, deleted }))
const wordsSaved = settledAs((reason) => ThreadMessage.SavedWords({ reason }))

/** The letters after an "@" or "#" being typed here: in the box a message is rewritten in, else in a composer. */
const queryIn = (model: {
	readonly editing: Editing | null
	readonly naming: { readonly query: string } | null
}): string | null => (namingOf(model.editing) ?? model.naming)?.query ?? null

/** The thread a message of it opens: the address may name a reply, and its thread is the one. */
const openedBy = <M extends { readonly id: string; readonly parent: string | null }>(
	messages: ReadonlyArray<M>,
	id: string | null,
): M | undefined => {
	const at = id === null ? undefined : messages.find((m) => m.id === id)
	return at === undefined || at.parent === null ? at : messages.find((m) => m.id === at.parent)
}

/** Whether a panel lists a channel's messages: not beside the inbox, where one thread alone shows. */
const listsChannel = (props: {
	readonly homeType: HomeType
	readonly place?: "page" | "inbox" | undefined
	readonly thread?: string | null | undefined
}) => props.homeType === "channel" && !(props.place === "inbox" && props.thread !== undefined)

/** In a channel, a message of the thread open beside it: the address's, or the one Reply was pressed on. */
const openIn = (
	props: { readonly homeType: HomeType; readonly thread?: string | null | undefined },
	replyTo: string | null,
): string | null =>
	props.homeType !== "channel" ? null : props.thread === undefined ? replyTo : props.thread

/** Every message a panel holds: a record's thread, or a channel's pages with its open thread. */
const saidHere = (
	homeType: HomeType,
	listed: ReadonlyArray<Message>,
	queries: {
		readonly thread: Parameters<typeof threadOf>[0]
		readonly opened: AsyncResult.AsyncResult<ReadonlyArray<Message>, unknown>
	},
): ReadonlyArray<Message> => {
	if (homeType !== "channel") {
		return threadOf(queries.thread)
	}
	const held = new Set(listed.map((m) => m.id))
	const opened = Option.getOrElse(stillOpen(queries.opened), () => [])
	return [...listed, ...opened.filter((m) => !held.has(m.id))]
}

/** The unread pill's words; `more` where the channel goes on past the messages read. */
const newMessages = (count: number, more: boolean) =>
	`${count}${more ? "+" : ""} new ${count === 1 && !more ? "message" : "messages"}`

/** What an archived thread's home is called: a direct conversation is not "a channel". */
/**
 * A thread's box: the name it is heard by and the words it shows, one from the other, so the two
 * never part. A reply's box shows the short "Reply…" beside its quote, and is named in full.
 */
interface BoxWords {
	readonly name: string
	readonly shown: string
}

const boxWords = (replying: boolean, to: string | undefined, homeType: HomeType): BoxWords => {
	if (replying) {
		return { name: "Write a reply", shown: "Reply…" }
	}
	const name =
		to !== undefined
			? `Message ${to}`
			: homeType === "channel"
				? "Message the channel"
				: "Leave a comment"
	return { name, shown: `${name}…` }
}

const archivedWhat = (props: { readonly homeType: HomeType; readonly to?: string | undefined }) =>
	props.homeType === "channel" && props.to !== undefined ? "conversation" : props.homeType

const ThreadPanelShown = Html.component({
	name: "ThreadPanel",
	// the shell's clock: this screen says how long ago things were
	reads: { looking: lookingSource, now: nowSource },
	props: Schema.Struct({
		homeType: HomeType,
		home: Schema.String,
		archived: Schema.Boolean,
		/** a thread only replies go into: a channel mirrored from outside, where its bridge starts every thread */
		repliesOnly: Schema.optional(Schema.Boolean),
		/** a direct conversation: who else is in it, by name, whom the composer writes to */
		to: Schema.optional(Schema.String),
		/**
		 * a channel only its people read: a direct conversation. Its messages
		 * do not offer a Code session, which the whole workspace reads (the server refuses one too).
		 */
		membersOnly: Schema.optional(Schema.Boolean),
		/** a channel's: what its first page says while nobody has written: what this is, and who reads it */
		opening: Schema.optional(
			Schema.Struct({
				title: Schema.String,
				/** the channel its first line ends with, drawn with its mark, "#" */
				channel: Schema.optional(Schema.Struct({ title: Schema.String })),
				hint: Schema.String,
			}),
		),
		/**
		 * a channel's: where the reader had last looked when they opened it. A line marks the first
		 * message someone else wrote after it, the view opens there, and a pill leads back to it.
		 */
		since: Schema.optional(Schema.NullOr(Schema.Int)),
		/** a channel's: where its pages start as it opens, its newest message when left out (`startOf`) */
		start: Schema.optional(PageFrom),
		/** in a doc: the words chosen in the text, which the next new comment will be about */
		spot: Schema.optional(Schema.NullOr(Spot)),
		/** in a doc: the comments whose quoted words are no longer in the text */
		gone: Schema.optional(Schema.Array(Schema.String)),
		/** in a doc: the comments whose block is still there and no longer says their words */
		changed: Schema.optional(Schema.Array(Schema.String)),
		/** in a doc: the open comments in the order their places come in the text */
		order: Schema.optional(Schema.Array(Schema.String)),
		/** in a design: a search over the comments, and which of them show: open, settled or all */
		finds: Schema.optional(Schema.Boolean),
		/** in a design: presses on open comments pinned to the canvas */
		pinPresses: Schema.optional(Schema.Int),
		/** in a doc: the comment whose words are shown in the text now */
		open: Schema.optional(Schema.NullOr(Schema.String)),
		/**
		 * How many times the reader asked to write here from elsewhere on the page (a doc's Comments
		 * button). Each time, the field takes the cursor and comes into view.
		 */
		asked: Schema.optional(Schema.Int),
		/** other dated lines of the record, drawn among the messages by their time */
		lines: Schema.optional(Schema.Array(StreamLine)),
		/** what is left of those lines before the first given */
		earlierLines: Schema.optional(Left),
		/**
		 * in a channel whose address holds the thread opened beside it: a message of that thread.
		 * Left out, the panel keeps what Reply was pressed on itself.
		 */
		thread: Schema.optional(Schema.NullOr(Schema.String)),
		/** what the stream is called, in place of "Thread" */
		heading: Schema.optional(Schema.String),
		/**
		 * Where the panel is drawn. "page" (the default): a page of its own. "inbox": beside the inbox,
		 * whose keys are the reader's: no field takes the caret on its own, and in a channel with a
		 * `thread` given, only that thread shows, to read and answer, the inbox's panel its frame.
		 */
		place: Schema.optional(Schema.Literals(["page", "inbox"])),
	}),
	model: Schema.Struct({
		replyTo: Schema.NullOr(Schema.String),
		/** the message being rewritten, its words as typed */
		editing: Schema.NullOr(Editing),
		/** A channel and its open reply each number their own files and send independently. */
		boxes: Schema.Record(Schema.String, Box),
		/** why the last thing asked did not happen, or what a posted reply's telling came to */
		error: Schema.NullOr(Schema.String),
		/** the message whose emoji picker is open */
		picking: Schema.NullOr(Schema.String),
		/**
		 * the message whose Retract or Restore is on its way, until the thread is read again: another
		 * press on it is not sent, against what the page showed before the first was taken
		 */
		retracting: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** null follows a message link until the reader picks a filter */
		showing: Schema.NullOr(Showing).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** with `finds`: the words looked for in them */
		sought: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		/** how many messages the reader has sent here this visit: each one, the view follows */
		sends: Schema.Int,
		/** the same for the replies sent to a channel's open thread: that thread follows, not the channel */
		replies: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/** how many times a press in the message list gave the caret back to the box */
		refocused: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/** what is being named in one of the boxes here: which box, and the letters after its mark */
		naming: Schema.NullOr(Schema.Struct({ box: Schema.String, query: Schema.String })).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** in a channel: where its pages start, going out from there both ways */
		from: PageFrom.pipe(Schema.withDecodingDefaultKey(Effect.succeed({ _tag: "Newest" as const }))),
		/** in a channel: the view is at the last message it has, until its reader scrolls back */
		following: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** someone saved a message here since the thread was last asked for again */
		nudged: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** in a channel: the open thread its list was last brought to, so each is gone to once */
		placed: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** under a record: the message the address opens the page at */
		landed: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the posted picture open in the viewer, if any */
		viewing: viewingField,
	}),
	message: ThreadMessage,
	events: ThreadEvents,
	queries: {
		thread: {
			query: Thread,
			// a channel is read by its pages instead
			args: ({ model, props }) =>
				props.homeType === "channel"
					? undefined
					: {
							homeType: props.homeType,
							home: props.home,
							...(model.landed === null ? {} : { named: model.landed }),
						},
		},
		// a channel's messages out from where the visit starts, both ways. A new start shows none of
		// the old one's: its two ways would not meet
		older: {
			query: ChannelPages,
			args: ({ model, props }) =>
				listsChannel(props)
					? { id: props.home, from: model.from, way: "older" as const }
					: undefined,
			dropPrevious: true,
		},
		newer: {
			query: ChannelPages,
			args: ({ model, props }) =>
				listsChannel(props) && model.from._tag !== "Newest"
					? { id: props.home, from: model.from, way: "newer" as const }
					: undefined,
			dropPrevious: true,
		},
		// the thread open beside a channel: the message it begins with, and its replies
		opened: {
			query: ChannelThreadOf,
			args: ({ model, props }) => {
				const message = openIn(props, model.replyTo)
				return message === null ? undefined : { id: props.home, message }
			},
			dropPrevious: true,
			onChange: (result) =>
				Option.match(stillOpen(result), {
					onNone: () => undefined,
					onSome: (said) => ThreadMessage.ReadThread({ first: said[0]?.id ?? null }),
				}),
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// everyone's bots, by name: a message can name someone else's
		named: { query: BotNames, args: () => ({}) },
		// the people outside the team, by name: who wrote what an import brought in
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
		// what an "@" or "#" in a box here names
		mentioned: {
			query: Issues,
			args: ({ model }) => issuesNamed(queryIn(model)),
			debounce: "150 millis",
		},
		docs: { query: Docs, args: ({ model }) => docsNamed(queryIn(model)) },
		projects: {
			query: Projects,
			args: ({ model }) => (queryIn(model) === null ? undefined : {}),
		},
		// the sessions started here: a reply may also tell its person's own
		sessions: { query: TeamCodeSessions, args: () => ({}) },
	},
}).make({
	init: ($) => ({
		from: $.props.start ?? { _tag: "Newest" as const },
		following: false,
		nudged: false,
		placed: $.props.thread ?? null,
		replyTo: null,
		editing: null,
		boxes: {},
		error: null,
		picking: null,
		retracting: null,
		showing: null,
		sought: "",
		sends: 0,
		replies: 0,
		refocused: 0,
		viewing: CLOSED,
		naming: null,
		landed: null,
	}),
	onPropsChange: (props, before) =>
		props.thread !== before.thread
			? ThreadMessage.ChangedThread()
			: (props.pinPresses ?? 0) > 0 && props.pinPresses !== before.pinPresses
				? ThreadMessage.PressedCommentPin()
				: undefined,
	subscriptions: ($) => {
		const home = $.props.home
		const read = channelRead($.model.from, $.queries.older, $.queries.newer)
		const editing = $.model.editing
		const asked: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>> = [
			$.queries.thread,
			$.queries.older,
			$.queries.newer,
			$.queries.opened,
		]
		const reading =
			asked.some((each) => AsyncResult.isWaiting(each)) ||
			(read.settled && (read.older === "Loading" || read.newer === "Loading"))
		// a link to a message older than what is read at first: its conversation is asked for too
		const landing =
			$.props.homeType !== "channel" &&
			Subscription.make("landed", home, () =>
				linkedMessage.pipe(
					// A pin opened this panel after the current address. Follow only later links.
					Stream.drop(($.props.pinPresses ?? 0) > 0 ? 1 : 0),
					Stream.map((message) => ThreadMessage.Landed({ message })),
				),
			)
		return $.props.archived
			? [landing]
			: [
					landing,
					editing !== null &&
						saidHere($.props.homeType, read.messages, $.queries).some(
							(m) => m.id === editing.id && m.archived,
						) &&
						Subscription.make("edit-retracted", editing.id, (id) =>
							Stream.succeed(ThreadMessage.EditRetracted({ id })),
						),
					// on a channel's or a project's page this page sits on its thread, so the workspace
					// nudges it when anyone saves a message there; a doc's page already sits on the doc
					($.props.homeType === "channel" || $.props.homeType === "project") &&
						Subscription.make("thread-here", home, () =>
							Stream.unwrap(
								Effect.map(Effect.service(Presence), (presence) => presence.on(home)),
							).pipe(Stream.drain),
						),
					$.props.homeType === "channel" &&
						reading &&
						Subscription.direct<null, ThreadMessage, ReadingChannels>(
							"channel-reading",
							home,
							null,
							(context, controls) => {
								const readers = Context.get(context, ReadingChannels)
								const nudge = () => controls.emit(ThreadMessage.Nudged())
								readers.add(nudge)
								return () => {
									readers.delete(nudge)
								}
							},
						),
					// read the thread again at once, not at the pulse's paced reading of everything
					Subscription.make("thread-nudged", home, () =>
						Stream.unwrap(
							Effect.map(Effect.service(Presence), (presence) => presence.nudges(home)),
						).pipe(Stream.map(() => ThreadMessage.Nudged())),
					),
					// but never over a reading on its way, which would begin again. SEEN: messages came in
					// faster than a busy machine read the channel, and it stayed blank until they stopped
					$.model.nudged &&
						!reading &&
						Subscription.make("reread-due", home, () => Stream.succeed(ThreadMessage.RereadDue())),
					// SEEN: an open channel was marked seen whatever was in view. What came in below a
					// reader who had scrolled back, or before anything was drawn, was never new to them
					listsChannel($.props) &&
						$.model.following &&
						read.settled &&
						read.newer === "End" &&
						Subscription.make("saw-newest", home, () =>
							Stream.tick(SEEN_EVERY).pipe(Stream.map(() => ThreadMessage.SawNewest())),
						),
					// Escape leaves the thread open beside the channel, from its reply box too; an Escape
					// something took first (an edit given up, a list of names shut, a menu) never comes here
					typeof $.props.thread === "string" &&
						pageKeys([
							{ key: "Escape", message: ThreadMessage.PressedLeaveThread(), whileTyping: true },
						]),
				]
	},
	update: ($, message) => {
		const read = channelRead($.model.from, $.queries.older, $.queries.newer)
		const messages = saidHere($.props.homeType, read.messages, $.queries)
		const shown = (id: string) => messages.find((m) => m.id === id)
		const edit = (said: Pick<Message, "id" | "body">) =>
			$.evolve({
				editing: {
					...editingOf(said, namedIn($.queries), $.props.homeType === "channel"),
					channelRow:
						$.model.from._tag === "Newest"
							? read.messages.find((m) => m.id === said.id)
							: undefined,
				},
				error: null,
			})
		const editedWords = (editing: Editing) =>
			storedMentions(
				editing.body.trim(),
				mentionablesOf(namedIn($.queries), $.props.homeType === "channel"),
			)
		const boxOf = (box: string) => $.model.boxes[box] ?? EMPTY_BOX
		const boxesWith = (box: string, change: Partial<Box>) => ({
			...$.model.boxes,
			[box]: { ...boxOf(box), ...change },
		})
		const leaveReply = () => {
			const boxes: Record<string, Box> = {}
			for (const [key, box] of Object.entries($.model.boxes)) {
				if (key === `thread:${$.props.home}`) {
					boxes[key] = box
				} else if (box.send._tag === "Pending") {
					// The post has the files. Keep only its receipt and any instruction for the agent.
					boxes[key] = { ...EMPTY_BOX, send: { ...box.send, files: [] } }
				}
			}
			return boxes
		}
		// a message deleted or brought back: not sent again while the first press is on its way
		const retract = (id: string, archived: boolean) =>
			shown(id) === undefined || $.model.retracting === id
				? $.model
				: $.evolve({ error: null, retracting: id }).run(
						EditMessage.make({
							id,
							homeType: $.props.homeType,
							home: $.props.home,
							field: "archived",
							was: archived,
							to: !archived,
						}).pipe(retracted(archived ? null : id), Command.afterRefetch(READ_BACK)),
					)
		return ThreadMessage.match(message, {
			Sent: ({ box, text: words, request, id, files, mode, top }) => {
				// a channel's own composer starts a thread; the open thread's composer replies in it
				const parent =
					top === true
						? null
						: $.props.thread === undefined
							? $.model.replyTo
							: (openedBy(messages, $.props.thread)?.id ?? null)
				const uploads = filesFor(boxOf(box).held, files)
				if (uploads === null) {
					const reason = "A file is no longer available. Remove it and attach it again."
					return $.evolve({ boxes: boxesWith(box, { send: { _tag: "Refused", request, reason } }) })
				}
				// told only to the reader's own session under the message replied to, checked again here
				const tell =
					mode !== STEER || parent === null || words.trim() === ""
						? undefined
						: steerableOf(
								shown(parent)?.sessions ?? [],
								Option.getOrElse(stillOpen($.queries.sessions), () => []),
								Option.getOrUndefined(stillOpen($.queries.me))?.email,
							)
				return words.trim() === "" && uploads.length === 0
					? $.model
					: $.evolve({
							error: null,
							boxes: boxesWith(box, {
								send: {
									_tag: "Pending",
									request,
									files,
									reply: parent !== null,
									telling: tell === undefined ? null : { id: tell.id, text: words.trim() },
								},
							}),
						}).run(
							PostMessage.make({
								message: {
									homeType: $.props.homeType,
									home: $.props.home,
									body: words.trim(),
									parent,
									// a reply in a channel's thread, with its box ticked, goes to the channel too
									...(parent !== null && $.props.homeType === "channel" && boxOf(box).also
										? { alsoInChannel: true }
										: {}),
									// a new comment is about the words chosen; a reply is about its thread
									...(parent === null && $.props.spot !== undefined && $.props.spot !== null
										? { spot: $.props.spot }
										: {}),
								},
								uploads,
								// sent again after no answer, it is the one message
								...(id === undefined ? {} : { once: id }),
							}).pipe(settle(box, request)),
						)
			},
			Attached: ({ box, ids, added }) => {
				const held = withoutSent(
					boxOf(box).held,
					added.map(({ id }) => id),
				)
				return $.evolve({
					boxes: boxesWith(box, {
						held: [...held, ...added].filter((one) => ids.includes(one.id)),
					}),
				})
			},
			Posted: ({ box, request, reason }) => {
				const { send, held } = boxOf(box)
				if (send._tag !== "Pending" || send.request !== request) {
					return $.model
				}
				if (reason !== null) {
					return $.evolve({ boxes: boxesWith(box, { send: { _tag: "Refused", request, reason } }) })
				}
				// the reply is in the thread: now its words go to the session too
				const { telling } = send
				const inThread = $.props.homeType === "channel" && send.reply
				const posted = $.evolve({
					boxes: boxesWith(box, {
						send: { _tag: "Accepted", request },
						held: withoutSent(held, send.files),
						also: false,
					}),
					// what was just said is the newest: a channel read from its middle goes there. A reply
					// is in its thread, and leaves the channel where its reader has it
					from: (from) => (inThread || read.newer === "End" ? from : { _tag: "Newest" }),
					// in a channel the open thread stays open beside it; elsewhere the reply is done
					replyTo: $.props.homeType === "channel" ? $.model.replyTo : null,
					sends: (sends) => (inThread ? sends : sends + 1),
					replies: (replies) => (inThread ? replies + 1 : replies),
				}).emit(ThreadEvents.Posted())
				return telling === null
					? posted
					: posted.run(SendCode.make({ id: telling.id, text: telling.text }).pipe(told))
			},
			Told: ({ error }) =>
				$.evolve({
					error:
						error === null
							? null
							: `The reply is in the thread, but the agent didn't get it: ${error}`,
				}),
			ClickedResolve: ({ id, resolved }) =>
				$.evolve({ error: null }).run(
					EditMessage.make({
						id,
						homeType: $.props.homeType,
						home: $.props.home,
						field: "resolved",
						was: !resolved,
						to: resolved,
					}).pipe(edited),
				),
			ToggledAlso: ({ box, on }) => $.evolve({ boxes: boxesWith(box, { also: on }) }),
			PickedShowing: ({ showing }) => $.evolve({ showing }),
			PressedCommentPin: () => $.evolve({ landed: null, showing: "open", sought: "" }),
			TypedSought: ({ words }) => $.evolve({ sought: words }),
			AskedEarlier: () =>
				asksFor(leftOf($.queries.thread)) ? $.set($.model).loadMore("thread") : $.model,
			AskedEarlierLines: () => $.emit(ThreadEvents.AskedEarlierLines()),
			Landed: ({ message: landed }) =>
				$.model.landed === landed
					? $.model
					: $.evolve(landed === null ? { landed } : { landed, showing: null, sought: "" }),
			CanceledSpot: () => $.evolve({}).emit(ThreadEvents.CanceledSpot()),
			ClickedQuote: ({ id }) => $.evolve({}).emit(ThreadEvents.OpenedSpot({ id })),
			PressedLine: ({ line, action }) => $.emit(ThreadEvents.PressedLine({ line, action })),
			Nudged: () => $.evolve({ nudged: true }),
			RereadDue: () =>
				$.evolve({ nudged: false }).run(
					RereadThread.make({ homeType: $.props.homeType, home: $.props.home }),
				),
			// where the address holds the open thread, opening and closing one is a move to another
			ClickedReply: ({ id }) =>
				$.props.thread === undefined
					? $.evolve({ replyTo: id, boxes: id === $.model.replyTo ? $.model.boxes : leaveReply() })
					: $.evolve({}).run(
							Router.push(
								AppRoute,
								AppRoute.Channel({ params: { id: $.props.home }, search: { thread: id } }),
							).pipe(Command.asNoop),
						),
			ChangedThread: () => $.evolve({ boxes: leaveReply() }),
			// opened from outside the list (a link to an old message): the list is read around it. One
			// opened from the list, or already gone to, leaves the list where the reader has it
			ReadThread: ({ first }) => {
				const thread = openIn($.props, $.model.replyTo)
				return thread === $.model.placed
					? $.model
					: first === null || read.messages.some((m) => m.id === first)
						? $.evolve({ placed: thread })
						: $.evolve({ placed: thread, from: { _tag: "At", message: first } })
			},
			NearedEnd: ({ way }) => (asksFor(read[way]) ? $.set($.model).loadMore(way) : $.model),
			AskedLatest: () => $.evolve({ from: { _tag: "Newest" } }),
			// back at the newest, the older pages read in above are let go: every nudge and every pulse
			// reads each page held again, one after another. Scrolling up reads them in again
			Followed: ({ following }) =>
				following && $.model.from._tag === "Newest" && read.pages > 1
					? $.evolve({ following }).reset("older")
					: $.evolve({ following }),
			SawNewest: () => $.emit(ThreadEvents.SawNewest()),
			// the emoji picker, a light popup, shuts on this same Escape: the thread stays
			PressedLeaveThread: () =>
				$.model.picking !== null
					? $.model
					: $.evolve({}).run(
							Router.push(
								AppRoute,
								AppRoute.Channel({ params: { id: $.props.home }, search: {} }),
							).pipe(Command.asNoop),
						),
			CanceledReply: () =>
				$.props.thread === undefined
					? $.evolve({ replyTo: null, boxes: leaveReply() })
					: $.evolve({}).run(
							Router.push(
								AppRoute,
								AppRoute.Channel({ params: { id: $.props.home }, search: {} }),
							).pipe(Command.asNoop),
						),
			PickedUnseen: ({ id }) =>
				$.evolve({ error: null }).run(
					MarkUnseen.make({ channel: $.props.home, message: id }).pipe(edited),
				),
			PickedPin: ({ id, on }) =>
				$.evolve({ error: null }).run(
					SetPin.make({ message: id, channel: $.props.home, on }).pipe(edited),
				),
			PickedCopyLink: ({ id }) =>
				$.evolve({}).run(
					$.props.homeType === "channel"
						? CopyText.make({
								text: messageLinkPath("channel", $.props.home, id, ""),
								here: true,
								title: linkCopied("the message"),
							})
						: // elsewhere the page it is read on, at its anchor
							CopyText.make({
								text: "",
								atHash: atMessage(id),
								title: linkCopied("the message"),
							}),
				),
			CopySettled: ({ title, copied }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({ id: "copy:message", title, variant: copied ? "success" : "danger" }),
				),
			PickedStartSession: ({ id }) =>
				$.evolve({}).run(
					Router.push(AppRoute, AppRoute.CodeFromMessage({ params: { message: id } })).pipe(
						Command.asNoop,
					),
				),
			ClickedEdit: edit,
			// not while the box takes nothing, or there is only the open thread's
			PressedListSpace: () =>
				$.props.archived || $.props.repliesOnly === true
					? $.model
					: $.evolve({ refocused: (refocused) => refocused + 1 }),
			PressedEditLast: ({ parent }) => {
				const me = Option.getOrUndefined(stillOpen($.queries.me))?.email
				// what I last said may be past what a channel read from its middle holds
				if (parent === null && read.newer !== "End") {
					return $.model
				}
				// In the merged list a reply also sent to the channel can precede older replies.
				const held =
					$.props.homeType !== "channel"
						? messages
						: parent === null
							? read.messages
							: Option.getOrUndefined(stillOpen($.queries.opened))
				const last = held?.findLast(
					(m) => m.parent === parent && m.by === me && m.author === me && !m.archived,
				)
				return last === undefined ? $.model : edit(last)
			},
			// words on their way are not typed over: the answer settles what was sent
			Named: ({ box, query }) => $.evolve({ naming: query === null ? null : { box, query } }),
			TypedEdit: ({ body, caret }) =>
				$.evolve({
					editing: (editing) =>
						editing === null || editing.sending === true
							? editing
							: { ...editing, body, caret, menu: OFFERED_FIRST },
				}),
			MovedEditCaret: ({ caret }) =>
				$.evolve({ editing: (editing) => (editing === null ? null : { ...editing, caret }) }),
			MovedEditName: ({ by }) => {
				const count = offeredTo(
					$.queries,
					namedIn($.queries),
					$.model.editing,
					$.props.homeType === "channel",
				).length
				return $.evolve({
					editing: (editing) => (editing === null ? null : movedIn(editing, by, count)),
				})
			},
			PickedEditName: ({ index }) => {
				const taken = offeredTo(
					$.queries,
					namedIn($.queries),
					$.model.editing,
					$.props.homeType === "channel",
				)[index]
				if (taken === undefined || $.model.editing === null) {
					return $.model
				}
				const editing = takenIn($.model.editing, taken)
				return $.evolve({ editing }).run(
					HtmlCommand.select(EditBox, () => Component.noop, {
						start: editing.caret ?? editing.body.length,
					}),
				)
			},
			DismissedEditNames: () =>
				$.evolve({ editing: (editing) => (editing === null ? null : putAway(editing)) }),
			CanceledEdit: () => $.evolve({ editing: null }),
			EditRetracted: ({ id }) => {
				const editing = $.model.editing
				if (editing?.id !== id) {
					return $.model
				}
				const closed = $.evolve({ editing: null })
				return editedWords(editing) === editing.was
					? closed
					: closed.send(
							ToastProvider,
							lostWordsToast({
								id: `message:${id}`,
								what: "your edit",
								words: editing.body,
								reason: "The message was deleted.",
							}),
						)
			},
			SavedEdit: () => {
				const editing = $.model.editing
				if (editing === null || editing.sending === true) {
					return $.model
				}
				const to = editedWords(editing)
				return to === "" || to === editing.was || to === shown(editing.id)?.body
					? $.evolve({ editing: null, error: null })
					: $.evolve({ editing: { ...editing, sending: true }, error: null }).run(
							EditMessage.make({
								id: editing.id,
								homeType: $.props.homeType,
								home: $.props.home,
								field: "body",
								was: editing.was,
								to,
							}).pipe(wordsSaved),
						)
			},
			// kept: the box shuts on the new words. Not kept: it stays, holding them, with why
			SavedWords: ({ reason }) =>
				reason === null
					? $.evolve({ editing: null })
					: $.evolve({
							editing: (editing) => (editing === null ? null : { ...editing, sending: false }),
							error: reason,
						}),
			ClickedRetract: ({ id, archived }) => retract(id, archived),
			Retracted: ({ reason, deleted }) =>
				reason === null && deleted !== null
					? $.evolve({ error: null, retracting: null }).send(
							ToastProvider,
							deletedToast($.props.homeType, $.props.home, deleted),
						)
					: $.evolve({ error: reason, retracting: null }),
			Edited: ({ reason }) => $.evolve({ error: reason }),
			OpenedPicture: ({ message, index }) =>
				$.evolve({ viewing: { _tag: "Open", message, index } }),
			MovedPicture: ({ index }) =>
				$.model.viewing._tag === "Open"
					? $.evolve({ viewing: { ...$.model.viewing, index } })
					: $.model,
			ClosedPicture: () => $.evolve({ viewing: CLOSED }),
			ToggledPicker: ({ id, open }) =>
				$.evolve({ picking: open ? id : $.model.picking === id ? null : $.model.picking }),
			PickedEmoji: ({ id, emoji, on }) =>
				$.evolve({ picking: null, error: null }).run(
					SetEmoji.make({
						message: id,
						homeType: $.props.homeType,
						home: $.props.home,
						emoji,
						on,
					}).pipe(edited),
				),
		})
	},
	view: (h, model) => {
		const read = channelRead(model.from, h.queries.older, h.queries.newer)
		const chat = h.props.homeType === "channel"
		const messages = saidHere(h.props.homeType, read.messages, h.queries)
		// Keep the same textarea when a refresh moves the edited row off the newest page.
		const row = model.editing?.channelRow
		const kept =
			row !== undefined &&
			model.from._tag === "Newest" &&
			read.settled &&
			read.older !== "End" &&
			!read.messages.some((m) => m.id === row.id)
				? row
				: undefined
		const listed: ReadonlyArray<Message> = !chat
			? messages
			: kept === undefined
				? read.messages
				: [kept, ...read.messages]
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts)
		const inDoc = h.props.homeType === "doc"
		// under a record's activity a comment is a card
		const carded = !chat && !inDoc && h.props.lines !== undefined
		const settles = SETTLED_IN.includes(h.props.homeType)
		const firsts = messages.filter((m) => m.parent === null)
		const settled = firsts.filter((m) => m.resolved && !m.archived).length
		const linked =
			model.showing === null && model.landed !== null
				? listed.find((message) => message.id === model.landed)
				: undefined
		const root = linked?.parent ?? linked?.id
		const linkedResolved = root !== undefined && firsts.some((m) => m.id === root && m.resolved)
		const showing =
			model.showing ?? (h.props.finds === true && linkedResolved ? "resolved" : "open")
		const hideResolved = showing !== "open" || linkedResolved
		const order = h.props.order ?? []
		// in a doc the threads read down the page as the text does; the rest keep their time
		const placed = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
		const top = threadsShown(listed, showing, h.props.finds === true ? model.sought : "", root)
			.map((m, at) => ({ m, at }))
			.toSorted((a, b) => placed(a.m.id) - placed(b.m.id) || a.at - b.at)
			.map(({ m }) => m)
		const gone = new Set(h.props.gone ?? [])
		const changed = new Set(h.props.changed ?? [])
		const spot = h.props.spot ?? null
		const shown: Shown = {
			now: nowOf(h),
			actors,
			people: namedIn(h.queries),
			me: me?.email,
			editing: model.editing,
			offered: offeredTo(
				h.queries,
				namedIn(h.queries),
				model.editing,
				h.props.homeType === "channel",
			),
			prefixes: keyPrefixes(h.queries.me),
			picking: model.picking,
			homeArchived: h.props.archived,
			looking: lookingOf(h),
			// a channel's messages are pinned to it and marked unread from; no other thread has either
			inChannel: h.props.homeType === "channel",
			offersCode:
				inDoc || h.props.membersOnly === true
					? null
					: h.props.homeType === "channel"
						? "message"
						: "comment",
		}
		const replyingTo =
			h.props.thread === undefined
				? model.replyTo === null
					? undefined
					: messages.find((m) => m.id === model.replyTo)
				: openedBy(messages, h.props.thread)
		const steerable =
			replyingTo === undefined
				? undefined
				: steerableOf(
						replyingTo.sessions ?? [],
						Option.getOrElse(stillOpen(h.queries.sessions), () => []),
						me?.email,
					)
		const live = messages.filter((m) => !m.archived).length
		const left = chat ? "End" : leftOf(h.queries.thread)
		const some = left === "End" ? "" : "+"
		const lines = h.props.lines ?? []
		// nobody has said anything here, as far back as it goes
		const empty = read.settled && read.older === "End" && read.messages.length === 0
		const heading =
			// a channel's page names it already: the heading is for a thread under a record
			!chat &&
			// the heading names the part alone: the count sits beside it
			h.div.attrs(sx(styles.headRow)).children(
				h.h2
					.attrs(sx(styles.head, h.props.lines !== undefined && styles.streamHead))
					.children(h.props.heading ?? (inDoc ? "Comments" : "Thread")),
				// under a record the comments are cards among the lines: counting them is noise
				live > 0 &&
					h.props.lines === undefined &&
					h.span
						.attrs(sx(styles.count))
						.children(some === "" ? plural(live, "message") : `${live}${some} messages`),
			)
		const replyBox = `reply:${h.props.home}:${replyingTo?.id}`
		/**
		 * A composer: the thread's own under a record ("thread", a reply once Reply is pressed), a
		 * channel's own ("top", always a new message), or the open thread's beside it ("reply").
		 */
		const composer = (where: "thread" | "top" | "reply") => {
			// a viewer reads what is said: a box that takes nothing would only be in the way
			if (lookingOf(h)) {
				return null
			}
			const replying = where === "reply" || (where === "thread" && replyingTo !== undefined)
			const words = boxWords(replying, h.props.to, h.props.homeType)
			const box = where === "reply" ? replyBox : `thread:${h.props.home}`
			const query = model.naming?.box === box ? model.naming.query : null
			return Composer(h, {
				key: box,
				props: {
					// named for what it writes to, in the words it shows: a channel's own box is not a
					// record's comments, and a direct conversation's names its people
					label: words.name,
					// Reply goes straight to the field: on a phone, no second tap to start typing. So does
					// a channel nobody has written in: the only thing to do there is say the first thing
					// words just chosen to comment on: the field takes the cursor, in view, under their quote
					// asked for from the page's bar: the same, each time it is asked
					// and a press in the list, not on a control, gives a channel's own box the caret again
					...revealOf(
						where !== "reply" && h.props.spot !== undefined && h.props.spot !== null
							? `${h.props.spot.at}:${h.props.spot.quote}`
							: where !== "reply" && h.props.asked !== undefined && h.props.asked > 0
								? `asked:${h.props.asked}`
								: undefined,
						where === "top" ? model.refocused : 0,
					),
					// A channel or a direct message with words in it takes the cursor too, where the
					// pointer is fine: the first letters typed are a message, not the page's keys. On a
					// touch screen it does not (the keyboard would cover what was said), and never while
					// a thread's reply is open or a message is being edited: that is where the cursor is
					autoFocus:
						h.props.archived || h.props.place === "inbox"
							? false
							: replying || (where === "top" && empty)
								? true
								: where === "top" && replyingTo === undefined && model.editing === null
									? "fine"
									: false,
					agentId: `thread:${h.props.homeType}:${h.props.home}${where === "reply" ? ":reply" : ""}`,
					// a half-written message comes back here after a reload: a reply, under its thread's root
					...keptAs(
						h.queries.me,
						replying
							? `${h.props.homeType}:${h.props.home}:reply:${replyingTo?.id ?? ""}`
							: `${h.props.homeType}:${h.props.home}`,
					),
					// sent and not yet taken: kept, and sent again under the same name after a reload
					keepsSending: true,
					placeholder: words.shown,
					outcome: sendOutcome((model.boxes[box] ?? EMPTY_BOX).send),
					// an archived record's thread is read, and its composer says why it takes nothing
					...(h.props.archived ? { disabledReason: archivedWords(archivedWhat(h.props)) } : {}),
					hints: false,
					// under a record, one line that grows as it is written, led by the writer's face
					...(carded ? { compact: true } : {}),
					mentionables: mentionablesOf(namedIn(h.queries), chat),
					// and the issues, docs and projects "@" and "#" name
					names: {
						query,
						// while a message is rewritten, what was read is for its box
						items: namingOf(model.editing) === null ? thingsNamed(h.queries, query, "key") : [],
					},
					attachments: true,
					// ↑ in the empty box edits what I last said here
					editLast: true,
					// replying where the reader's own session started: the reply can go to its agent too
					...(replying && steerable !== undefined ? { modes: STEER_MODES } : {}),
				},
				onEmit: (event) =>
					event._tag === "Sent"
						? ThreadMessage.Sent({
								box,
								text: storedMentions(event.text, event.mentions ?? []),
								// the composer names every send
								request: event.request ?? "",
								...(event.id === undefined ? {} : { id: event.id }),
								files: (event.files ?? []).map((file) => file.id),
								mode: event.mode,
								...(where === "top" ? { top: true } : {}),
							})
						: event._tag === "RequestedEditLast"
							? ThreadMessage.PressedEditLast({
									parent: replying ? (replyingTo?.id ?? null) : null,
								})
							: event._tag === "Attached"
								? ThreadMessage.Attached({
										box,
										ids: [...(event.files ?? []).map((file) => file.id), ...(event.retained ?? [])],
										added: event.added ?? [],
									})
								: event._tag === "Named"
									? ThreadMessage.Named({ box, query: event.query })
									: undefined,
				// the writer's face starts the one line
				...(carded && me !== undefined
					? {
							slots: {
								leading: Avatar(h, { id: me.email, name: nameOf(actors, me.email) }, 20),
							},
						}
					: {}),
			})
		}
		// in a design, whose comments are many and all over it: those that say something, open or settled
		const finding =
			h.props.finds === true &&
			firsts.length > 0 &&
			h.div.attrs(sx(styles.finding)).children(
				Input(h)
					.attrs({
						type: "search",
						"aria-label": "Search comments",
						placeholder: "Search comments…",
					})
					.value(model.sought)
					.on("input", ({ value }) => ThreadMessage.TypedSought({ words: value })),
				SegmentedControl(h, {
					label: "Comments shown",
					size: "sm",
					fullWidth: true,
					value: showing,
					options: SHOWINGS,
					onChange: (value) =>
						ThreadMessage.PickedShowing({
							showing: SHOWINGS.find((each) => each.value === value)?.value ?? "open",
						}),
				}),
			)
		const earlier = (what: "comments" | "changes", of: Left, asked: ThreadMessage) =>
			of !== "End" &&
			h.div.key(`earlier:${what}`).children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", asked)
					.children(
						of === "Loading"
							? `Loading earlier ${what}…`
							: of === "Failed"
								? `Couldn't load earlier ${what}. Try again`
								: `Show earlier ${what}`,
					),
			)
		const canReply = !h.props.archived && !shown.looking
		const earlierComments = earlier("comments", left, ThreadMessage.AskedEarlier())
		const earlierLines = earlier(
			"changes",
			h.props.earlierLines ?? "End",
			ThreadMessage.AskedEarlierLines(),
		)
		const stream = [
			!inDoc && earlierComments,
			...byTime(
				top.map((first) => ({
					at: first.createdAt,
					view: () => [
						inDoc &&
							first.spot !== null &&
							!first.archived &&
							h.button
								.key(`quote:${first.id}`)
								.attrs({
									type: "button",
									title: gone.has(first.id)
										? "These words are no longer in the text"
										: changed.has(first.id)
											? "Its block no longer says these words"
											: "Show in the text",
									"aria-pressed": h.props.open === first.id ? "true" : "false",
									...sx(styles.quote, h.props.open === first.id && styles.quoteOpen),
								})
								.on("click", ThreadMessage.ClickedQuote({ id: first.id }))
								.children(
									gone.has(first.id) &&
										h.span.attrs(sx(styles.goneMark)).children("Moved or gone · "),
									changed.has(first.id) &&
										h.span.attrs(sx(styles.goneMark)).children("The words changed · "),
									first.spot.quote,
								),
						...(carded
							? [
									h.div
										.key(`card:${first.id}`)
										.attrs({ "data-card": "comment", ...sx(styles.card) })
										.children(
											h.div
												.attrs(sx(styles.cardBody))
												.children(
													messageView(h, first, shown, false, canReply),
													...messages
														.filter((m) => m.parent === first.id)
														.map((reply) => messageView(h, reply, shown, true, false)),
												),
											// the reply goes to the box under the stream, as the message's Reply does
											canReply &&
												h.button
													.key(`reply-row:${first.id}`)
													.attrs({
														type: "button",
														"aria-label": `Reply to ${writerOf(actors, shown.people, first).name}'s comment`,
														...sx(styles.replyRow),
													})
													.on("click", ThreadMessage.ClickedReply({ id: first.id }))
													.children(
														me !== undefined &&
															Avatar(h, { id: me.email, name: nameOf(actors, me.email) }, 20),
														"Leave a reply…",
													),
										),
								]
							: [
									messageView(
										h,
										first,
										shown,
										false,
										canReply,
										settles && canReply && !first.archived ? first.resolved : undefined,
									),
									...messages
										.filter((m) => m.parent === first.id)
										.map((reply) => messageView(h, reply, shown, true, false)),
								]),
					],
				})),
				lines.map((line, index) => ({
					at: line.at,
					view: () => [
						index === 0 && earlierLines,
						streamLine(h, {
							line,
							actors,
							now: shown.now,
							// joined to the line after it when nothing was said between them
							joined:
								index < lines.length - 1 &&
								!top.some(
									(m) => m.createdAt > line.at && m.createdAt <= (lines[index + 1]?.at ?? 0),
								),
							element: "div",
							press: (action) => ThreadMessage.PressedLine({ line: line.id, action }),
						}),
					],
				})),
			),
			h.props.finds === true &&
				top.length === 0 &&
				firsts.length > 0 &&
				h.p.attrs(sx(styles.nobody)).children("No comments like that."),
			settled > 0 &&
				h.props.finds !== true &&
				h.div.children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", ThreadMessage.PickedShowing({ showing: hideResolved ? "open" : "all" }))
						.children(hideResolved ? "Hide resolved" : `Show resolved (${settled}${some})`),
				),
			// A page of retracted comments can leave no Show resolved button to reach older ones.
			inDoc && (showing !== "open" || settled === 0) && earlierComments,
		]
		const dock = [
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			canReply &&
				replyingTo === undefined &&
				spot !== null &&
				h.div
					.attrs(sx(styles.replying))
					.children(
						h.span.attrs(sx(styles.quote, styles.quotePending)).children(spot.quote),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", ThreadMessage.CanceledSpot())
							.children("Cancel"),
					),
			canReply &&
				replyingTo !== undefined &&
				h.div
					.attrs(sx(styles.replying))
					.children(
						`Replying to ${writerOf(actors, shown.people, replyingTo).name}`,
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", ThreadMessage.CanceledReply())
							.children("Cancel"),
					),
			(h.props.repliesOnly !== true || replyingTo !== undefined) && composer("thread"),
		]
		const label = h.props.heading ?? (inDoc ? "Comments" : chat ? "Messages" : "Thread")
		// a channel reads as a conversation: what was said scrolls above, newest at the bottom, and
		// the composer stays docked under it; under a record the thread reads down the page
		// (a reply sent to the channel too comes with the channel's page, the others with the thread:
		// they are put in the order they were said)
		const repliesTo = (id: string) =>
			messages
				.filter((m) => m.parent === id && !m.archived)
				.toSorted((one, other) => one.createdAt - other.createdAt || one.id.localeCompare(other.id))
		// a thread in a channel is one row under its first message: who answered, how many, when last
		const threadRow = (first: Message) => {
			const replies = first.replies ?? null
			if (replies === null) {
				return null
			}
			const count = plural(replies.count, "reply", "replies")
			const open = replyingTo?.id === first.id
			return h.button
				.key(`replies:${first.id}`)
				.attrs({
					type: "button",
					"aria-label": `${count} to ${writerOf(actors, shown.people, first).name}'s message`,
					"aria-pressed": open ? "true" : "false",
					...sx(touch.target, styles.threadRow, open && styles.threadRowOpen),
				})
				.on("click", ThreadMessage.ClickedReply({ id: first.id }))
				.children(
					h.span
						.attrs(sx(styles.repliers))
						.children(
							replies.authors.map((author) =>
								Avatar(h, { id: author, name: nameOf(actors, author) }, 16),
							),
						),
					h.span.attrs(sx(styles.replyCount)).children(count),
					h.span.attrs(sx(styles.replyAt)).children(`Last reply ${ago(replies.lastAt, shown.now)}`),
				)
		}
		// what is new to the reader since they last looked: what others wrote after it
		const since = h.props.since ?? null
		const fresh =
			since === null
				? []
				: top.filter((m) => m.createdAt > since && m.author !== me?.email && !m.archived)
		const firstNew = fresh[0]?.id
		// a channel reads as a conversation: a line where each day begins, and a person's messages
		// in a row, close together, read as one under their name
		const said = top.flatMap((first, index) => {
			const before = top[index - 1]
			const newDay = before === undefined || !sameDay(before.createdAt, first.createdAt)
			const follows =
				before !== undefined &&
				!newDay &&
				before.author === first.author &&
				before.by === first.by &&
				before.run?.id === first.run?.id &&
				first.createdAt - before.createdAt < FOLLOWS_WITHIN &&
				!before.archived &&
				!first.archived &&
				before.outside !== true &&
				first.outside !== true &&
				(before.replies ?? null) === null &&
				first.parent === null
			return [
				newDay &&
					h.div
						.key(`day:${first.id}`)
						.attrs({
							role: "separator",
							"aria-label": dayHeading(first.createdAt, shown.now),
							...sx(styles.day),
						})
						.children(
							h.span.attrs(sx(styles.dayRule)),
							h.span.attrs(sx(styles.dayName)).children(dayHeading(first.createdAt, shown.now)),
							h.span.attrs(sx(styles.dayRule)),
						),
				first.id === firstNew &&
					h.div
						.key("unread-line")
						.attrs({
							id: UNREAD_LINE,
							role: "separator",
							"aria-label": "New messages",
							...sx(styles.day, styles.newLine),
						})
						.children(
							h.span.attrs(sx(styles.dayRule, styles.newRule)),
							h.span.attrs(sx(styles.dayName)).children("New"),
							h.span.attrs(sx(styles.dayRule, styles.newRule)),
						),
				// a reply sent to the channel too says what it answers, and opens that thread
				first.parent !== null &&
					h.button
						.key(`replied:${first.id}`)
						.attrs({ type: "button", ...sx(touch.target, styles.repliedTo) })
						.on("click", ThreadMessage.ClickedReply({ id: first.parent }))
						.children("Replied to a thread"),
				messageView(h, first, shown, false, canReply, undefined, follows && first.id !== firstNew),
				threadRow(first),
				kept?.id === first.id &&
					read.older === "Available" &&
					h.div.attrs(sx(styles.left)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", ThreadMessage.NearedEnd({ way: "older" }))
							.children("Load earlier messages"),
					),
			]
		})
		// more of the channel on its way that way, or a page that could not be read, to ask for again
		const leftToRead = (way: PageWay) => {
			switch (read[way]) {
				case "End":
				case "Available": {
					return null
				}
				case "Loading": {
					return h.div
						.key(`left:${way}`)
						.attrs({ role: "status", ...sx(styles.left, styles.replyAt) })
						.children(`Loading ${way} messages…`)
				}
				case "Failed": {
					return h.div
						.key(`left:${way}`)
						.attrs(sx(styles.left))
						.children(
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", ThreadMessage.NearedEnd({ way }))
								.children(`The ${way} messages didn't load. Try again`),
						)
				}
			}
		}
		// the message the thread a link names begins with, once it is read: a link may name a reply
		const openedFirst = Option.getOrUndefined(stillOpen(h.queries.opened))?.[0]?.id
		// the list opens there while that thread is the one open, and not at each opened after it
		const openAt =
			model.from._tag === "At" &&
			(openIn(h.props, model.replyTo) === model.from.message || openedFirst === model.from.message)
				? messageAnchor(openedFirst ?? model.from.message)
				: undefined
		const notRead = failedRead(h, "the messages", h.queries.older, h.queries.newer)
		const loading = chat && !read.settled && notRead === null
		const replyCount = replyingTo === undefined ? 0 : repliesTo(replyingTo.id).length
		// the open thread with nothing beside it: drawn beside the inbox
		const alone = h.props.place === "inbox" && h.props.thread !== undefined
		// the open thread, beside the channel: its first message, its replies, and a reply composer
		const named = openIn(h.props, model.replyTo) ?? undefined
		const pane =
			replyingTo !== undefined &&
			h.aside
				.attrs({ "aria-label": "Thread", ...sx(styles.pane, alone && styles.paneAlone) })
				.children(
					// beside the inbox, its panel names it and closes it
					!alone &&
						h.div
							.attrs(sx(styles.paneHead))
							.children(
								h.h2.attrs(sx(styles.paneTitle)).children("Thread"),
								CloseButton(h, { label: "Close thread", press: ThreadMessage.CanceledReply() }),
							),
					// SEEN: a thread of 34 replies opened at its oldest, and the reader's own reply landed
					// out of view below. It opens at its newest and follows, as the channel does
					ConversationViewport(h, {
						key: `thread:${replyingTo.id}`,
						props: {
							label: "Messages in the thread",
							fill: true,
							// a link to one reply opens there
							...(named === undefined || named === replyingTo.id
								? {}
								: { openAt: messageAnchor(named) }),
							...(model.replies === 0 ? {} : { latest: String(model.replies) }),
						},
						slots: {
							content: h.div.attrs(sx(styles.paneBody)).children(
								messageView(h, replyingTo, shown, false, false),
								// the replies read flat under a count, as the thread's own conversation
								replyCount > 0 &&
									h.div
										.attrs(sx(styles.paneCount))
										.children(plural(replyCount, "reply", "replies")),
								...repliesTo(replyingTo.id).flatMap((reply) => [
									messageView(h, reply, shown, false, false),
									reply.alsoInChannel === true &&
										h.p
											.key(`also:${reply.id}`)
											.attrs(sx(styles.alsoNote))
											.children("Also sent to the channel"),
								]),
							),
						},
					}),
					canReply &&
						h.div.attrs(sx(styles.paneDock)).children(
							chat &&
								Checkbox(h, {
									key: "also-in-channel",
									checked: model.boxes[replyBox]?.also ?? false,
									label: "Also send to the channel",
									onToggle: (on) => ThreadMessage.ToggledAlso({ box: replyBox, on }),
								}),
							composer("reply"),
						),
				)
		// a posted picture, looked at over the page: one viewer for the whole thread
		const viewing = model.viewing
		const viewer = pictureViewer(h, {
			viewing,
			pictures:
				viewing._tag === "Open"
					? picturesOf(messages.find((each) => each.id === viewing.message)?.files ?? [])
					: [],
			closed: ThreadMessage.ClosedPicture(),
			moved: (index) => ThreadMessage.MovedPicture({ index }),
		})
		// a channel reads as a conversation: what was said scrolls above, newest at the bottom, and
		// the composer stays docked under it; under a record the thread reads down the page
		return chat && alone
			? h.section
					.attrs({ id: "thread", "aria-label": "Thread", ...sx(styles.thread, styles.chat) })
					.children(
						// a read that failed says so; one still on its way shows nothing yet
						failedRead(h, "the thread", h.queries.opened),
						AsyncResult.isSuccess(h.queries.opened) &&
							pane === false &&
							h.p.attrs(sx(styles.nobody)).children("That message is no longer here."),
						pane,
						viewer,
					)
			: chat
				? h.section
						.attrs({ id: "thread", "aria-label": label, ...sx(styles.thread, styles.chat) })
						.children(
							h.div.attrs(sx(styles.chatMain, pane !== false && styles.chatMainCovered)).children(
								h.div
									.attrs(sx(styles.chatViewport))
									// a press in the list that is not on a control gives the caret back to the box
									.onMount(
										PressedListSpace().pipe(Mount.map(() => ThreadMessage.PressedListSpace())),
									)
									.children(
										ConversationViewport(h, {
											key: `messages:${h.props.home}`,
											props: {
												label: "Messages in the channel",
												bottom: true,
												...(read.newer === "End" ? {} : { unfinished: true }),
												...(loading ? { loading: true } : {}),
												...(openAt === undefined ? {} : { openAt }),
												// each message the reader sends: the view follows it down; loading is not one
												...(model.sends === 0 ? {} : { latest: String(model.sends) }),
												...(firstNew === undefined
													? {}
													: {
															unread: UNREAD_LINE,
															unreadLabel: newMessages(fresh.length, read.newer !== "End"),
														}),
											},
											slots: {
												content: h.div.attrs(sx(styles.chatList)).children(
													// a read that failed says so, in the messages' own place
													notRead,
													// SEEN: an empty box with only "Jump to latest" in it while they were on their way
													loading && PageLoading(h, "the messages", LoadingShape.List()),
													read.settled && leftToRead("older"),
													// a channel nobody has written in says so, not nothing
													empty &&
														(h.props.opening === undefined
															? h.p
																	.attrs(sx(styles.nobody))
																	.children("Nobody has written here yet.")
															: opening(h, h.props.opening)),
													...said,
													read.settled && leftToRead("newer"),
												),
											},
											onEmit: ConversationViewportEvents.match({
												ReachedStart: () => ThreadMessage.NearedEnd({ way: "older" }),
												ReachedEnd: () => ThreadMessage.NearedEnd({ way: "newer" }),
												AskedLatest: () => ThreadMessage.AskedLatest(),
												Following: ({ following }) => ThreadMessage.Followed({ following }),
											}),
										}),
									),
								h.div
									.attrs(sx(styles.chatDock))
									.children(
										model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
										h.props.repliesOnly !== true && composer("top"),
									),
							),
							pane,
							viewer,
						)
				: h.section
						.attrs({
							id: "thread",
							"aria-label": label,
							...sx(styles.thread, h.props.lines !== undefined && styles.stream),
						})
						.children(heading, finding, ...stream, ...dock, viewer)
	},
})

/** The thread, with the clipboard Copy link uses. */
export const ThreadPanel = ThreadPanelShown.pipe(
	Component.provide(CopyText.layer),
	Component.provide(MarkUnseen.layer),
)

/** The element id of the line over what is new to the reader in a channel. */
const UNREAD_LINE = "unread-line"

/** Who a message here can name: the members, then every member's connected bots. */
