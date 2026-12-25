import { lookingOf, lookingSource } from "./Looking.ts"
import { keptDrawn } from "./Drawn.ts"
import { ArchivedBanner, archivedWords } from "./ArchivedBanner.ts"
import { headerPopover } from "./HeaderPopover.ts"
import * as stylex from "@stylexjs/stylex"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { ago } from "./Dates.ts"
import { nowOf, nowSource } from "./Now.ts"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { leavePrompt, oneLine, saveAfterPause } from "./SaveAfterPause.ts"
import {
	channelLabel,
	directName,
	EditChannel,
	MuteChannel,
	SeeReplies,
	SeeThread,
	openingOf,
	watched,
} from "./Chat.ts"
import {
	BotNames,
	Channels,
	failureText,
	GetMe,
	HostedBots,
	HostedBotsShared,
	liveProjectsOf,
	nameOf,
	People,
	Projects,
	ChannelPages,
	ThreadsMine,
} from "./Kira.ts"
import { failedRead } from "./NotLoaded.ts"
import { archivedShown, archivingTo, ArchivingField, AS_READ, READ_BACK } from "./Archiving.ts"
import { Input, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import type { Failure } from "./kira/Client.ts"
import { ChannelFiles } from "./ChannelFiles.ts"
import { ChannelPins } from "./ChannelPins.ts"
import { startOf } from "./thread/ChannelRead.ts"
import { ChannelSearch } from "./ChannelSearch.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { ChatSidebar } from "./ChatSidebar.ts"
import { isPhone, keepChannel, opening, readChannel } from "./LastChannel.ts"
import { postedIn } from "./AutomateLink.ts"
import { AppRoute, channelHref, chatHref } from "./routes.ts"
import { FrameIcon, Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { buttonStyle } from "./ui/uicontext/components/Button.ts"
import { recordActions } from "./RecordPage.ts"
import { recordMore } from "./RecordMore.ts"
import { Popover, PopoverTrigger } from "./ui/uicontext/components/Popover.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { channelMark, markedName } from "./ChannelMark.ts"
import type { ChannelListed as Channel } from "@kira/board/Channels"
import { sharingOf } from "@kira/board/HostedBots"
import type { Person } from "./Issue.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	density,
	font,
	space,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// A channel: its name and topic, then what was said in it, with the composer. The messages are
// the same thread panel an issue has, on the channel as its home. Opening it, and staying on it,
// marks it seen.

// the shell at a phone's width: the sidebar is behind a button, not beside the page
const PHONE = "@container shell (max-width: 639px)"

const styles = stylex.create({
	column: {
		paddingBlock: space.xl,
		// the column's own width gives it room on a wide page; on a narrow one it needs its own
		paddingInline: space.md,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	topic: { margin: 0, fontSize: font.sm, color: color.muted },
	conversation: { flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "column" },
	// room for the open thread beside the conversation
	wide: { maxWidth: 1240 },
	// the channel's details: what it is for, then each setting under its name
	details: {
		// only while it is open: said outright, a display here outranks the browser's own rule that
		// a shut popover is not drawn, and the shut one then lay unseen over the top of the chat,
		// taking the taps meant for what was under it (on a phone, the thread's Close)
		display: { default: null, ":popover-open": "flex" },
		flexDirection: "column",
		gap: space.md,
		padding: space.md,
		inlineSize: { default: "min(92vw, 300px)", "@media (max-width: 480px)": "auto" },
		// on a phone its button is mid-header, so hung from it the popover runs off the side: it
		// spans the screen there instead
		// (the wide values are the placement's own, said again so the narrow ones can stand beside them)
		insetInlineStart: { default: "auto", "@media (max-width: 480px)": space.sm },
		insetInlineEnd: { default: "anchor(self-end)", "@media (max-width: 480px)": space.sm },
	},
	settings: { display: "flex", flexDirection: "column", gap: space.md },
	about: { display: "flex", flexDirection: "column", gap: space.xs, minInlineSize: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	// SEEN across the apps: the archived line sat on the column's edge, short of the header's inset;
	// inset to the header's (space.xl from the pane's edge), past the column's own space.md
	archived: { paddingInline: `calc(${space.xl} - ${space.md})` },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
	list: { display: "flex", flexDirection: "column", gap: 2 },
	// Chat's own page: as wide as the page, as the other lists are; a phone's keeps its edges
	home: {
		maxWidth: "none",
		paddingInline: { default: 0, [PHONE]: space.md },
		paddingBlock: space.sm,
		gap: space.sm,
	},
	// the page's line above the list, in line with the rows' words
	homeNote: { paddingInline: `calc(${space.md} + ${space.sm})` },
	phoneOnly: { display: { default: "none", [PHONE]: "block" } },
	wideOnly: {
		display: { default: "flex", [PHONE]: "none" },
		flexDirection: "column",
		gap: space.lg,
	},
	// a row of Chat's own list, as the other lists draw theirs: one line at the theme's list row,
	// its hover band inset from the page's edges
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minBlockSize: density.listRow,
		boxSizing: "border-box",
		marginInline: { default: space.md, [PHONE]: 0 },
		paddingInline: space.sm,
		whiteSpace: "nowrap",
		borderRadius: corner.control,
		color: color.fg,
		fontSize: font.sm,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	mark: {
		display: "flex",
		justifyContent: "center",
		inlineSize: 15,
		flexShrink: 0,
		textAlign: "center",
		color: color.faint,
	},
	// a heading over a group of rows in Chat's own list, in line with the rows' words
	listName: {
		margin: 0,
		marginInline: space.md,
		paddingInline: space.sm,
		paddingBlock: space.xs,
		fontSize: font.meta,
		fontWeight: weight.medium,
		color: color.muted,
	},
	// who is in a direct conversation, each with their avatar
	member: { display: "flex", alignItems: "center", gap: space.sm, fontSize: font.sm },
	members: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	// a long name gives way last, after the description, so the time and count stay on the row
	rowName: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontWeight: weight.medium,
	},
	rowTopic: {
		flexGrow: 1,
		flexShrink: 1000,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.muted,
	},
	when: { flexShrink: 0, fontSize: font.meta, color: color.faint },
	count: {
		flexShrink: 0,
		minInlineSize: 18,
		paddingInline: 5,
		borderRadius: 9,
		textAlign: "center",
		fontSize: font.meta,
		fontWeight: weight.semibold,
		backgroundColor: color.selected,
	},
})

/** The outside system a mirrored channel comes from, as its bridge names it ('<system>:<its id there>'). */
export const mirroredFrom = (bridged: string): string => {
	const system = bridged.split(":")[0] ?? ""
	return system === "" ? "outside" : system.charAt(0).toUpperCase() + system.slice(1)
}

/** The round button in the header that opens a conversation's details, named by its words. */
const detailsButton = <M>(h: Html.H<M>, icon: "settings" | "people") =>
	PopoverTrigger(h, {
		target: "channel-details",
		style: buttonStyle({
			size: "sm",
			emphasis: "ghost",
			iconOnly: true,
			style: headerPopover.button,
		}),
	})
		.attrs({ "aria-label": "Details", title: "Details" })
		.children(FrameIcon(h, icon, 15))

/** Said on an archived channel's page, beside Restore. */
export const CHANNEL_ARCHIVED = archivedWords("channel")

/** Said on an archived direct conversation's page, beside Restore. */
export const DIRECT_ARCHIVED = archivedWords("conversation")

/**
 * A channel's listener, as its Details name it: words a stranger reads, not the code's name. Its
 * one hint, under the choice, says what one does whether one is set or not, and whom the one set
 * answers where that is not everyone.
 */
const ANSWERS_HERE = "Bot that answers here"
const ANSWERS_HINT = "A bot set here reads each message and may answer."
/** The same of a bot that lives in kira and hears only some of the channel, as the board has it. */
const ANSWERS_YOU = "This bot isn't shared, so it answers only what you post here."
const ANSWERS_CHOSEN = "This bot answers what you, and the people you share it with, post here."
const answersOthers = (person: string) =>
	`This bot isn't shared with you, so it doesn't answer what you post here. ${person} can share it.`

/** The channel's name field, in its details: Rename in More opens them with the caret here. */
const NameField = Html.ref("ChatPage.channelTitle", "input")

/** The values of a conversation's More menu's items. */
/**
 * What is not done every minute, behind one quiet button last in the header: mute (muted, it tells
 * you only of a mention), then archive. Each item's words follow the channel, as its message does.
 * It is every record's More (RecordMore).
 */
const moreMenu = <M>(
	h: Html.H<M>,
	given: {
		readonly channel: Pick<Channel, "id" | "muted" | "archived">
		readonly mute: M
		readonly archive: M
		/** a channel's name is changed here, as every record's is: left out where it has none */
		readonly rename?: M
		/** the reader may only look: muting is theirs alone, and all they are offered */
		readonly looking: boolean
	},
) =>
	recordMore(h, {
		key: "more",
		follow: null,
		groups: [
			// an archived channel is renamed too: its name may be taken, and it can't come back under it
			...(given.rename === undefined || given.looking
				? []
				: [[{ value: "rename", label: "Rename", does: given.rename }]]),
			// a direct conversation is its people's: nothing else is started by what is said there
			given.rename === undefined || given.channel.archived || given.looking
				? []
				: [
						{ runsOn: { on: "channel", record: given.channel.id } },
						{ automates: postedIn(given.channel.id) },
					],
			[{ value: "mute", label: given.channel.muted ? "Unmute" : "Mute", does: given.mute }],
			...(given.looking
				? []
				: [
						[
							{
								value: "archive",
								label: given.channel.archived ? "Restore" : "Archive",
								does: given.archive,
							},
						],
					]),
		],
	})

/** Who is in a direct conversation, each with their avatar, the reader marked. */
const memberList = <M>(
	h: Html.H<M>,
	members: ReadonlyArray<string>,
	me: string | null,
	people: ReadonlyArray<Person>,
) =>
	h.ul.attrs({ "aria-label": "People in it", ...sx(styles.members) }).children(
		members.map((member) => {
			const name = nameOf(people, member)
			return h.li
				.key(member)
				.attrs(sx(styles.member))
				.children(Avatar(h, { id: member, name }, 18), member === me ? `${name} (you)` : name)
		}),
	)

/**
 * A direct conversation's actions: who is in it, behind Details, said to be theirs alone; then
 * mute and archive, behind More. It has no topic, project or listener: a direct conversation is
 * its people's.
 */
const directActions = <M>(
	h: Html.H<M>,
	given: {
		readonly channel: Pick<Channel, "id" | "members" | "muted" | "archived">
		readonly me: string | null
		readonly people: ReadonlyArray<Person>
		readonly open: boolean
		readonly onToggle: (open: boolean) => M
		readonly mute: M
		readonly archive: M
		readonly looking: boolean
	},
) => [
	detailsButton(h, "people"),
	Popover(h, {
		id: "channel-details",
		open: given.open,
		onToggle: given.onToggle,
		placement: "bottom-end",
		label: "Conversation details",
		style: styles.details,
		children: [
			h.p.attrs(sx(styles.note)).children("Only the people in it can read it."),
			memberList(h, given.channel.members, given.me, given.people),
		],
	}),
	moreMenu(h, given),
]

/**
 * How often an open channel is looked at for what is new, while its page is showing: the replies in
 * it are marked seen then, and its messages once its newest is in view (`SawNewest`). A tab behind another is not being read: what is said there meanwhile stays unread, so
 * its person gets the count, the mark in the sidebar and the notice, which is when they are wanted.
 */
const SEEN_EVERY = "3 seconds"

/** A channel's two fields a person writes in its Details. */
const Field = Schema.Literals(["title", "description"])
type Field = typeof Field.Type

/**
 * A channel's name or what it is for, with words typed in it that the board does not hold.
 *
 * `Typing`: typed over `saw`, what the page showed as the typing began. That, and not what the
 * page holds as the field is left, is what the save says it was: the page reads again while a
 * person types, so by then it may hold someone else's newer words, and a save checked against
 * those would replace them without a word to anyone.
 *
 * `NotSaved`: the board refused these words because someone else's came first. They stay in the
 * field, and the page says so, until the person changes them and leaves the field (they have
 * been told, so that save goes against what is held then), or makes them the same as what is held.
 *
 * `NotKept`: the board refused them for another reason, said in `reason`. They stay in the field
 * with it; the next save still goes against `saw`, as nobody else's words were seen.
 */
const Typed = Schema.Union([
	Schema.TaggedStruct("Typing", { words: Schema.String, saw: Schema.String }),
	Schema.TaggedStruct("NotSaved", { words: Schema.String }),
	Schema.TaggedStruct("NotKept", {
		words: Schema.String,
		saw: Schema.String,
		reason: Schema.String,
	}),
])
type Typed = typeof Typed.Type

/** The words now typed: over what was held as the first of them was typed, or still not saved. */
export const typedOver = (typed: Typed | undefined, words: string, held: string): Typed =>
	typed === undefined ? { _tag: "Typing", words, saw: held } : { ...typed, words }

/** What a save says the field was; see `Typed`. */
export const wasOf = (typed: Typed | undefined, held: string): string =>
	typed === undefined || typed._tag === "NotSaved" ? held : typed.saw

const FIELDS: ReadonlyArray<Field> = ["title", "description"]

/** Words typed as they are kept: a name has one line; what it is for may have more. */
const keptAs = (field: Field, words: string) => (field === "title" ? oneLine(words) : words.trim())

/** Whether words typed in a field would be lost to a reload: typed and not sent, or refused. */
const unsent = (field: Field, typed: Typed | undefined): boolean =>
	typed !== undefined &&
	(typed._tag !== "Typing" ||
		(keptAs(field, typed.words) !== typed.saw &&
			!(field === "title" && keptAs(field, typed.words) === "")))

/** Said while words the board refused because someone else's came first are still in their field. */
export const NOT_SAVED: Record<Field, string> = {
	title:
		"Someone renamed this channel while you were typing, and theirs is kept. Yours is still in Details, not saved. To replace theirs, change yours and leave the field. To show theirs, empty the field and leave it.",
	description:
		"Someone changed what this channel is for while you were typing, and theirs is kept. Yours is still in Details, not saved. To replace theirs, change yours and leave the field.",
}

/** Said while words the board refused for another reason are still in their field. */
const notKept = (field: Field, reason: string) =>
	`${field === "title" ? "The channel's name" : "What the channel is for"} was not saved: ${reason}`

/** What a field's typed words are refused for, while they are still in it: none for words not yet sent. */
const refusalOf = (field: Field, typed: Typed | undefined): string | undefined =>
	typed?._tag === "NotSaved"
		? NOT_SAVED[field]
		: typed?._tag === "NotKept"
			? notKept(field, typed.reason)
			: undefined

export const ChatPageMessage = UiSchema.TaggedEnum({
	/** the tab came to the front, or went behind another */
	Shown: { visible: Schema.Boolean },
	Watched: {},
	/** the channel's newest message is in view */
	SawNewest: {},
	/** Chat's own page opened on a wide window: `last` is the channel this browser was last in */
	Arrived: { last: Schema.NullOr(Schema.String) },
	ClickedArchive: { archived: Schema.Boolean },
	/** the board answered the page's archive or restore, and the page has read the channel again */
	ArchiveAnswered: { error: Schema.NullOr(Schema.String) },
	ClickedMute: { on: Schema.Boolean },
	PickedProject: { project: Schema.String },
	/** the bot that hears what people say here to nobody in particular; "" for none */
	PickedListener: { listener: Schema.String },
	Edited: { error: Schema.NullOr(Schema.String) },
	/** words typed in the channel's name or what it is for, not yet saved */
	Typed: { field: Field, words: Schema.String },
	/** the field was left: its words are saved, unless they are what the board holds */
	Changed: { field: Field, words: Schema.String },
	/** typing in a field paused: what is typed is saved, and stays in the field as typed */
	Paused: { field: Field },
	/** the board kept someone else's words: these were not saved */
	Overtaken: { field: Field, words: Schema.String },
	/** the board refused these words, saved over `was`, for another reason */
	Refused: { field: Field, words: Schema.String, was: Schema.String, reason: Schema.String },
	/** the browser opened or closed the channel's details */
	ToggledDetails: { open: Schema.Boolean },
	/** Rename in More: the details open with the caret in the name */
	ClickedRename: {},
})

/** The channels read so far that are not archived. */
const liveOf = (channels: AsyncResult.AsyncResult<ReadonlyArray<Channel>, unknown>) =>
	Option.getOrElse(stillOpen(channels), (): ReadonlyArray<Channel> => []).filter(
		(each) => !each.archived,
	)

export const ChatPage = Html.component({
	name: "ChatPage",
	props: Schema.Struct({
		id: Schema.NullOr(Schema.String),
		/** from the address: a message of the thread opened beside the channel */
		thread: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		details: Schema.Boolean,
		/** the channel's name and what it is for, while typed words in them are not the board's */
		// a page kept in the browser's history by an earlier build has none: nothing typed
		typing: Schema.Struct({
			title: Schema.optional(Typed),
			description: Schema.optional(Typed),
		}).pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
		/**
		 * where the reader had last looked in this channel when they opened it, kept while they stay:
		 * marking it seen moves the board's mark, and the line over what was new stays put
		 */
		since: Schema.NullOr(
			Schema.Struct({
				channel: Schema.String,
				at: Schema.NullOr(Schema.Int),
				/** the furthest the board's mark has been in this visit, and whether the reader moved it back */
				peak: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
				held: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
			}),
		),
		/**
		 * whether the page is showing: the watch that marks things seen runs only while it is. A
		 * page kept in the browser's history by an earlier build has none, and was showing.
		 */
		visible: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
		/** the page's own archive or restore, while it is on its way */
		archiving: ArchivingField,
	}),
	message: ChatPageMessage,
	// Back, forward and a reload start no call again: nothing is on its way
	restore: (model) => ({ ...model, archiving: AS_READ }),
	// its labels in the reader's language, and the shell's shared time for "5m ago"
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	queries: {
		channels: { query: Channels, args: () => ({ archived: true }) },
		projects: { query: Projects, args: () => ({}) },
		threads: { query: ThreadsMine, args: () => ({}) },
		// what its panel shows first where nothing is new: asked for here too, so it is read as the
		// channel's link is pointed at. Once the visit has begun the panel asks for what it shows
		messages: {
			query: ChannelPages,
			args: ({ model, props }) =>
				props.id === null || model.since?.channel === props.id
					? undefined
					: {
							id: props.id,
							from: startOf({ thread: props.thread, seenAt: null, unread: 0 }),
							way: "older" as const,
						},
		},
		// the bots connected now, by name, and in its details which of teammates' bots the reader may
		// have listen here, and whom their own are shared with
		bots: { query: BotNames, args: () => ({}) },
		shared: { query: HostedBotsShared, args: ({ model }) => (model.details ? {} : undefined) },
		hosted: { query: HostedBots, args: ({ model }) => (model.details ? {} : undefined) },
		people: { query: People, args: () => ({}) },
		// a direct conversation is named by who else is in it
		me: { query: GetMe, args: () => ({}) },
	},
})
	.make({
		init: () => ({
			error: null,
			details: false,
			typing: {},
			since: null,
			visible: true,
			archiving: AS_READ,
		}),
		subscriptions: ($) => [
			HtmlSubscription.onVisibility((visible: boolean) => ChatPageMessage.Shown({ visible })),
			// Chat opens in a channel, once the channels are read: see LastChannel.ts
			$.props.id === null &&
				liveOf($.queries.channels).length > 0 &&
				Subscription.make("chat-opens", "", () =>
					Stream.fromEffect(Effect.all([isPhone, readChannel])).pipe(
						Stream.filter(([phone]) => !phone),
						Stream.map(([, last]) => ChatPageMessage.Arrived({ last })),
					),
				),
			$.props.id !== null &&
				liveOf($.queries.channels).some((each) => each.id === $.props.id) &&
				Subscription.make("chat-last", $.props.id, (id) => Stream.fromEffectDrain(keepChannel(id))),
			// a name or what it is for, typed in, is saved when typing pauses, not only when its
			// field is left
			...FIELDS.map((field) => {
				const typed = $.model.typing[field]
				return (
					typed?._tag === "Typing" &&
					saveAfterPause(`channel-${field}`, typed.words, () => ChatPageMessage.Paused({ field }))
				)
			}),
			// and a reload or a closed tab is asked about while either is not kept
			FIELDS.some((field) => unsent(field, $.model.typing[field])) &&
				Subscription.make("channel-leave", "", () => leavePrompt),
			$.model.visible &&
				Subscription.make("seen", "channel", () =>
					Stream.tick(SEEN_EVERY).pipe(Stream.map(() => ChatPageMessage.Watched())),
				),
		],
		update: ($, message) => {
			const channel = Option.getOrUndefined(stillOpen($.queries.channels))?.find(
				(each) => each.id === $.props.id,
			)
			// shown at once, sent once: see Archiving.ts
			const archive = (archived: boolean) => {
				const to =
					channel === undefined ? null : archivingTo($.model.archiving, channel.id, archived)
				return channel === undefined || to === null
					? $.model
					: $.evolve({ error: null, archiving: to }).run(
							EditChannel.make({
								id: channel.id,
								field: "archived",
								was: channel.archived,
								to: archived,
							}).pipe(
								Command.match({
									onSuccess: () => ChatPageMessage.ArchiveAnswered({ error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										ChatPageMessage.ArchiveAnswered({ error: failureText(failure) }),
								}),
								Command.afterRefetch(READ_BACK),
							),
						)
			}
			/**
			 * Writes a name or what the channel is for, typed in its field: against what the page
			 * showed as the typing began, so someone else's newer words are not replaced unseen.
			 */
			const write = (field: Field, to: string) => {
				if (channel === undefined) {
					return $.model
				}
				const was = wasOf($.model.typing[field], channel[field])
				return $.evolve({ error: null, typing: ({ [field]: _, ...t }) => t }).run(
					EditChannel.make({ id: channel.id, field, was, to }).pipe(
						Command.match({
							onSuccess: () => ChatPageMessage.Edited({ error: null }),
							onFailure: (failure: typeof Failure.Type) =>
								failure._tag === "Refused" && failure.tag === "Changed"
									? ChatPageMessage.Overtaken({ field, words: to })
									: ChatPageMessage.Refused({
											field,
											words: to,
											was,
											reason: failureText(failure),
										}),
						}),
					),
				)
			}
			/**
			 * Saves what is typed in a field when typing pauses or the page is hidden, and leaves the
			 * field as the person has it (not over someone else's newer words: leaving the field asks
			 * the board, which says so).
			 */
			const pause = (field: Field) => {
				const typed = $.model.typing[field]
				if (channel === undefined || typed?._tag !== "Typing" || channel[field] !== typed.saw) {
					return $.evolve({})
				}
				const to = keptAs(field, typed.words)
				const was = typed.saw
				return to === was || (field === "title" && to === "")
					? $.evolve({})
					: $.evolve({
							error: null,
							typing: (t) => ({ ...t, [field]: { ...typed, saw: to } }),
						}).run(
							EditChannel.make({ id: channel.id, field, was, to }).pipe(
								Command.match({
									onSuccess: () => ChatPageMessage.Edited({ error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										failure._tag === "Refused" && failure.tag === "Changed"
											? ChatPageMessage.Overtaken({ field, words: to })
											: ChatPageMessage.Refused({
													field,
													words: to,
													was,
													reason: failureText(failure),
												}),
								}),
							),
						)
			}
			return ChatPageMessage.match(message, {
				// what is typed is the page's own until it is saved, so a redraw meanwhile keeps it
				Typed: ({ field, words }) =>
					channel === undefined
						? $.model
						: $.evolve({
								typing: (t) => ({ ...t, [field]: typedOver(t[field], words, channel[field]) }),
							}),
				Changed: ({ field, words }) => {
					const to = keptAs(field, words)
					const typed = $.model.typing[field]
					// an empty name is none to save: the board's is shown again; nor are words this
					// page already sent
					return channel === undefined ||
						to === channel[field] ||
						(field === "title" && to === "") ||
						(typed?._tag === "Typing" && to === typed.saw)
						? $.evolve({ typing: ({ [field]: _, ...t }) => t })
						: write(field, to)
				},
				// a pause in typing saves them too, and leaves the field as the person has it (not
				// over someone else's newer words: leaving the field asks the board, which says so)
				Paused: ({ field }) => pause(field),
				// theirs is kept and shown; the words refused go back in the field, or the newer
				// ones if the person has typed on since
				Overtaken: ({ field, words }) =>
					$.evolve({
						typing: (t) => ({
							...t,
							[field]: { _tag: "NotSaved" as const, words: t[field]?.words ?? words },
						}),
					}),
				// kept in the field with why, the next save still over what was shown as it began
				Refused: ({ field, words, was, reason }) =>
					$.evolve({
						typing: (t) => ({
							...t,
							[field]: {
								_tag: "NotKept" as const,
								words: t[field]?.words ?? words,
								saw: was,
								reason,
							},
						}),
					}),
				// hidden, the words typed in a field go at once (one field is typed in at a time)
				Shown: ({ visible }) => {
					const typing = visible
						? undefined
						: FIELDS.find((field) => $.model.typing[field]?._tag === "Typing")
					return (typing === undefined ? $.evolve({}) : pause(typing)).evolve({ visible })
				},
				// only while something here is new to the reader: the channel, and the replies
				// in its threads they follow, which read inline on this page
				Watched: () => {
					if (channel === undefined) {
						return $.model
					}
					// where they had looked is kept before any mark moves: once a visit
					const kept = { ...$.model, since: watched($.model.since, channel).visit }
					const replies = Option.getOrElse(stillOpen($.queries.threads), () => [])
						.filter((thread) => thread.channel === channel.id && thread.unread > 0)
						.map((thread) => SeeReplies.make({ top: thread.top }).pipe(Command.asNoop))
					const [first, ...rest] = replies
					return first === undefined ? kept : $.set(kept).run(first, ...rest)
				},
				// the channel is seen once its newest is, and not while its page is behind another
				SawNewest: () => {
					if (channel === undefined || !$.model.visible) {
						return $.model
					}
					// a mark the reader moved back (mark unread from a message) is kept while this stays open
					const { visit, mark } = watched($.model.since, channel)
					const kept = { ...$.model, since: visit }
					return mark
						? $.set(kept).run(
								SeeThread.make({ type: "channel", id: channel.id }).pipe(Command.asNoop),
							)
						: kept
				},
				Arrived: ({ last }) => {
					const to = $.props.id === null ? opening(liveOf($.queries.channels), last) : null
					return to === null
						? $.model
						: $.run(
								// in the place of Chat's own address, so Back leaves Chat
								Router.replace(AppRoute, AppRoute.Channel({ params: { id: to }, search: {} })).pipe(
									Command.asNoop,
								),
							)
				},
				ClickedArchive: ({ archived }) => archive(archived),
				ArchiveAnswered: ({ error }) => $.evolve({ archiving: AS_READ, error }),
				ClickedMute: ({ on }) =>
					channel === undefined
						? $.model
						: $.evolve({ error: null }).run(
								MuteChannel.make({ id: channel.id, on }).pipe(
									Command.match({
										onSuccess: () => ChatPageMessage.Edited({ error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatPageMessage.Edited({ error: failureText(failure) }),
									}),
								),
							),
				PickedProject: ({ project }) =>
					channel === undefined || (project === "" ? null : project) === channel.project
						? $.model
						: $.evolve({ error: null }).run(
								EditChannel.make({
									id: channel.id,
									field: "project",
									was: channel.project,
									to: project === "" ? null : project,
								}).pipe(
									Command.match({
										onSuccess: () => ChatPageMessage.Edited({ error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatPageMessage.Edited({ error: failureText(failure) }),
									}),
								),
							),
				PickedListener: ({ listener }) =>
					channel === undefined || (listener === "" ? null : listener) === channel.listener
						? $.model
						: $.evolve({ error: null }).run(
								EditChannel.make({
									id: channel.id,
									field: "listener",
									was: channel.listener,
									to: listener === "" ? null : listener,
								}).pipe(
									Command.match({
										onSuccess: () => ChatPageMessage.Edited({ error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatPageMessage.Edited({ error: failureText(failure) }),
									}),
								),
							),
				Edited: ({ error }) => $.evolve({ error }),
				ToggledDetails: ({ open }) => $.evolve({ details: open }),
				ClickedRename: () =>
					$.evolve({ details: true }).run(HtmlCommand.focus(NameField, () => Component.noop)),
			})
		},
		// a channel's tab says its "#" name, a direct conversation's who else is in it; Chat's own, Chat
		head: ({ props, queries }) => {
			const channel = Option.getOrElse(stillOpen(queries.channels), () => []).find(
				(each) => each.id === props.id,
			)
			const me = Option.getOrUndefined(stillOpen(queries.me))?.email ?? null
			const people = Option.getOrElse(stillOpen(queries.people), () => [])
			return [Head.title(channel === undefined ? "Chat" : channelLabel(channel, me, people))]
		},
		view: keptDrawn((h, model) => {
			const loaded = AsyncResult.isSuccess(h.queries.channels)
			const channels = Option.getOrElse(stillOpen(h.queries.channels), () => [])
			const read = channels.find((each) => each.id === h.props.id)
			// as the page shows it: archived at once, while its archive is on its way
			const channel =
				read === undefined
					? undefined
					: { ...read, archived: archivedShown(model.archiving, read.id, read.archived) }
			const projects = liveProjectsOf(h.queries.projects)
			const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
			const people = Option.getOrElse(stillOpen(h.queries.people), () => [])
			const live = channels.filter((each) => !each.archived)
			const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email ?? null
			const now = nowOf(h)
			const shared = new Set(
				Option.getOrElse(stillOpen(h.queries.shared), () => []).map((bot) => bot.id),
			)
			/** Who may be set to listen: the reader's bots and those shared with them, as the board has it. */
			const listeners = bots.filter(
				(bot) => bot.owner === me || shared.has(bot.id) || bot.id === channel?.listener,
			)
			/** What the bot set here does, and whom it answers where that is not everyone. */
			const answersHint = () => {
				const set = bots.find((bot) => bot.id === channel?.listener)
				if (set === undefined || !set.inKira || me === null) {
					return ANSWERS_HINT
				}
				if (set.owner !== me) {
					return AsyncResult.isSuccess(h.queries.shared) && !shared.has(set.id)
						? answersOthers(nameOf(people, set.owner))
						: ANSWERS_HINT
				}
				const own = Option.getOrElse(stillOpen(h.queries.hosted), () => []).find(
					(bot) => bot.id === set.id,
				)
				const sharing = own === undefined ? "Everyone" : sharingOf(own)._tag
				return sharing === "Mine"
					? ANSWERS_YOU
					: sharing === "People"
						? ANSWERS_CHOSEN
						: ANSWERS_HINT
			}
			/** A row of Chat's own list: a channel by its "#" and name, a direct one by who else is in it. */
			const row = (each: (typeof live)[number]) =>
				h.a
					.key(each.id)
					.attrs({ href: channelHref(each.id), ...sx(styles.row) })
					.children(
						each.direct
							? h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children(
									Avatar(
										h,
										{
											id: each.members.find((member) => member !== me) ?? each.id,
											name: directName(each.members, me, people),
										},
										16,
									),
								)
							: channelMark(h),
						h.span
							.attrs(sx(styles.rowName))
							.children(each.direct ? directName(each.members, me, people) : each.title),
						h.span.attrs(sx(styles.rowTopic)).children(each.description),
						// when it was last talked in, as the sidebar cannot say
						each.lastAt !== null && h.span.attrs(sx(styles.when)).children(ago(each.lastAt, now)),
						// a muted channel shows no count, as in the sidebar: it waits until you look
						each.muted
							? h.span.attrs(sx(styles.when)).children("Muted")
							: each.unread > 0 &&
									h.span
										.attrs({ "aria-label": `${each.unread} new`, ...sx(styles.count) })
										.children(String(each.unread)),
					)
			const named = live.filter((each) => !each.direct)
			const directs = live
				.filter((each) => each.direct)
				.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
			if (h.props.id === null && loaded) {
				// Chat's own page lists the channels: at phone width there is no sidebar beside it
				return Page(
					h,
					{ trail: [{ label: "Chat" }] },
					PageColumn(
						h,
						{ style: [styles.column, styles.home] },
						h.p
							.attrs(sx(styles.note, styles.homeNote))
							.children("Everyone in this workspace, people and bots, can read every channel."),
						// a phone has no sidebar beside the page: the page is it, with its search and its
						// two starts, so nothing waits behind the button that shows the sidebar
						h.div
							.key("phone")
							.attrs(sx(styles.phoneOnly))
							.children(
								ChatSidebar(h, {
									key: "chat-on-page",
									props: { current: null, onThreads: false, bare: true },
								}),
							),
						h.div
							.key("wide")
							.attrs({ "data-testid": "chat-lists", ...sx(styles.wideOnly) })
							.children(
								// none yet: a wide page's sidebar is beside it, with New channel in it; a phone's
								// page carries New channel itself, above
								live.length === 0 &&
									EmptyState(h, {
										title: "No channels yet",
										hint: "Make one with New channel.",
										density: "comfortable",
										// a whole page's empty sits where every page's does
										placement: "page",
									}),
								named.length > 0 &&
									h.nav
										.attrs({ "aria-label": "Channels", ...sx(styles.list) })
										.children(named.map(row)),
								// the reader's direct conversations, under their own heading: only their people read them
								directs.length > 0 &&
									h.nav
										.attrs({ "aria-label": "Direct messages", ...sx(styles.list) })
										.children(
											h.h2.attrs(sx(styles.listName)).children("Direct messages"),
											directs.map(row),
										),
							),
					),
				)
			}
			if (h.props.id === null || channel === undefined) {
				return Page(
					h,
					{ trail: [{ label: "Chat" }] },
					PageColumn(
						h,
						{ width: "narrow", style: styles.column },
						failedRead(h, "the channels", h.queries.channels),
						h.props.id !== null &&
							(AsyncResult.isInitial(h.queries.channels) ||
								AsyncResult.isWaiting(h.queries.channels))
							? h.p.attrs({ role: "status", ...sx(styles.note) }).children("Loading channel…")
							: loaded &&
									EmptyState(h, {
										title: "No channel like that",
										hint: "It may have been erased. The sidebar lists the channels there are.",
										density: "comfortable",
										// a whole page's empty sits where every page's does
										placement: "page",
									}),
					),
				)
			}
			const titleRefusal = refusalOf("title", model.typing.title)
			const descriptionRefusal = refusalOf("description", model.typing.description)
			return Page(
				h,
				{
					trail: [
						{ label: "Chat", href: chatHref() },
						{ label: channelLabel(channel, me, people) },
					],
					// a channel's name after its mark, as the sidebar marks it: its "#"
					current: channel.direct ? undefined : markedName(h, channel),
					// a record's toolbar, as every record's header is: its icons, then More
					beside: recordActions(
						h,
						channel.direct ? "Conversation" : "Channel",
						// what was said here, found: first among the icons
						[
							ChannelPins(h, { key: `pins:${channel.id}`, props: { channel: channel.id } }),
							ChannelFiles(h, { key: `files:${channel.id}`, props: { channel: channel.id } }),
							ChannelSearch(h, {
								key: `search:${channel.id}`,
								props: {
									channel: channel.id,
									title: channelLabel(channel, me, people),
								},
							}),
							...(channel.direct
								? directActions(h, {
										channel,
										me,
										people,
										open: model.details,
										looking: lookingOf(h),
										onToggle: (open) => ChatPageMessage.ToggledDetails({ open }),
										mute: ChatPageMessage.ClickedMute({ on: !channel.muted }),
										archive: ChatPageMessage.ClickedArchive({ archived: !channel.archived }),
									})
								: [
										// what the channel is for and its settings, a press away: the page is for what was said
										detailsButton(h, "settings"),
										Popover(h, {
											id: "channel-details",
											open: model.details,
											onToggle: (open) => ChatPageMessage.ToggledDetails({ open }),
											placement: "bottom-end",
											label: "Channel details",
											style: styles.details,
											children: [
												h.div
													.attrs({
														role: "group",
														"aria-label": "Channel settings",
														...sx(styles.settings),
													})
													.children(
														// its name and what it is for: each saved as its field is left
														h.div.attrs(sx(styles.about)).children(
															h.label
																.attrs({ for: "channel-title", ...sx(styles.topic) })
																.children("Name"),
															Input(h, { size: "sm" })
																.ref(NameField)
																.attrs({
																	id: "channel-title",
																	disabled: lookingOf(h) ? "" : undefined,
																	autocomplete: "off",
																	...(titleRefusal === undefined
																		? {}
																		: {
																				"aria-invalid": "true",
																				"aria-describedby": "channel-title-refused",
																			}),
																})
																.value(model.typing.title?.words ?? channel.title)
																.on("input", ({ value }) =>
																	ChatPageMessage.Typed({ field: "title", words: value }),
																)
																.on("change", ({ value }) =>
																	ChatPageMessage.Changed({ field: "title", words: value }),
																),
															// beside the field too: the page's line is behind this popover
															titleRefusal !== undefined &&
																h.p
																	.attrs({ id: "channel-title-refused", ...sx(styles.error) })
																	.children(titleRefusal),
														),
														h.div.attrs(sx(styles.about)).children(
															h.label
																.attrs({ for: "channel-description", ...sx(styles.topic) })
																.children("Description"),
															Textarea(h, { size: "sm" })
																.attrs({
																	id: "channel-description",
																	rows: "2",
																	placeholder: "What it is for",
																	disabled: channel.archived || lookingOf(h) ? "" : undefined,
																	...(descriptionRefusal === undefined
																		? {}
																		: {
																				"aria-invalid": "true",
																				"aria-describedby": "channel-description-refused",
																			}),
																})
																.value(model.typing.description?.words ?? channel.description)
																.on("input", ({ value }) =>
																	ChatPageMessage.Typed({ field: "description", words: value }),
																)
																.on("change", ({ value }) =>
																	ChatPageMessage.Changed({ field: "description", words: value }),
																),
															descriptionRefusal !== undefined &&
																h.p
																	.attrs({ id: "channel-description-refused", ...sx(styles.error) })
																	.children(descriptionRefusal),
														),
														// the project it is about: it shows on that project's page
														h.div.attrs(sx(styles.about)).children(
															h.label
																.attrs({ for: "channel-project", ...sx(styles.topic) })
																.children("About"),
															Select(h, { size: "sm" })
																.attrs({
																	id: "channel-project",
																	disabled: channel.archived || lookingOf(h) ? "" : undefined,
																})
																.on("change", ({ value }) =>
																	ChatPageMessage.PickedProject({ project: value }),
																)
																.children(
																	h.option
																		.key("none")
																		.attrs({
																			value: "",
																			selected: channel.project === null ? "" : undefined,
																		})
																		.children("No project"),
																	projects.map((project) =>
																		h.option
																			.key(project.id)
																			.attrs({
																				value: project.id,
																				selected: project.id === channel.project ? "" : undefined,
																			})
																			.children(project.title),
																	),
																),
														),
														// the bot that hears every top-level message a person posts here naming nobody: none
														// in a mirrored channel, where only its bridge posts them
														channel.bridged === null &&
															h.div.attrs(sx(styles.about)).children(
																h.label
																	.attrs({ for: "channel-listener", ...sx(styles.topic) })
																	.children(ANSWERS_HERE),
																Select(h, { size: "sm" })
																	.attrs({
																		id: "channel-listener",
																		"aria-describedby": "channel-listener-hint",
																		disabled: channel.archived || lookingOf(h) ? "" : undefined,
																	})
																	.on("change", ({ value }) =>
																		ChatPageMessage.PickedListener({ listener: value }),
																	)
																	.children(
																		h.option
																			.key("none")
																			.attrs({
																				value: "",
																				selected: channel.listener === null ? "" : undefined,
																			})
																			.children("None"),
																		listeners.map((bot) =>
																			h.option
																				.key(bot.id)
																				.attrs({
																					value: bot.id,
																					selected: bot.id === channel.listener ? "" : undefined,
																				})
																				.children(
																					`${bot.name === "" ? bot.client : bot.name} (${nameOf(people, bot.owner)})`,
																				),
																		),
																	),
																h.p
																	.attrs({ id: "channel-listener-hint", ...sx(styles.note) })
																	.children(answersHint()),
															),
													),
											],
										}),
										moreMenu(h, {
											channel,
											looking: lookingOf(h),
											rename: ChatPageMessage.ClickedRename(),
											mute: ChatPageMessage.ClickedMute({ on: !channel.muted }),
											archive: ChatPageMessage.ClickedArchive({ archived: !channel.archived }),
										}),
									]),
						],
					),
				},
				// the conversation takes the height that is left, and scrolls itself above its composer
				PageColumn(
					h,
					{ width: "reading", fills: true, style: [styles.column, styles.wide] },
					channel.bridged !== null &&
						h.p
							.attrs(sx(styles.note))
							.children(
								`Mirrored from ${mirroredFrom(channel.bridged)}: new messages come from there. Reply in a thread to join in.`,
							),
					// Restore beside the words, as an archived table's or doc's page has it: More has it too
					channel.archived &&
						h.div.attrs(sx(styles.archived)).children(
							ArchivedBanner(h, {
								what: channel.direct ? "conversation" : "channel",
								...(lookingOf(h)
									? {}
									: { restore: { pressed: ChatPageMessage.ClickedArchive({ archived: false }) } }),
							}),
						),
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
					// on the page, not only in Details: leaving a field may have shut it
					!channel.direct &&
						Field.literals.map((field) => {
							const refusal = refusalOf(field, model.typing[field])
							return refusal === undefined
								? null
								: h.p
										.key(field)
										.attrs({ role: "alert", ...sx(styles.error) })
										.children(refusal)
						}),
					h.div.attrs(sx(styles.conversation)).children(
						ThreadPanel(h, {
							key: `channel:${channel.id}`,
							props: {
								homeType: "channel",
								home: channel.id,
								archived: channel.archived,
								repliesOnly: channel.bridged !== null,
								...(channel.direct ? { to: directName(channel.members, me, people) } : {}),
								membersOnly: channel.direct,
								opening: openingOf(channel, me, people),
								// the board's mark until this visit keeps its own
								since: model.since?.channel === channel.id ? model.since.at : channel.seenAt,
								start: startOf({
									thread: h.props.thread,
									seenAt: channel.seenAt,
									unread: channel.unread,
								}),
								// only where the address holds it: elsewhere the panel keeps it
								...(h.props.thread === undefined ? {} : { thread: h.props.thread }),
							},
							onEmit: only({ SawNewest: () => ChatPageMessage.SawNewest() }),
						}),
					),
				),
			)
		}),
	})
	.pipe(
		// each of these names its write with a fresh key
		Component.provide(EditChannel.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
		Component.provide(SeeThread.layer),
		Component.provide(MuteChannel.layer),
		Component.provide(SeeReplies.layer),
	)
