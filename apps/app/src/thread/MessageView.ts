import type { BotName } from "@kira/board/Bots"
import type { File as StoredFile } from "@kira/board/Files"
import { SHOWN_PICTURES } from "@kira/board/Files"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { Component, Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import { CodeChip, SessionPullChip } from "../CodeChips.ts"
import { ago } from "../Dates.ts"
import type { Actor } from "../Issue.ts"
import { keyRuns } from "../KeyLinks.ts"
import { nameOf, peopleOf } from "../Kira.ts"
import { NamedBotFace } from "../bots/NamedFace.ts"
import { addressToTellApart, isBot, mentionedBotsOf, typedMentions } from "../Mentions.ts"
import { OUTSIDE_TOOL_NOTE, OutsideMark, readTitle, UNTRUSTED_TITLE } from "../Outside.ts"
import { automationRunHref, messageAnchor } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { FileList } from "../ui/uicontext/components/FileList.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { MentionMenu, namingField } from "../ui/uicontext/components/MentionMenu.ts"
import type { NameOffered } from "../ui/uicontext/components/MentionMenu.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { ReactionPicker, Reactions } from "../ui/uicontext/components/Reactions.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, elevation, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { namingOf } from "./EditNaming.ts"
import type { Editing } from "./EditNaming.ts"
import { ThreadMessage } from "./Messages.ts"
import { fileHref, picturesOf } from "./PictureViewer.ts"
import { Said } from "./Said.ts"
import type { Message } from "./Messages.ts"
import { stillOpen } from "../StillOpen.ts"

// One message of a thread as it is drawn: who said it and when, its words with mentions, keys
// and code as links, its files, its emoji, and what its reader may do with it.

/** The name of a message's More menu, apart from its page's own More. */
export const MESSAGE_MORE = "More actions"
/** The values of a message's More menu's items. */
const MORE = {
	session: "session",
	link: "link",
	pin: "pin",
	unpin: "unpin",
	unseen: "unseen",
	retract: "retract",
} as const

/** A pointer that can hover: a message's actions may wait to be wanted. */
const HOVERS = "@media (hover: hover) and (pointer: fine)"
/** A thread with room for a toolbar over a message's top end; narrower, it stays a row. */
const FLOAT = "@container thread (min-width: 360px)"

const styles = stylex.create({
	// the toolbar floats over its top edge where a pointer can hover
	message: { position: "relative", display: "flex", gap: 8, alignItems: "flex-start" },
	reply: { marginInlineStart: 24 },
	// a message that follows its author's last one sits close under it
	follows: { marginBlockStart: -8 },
	// over a message pinned to its channel: who kept it in view
	pinnedBy: { fontSize: font.meta, color: color.accent, fontWeight: 500 },
	edited: { order: 1, fontSize: font.meta },
	// the time of a message that follows, in the avatar's column. A time ("11:18") is wider than
	// the avatar: what does not fit spills toward the words, never out of the column's start, where
	// the edge of the scrolling list cuts it off. The font's own figures, narrower than tabular
	// ones: one time shows at a time, with no column of them to line up.
	gutter: {
		flexShrink: 0,
		inlineSize: 20,
		paddingBlockStart: 3,
		// a line of text set to its end: one that fits sits by the words, one too wide runs on
		// past the column's end (a line never overflows at its start)
		display: "block",
		textAlign: "end",
		whiteSpace: "nowrap",
		fontSize: font.xxs,
		color: color.muted,
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover")]: 1,
			[stylex.when.ancestor(":focus-within")]: 1,
		},
	},
	content: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	// what does not fit beside the name goes under it, whole
	meta: { display: "flex", flexWrap: "wrap", columnGap: 8, alignItems: "baseline" },
	author: { fontWeight: 500, overflowWrap: "anywhere" },
	muted: { color: color.muted },
	runLink: {
		color: "inherit",
		textDecoration: { default: "none", ":hover": "underline", ":focus-visible": "underline" },
	},
	body: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
	// a finger gets 44px around an issue's key (KeyLinks.ts), 11px of it under the last line: without
	// this room the row of actions under the words took those taps
	keyed: { paddingBlockEnd: { default: 0, "@media (pointer: coarse)": 11 } },
	actions: { display: "flex", gap: 4 },
	/**
	 * What its reader may do with a message: a row under it. `floating` lifts it, with a pointer that
	 * hovers and a thread wide enough, to the message's own top end, shown while the message is
	 * hovered or holds the focus, so a thread reads as words; on a touch screen or in a narrow thread
	 * (a side panel, a drawer) it stays a row, always there.
	 */
	toolbar: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.xxs },
	/**
	 * On a touch screen a message's actions wait for a tap on it (the message takes the focus), as a
	 * hover would: a row of buttons under every message made a channel on a phone mostly buttons.
	 */
	tapped: {
		// the shown cases sit inside the media entry: beside it, an at-rule outweighs a pseudo-class
		// and the row never came back (seen on a stage at 390)
		display: {
			default: "flex",
			"@media (pointer: coarse)": {
				default: "none",
				[stylex.when.ancestor(":focus-within")]: "flex",
				":has(:popover-open)": "flex",
			},
		},
	},
	floating: {
		position: { default: "static", [FLOAT]: { default: "static", [HOVERS]: "absolute" } },
		// inside the message's own box, never up over the one before it (its reactions, its last
		// line): there the bar read as that message's, and Retract sat beside the wrong words
		insetBlockStart: 0,
		insetInlineEnd: 0,
		zIndex: 1,
		padding: { default: 0, [FLOAT]: { default: 0, [HOVERS]: space.xxs } },
		borderWidth: { default: 0, [FLOAT]: { default: 0, [HOVERS]: 1 } },
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			[FLOAT]: { default: "transparent", [HOVERS]: color.panel },
		},
		boxShadow: { default: "none", [FLOAT]: { default: "none", [HOVERS]: elevation.raised } },
		opacity: {
			default: 1,
			[FLOAT]: { default: 1, [HOVERS]: 0 },
			[stylex.when.ancestor(":hover")]: { default: null, [FLOAT]: { default: null, [HOVERS]: 1 } },
			[stylex.when.ancestor(":focus-within")]: {
				default: null,
				[FLOAT]: { default: null, [HOVERS]: 1 },
			},
			// a popup of its own is open (the emoji picker, More): it stays while the pointer leaves
			// the message on its way there, as focus in the popup is not focus within the bar
			":has(:popover-open)": { default: null, [FLOAT]: { default: null, [HOVERS]: 1 } },
		},
		// hidden, it takes no pointer: an unseen bar over the next message's words does not hover
		// its own message instead of the one pointed at
		pointerEvents: {
			default: "auto",
			[FLOAT]: { default: "auto", [HOVERS]: "none" },
			[stylex.when.ancestor(":hover")]: {
				default: null,
				[FLOAT]: { default: null, [HOVERS]: "auto" },
			},
			[stylex.when.ancestor(":focus-within")]: {
				default: null,
				[FLOAT]: { default: null, [HOVERS]: "auto" },
			},
			":has(:popover-open)": { default: null, [FLOAT]: { default: null, [HOVERS]: "auto" } },
		},
	},

	edit: {
		font: "inherit",
		color: "inherit",
		backgroundColor: "transparent",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
		padding: 6,
		resize: "vertical",
		minHeight: 60,
		// as long as its words, so a long message is read whole as it is rewritten, not through two lines
		fieldSizing: "content",
		maxHeight: "60vh",
	},
	files: { display: "flex", flexDirection: "column", gap: 6, marginBlockStart: 4 },
	sessions: { display: "flex", flexWrap: "wrap", gap: 6, marginBlockStart: 4 },
	pictures: { display: "flex", flexWrap: "wrap", gap: 6 },
	// a button with nothing of its own to show: the picture is the whole of it
	thumbnail: {
		display: "block",
		padding: 0,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: "transparent",
		cursor: "zoom-in",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 2,
	},
	picture: {
		display: "block",
		maxWidth: 240,
		maxHeight: 160,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		objectFit: "cover",
	},
})

/**
 * Who wrote a message, as a reader of the thread asks it: a bot the page can name is the writer
 * (its face and its name, the one its mention reads as), never its person; anything else is the
 * author, as before. What a bot did for its person stays in the history ("Ada via Claude").
 */
export const writerOf = (
	actors: ReadonlyArray<Actor>,
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
	message: { readonly author: string; readonly by: string },
): { readonly name: string; readonly bot: boolean } => {
	const bot = message.by === message.author ? undefined : people.find((p) => p.email === message.by)
	if (bot !== undefined && isBot(message.by)) {
		return { name: bot.name, bot: true }
	}
	const member = people.find((p) => p.email === message.author)
	const address = member === undefined ? undefined : addressToTellApart(member, people)
	const name = nameOf(actors, message.author)
	return { name: address === undefined ? name : `${name} (${address})`, bot: false }
}

export const namedIn = (queries: {
	readonly people: Parameters<typeof peopleOf>[0]
	readonly named: AsyncResult.AsyncResult<ReadonlyArray<BotName>, unknown>
	/** who reads, where the page knows: their own bots are then named by their app alone */
	readonly me?: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
}) => {
	const people = peopleOf(queries.people)
	return [
		...people,
		...mentionedBotsOf(
			people,
			Option.getOrElse(stillOpen(queries.named), () => []),
			queries.me === undefined ? undefined : Option.getOrUndefined(stillOpen(queries.me))?.email,
		),
	]
}

/** What every message in a thread is shown with. */
export interface Shown {
	readonly actors: ReadonlyArray<Actor>
	/** the members and connected bots, for showing a mention by name */
	readonly people: ReturnType<typeof namedIn>
	readonly me: string | undefined
	readonly editing: Editing | null
	/** what "@" or "#" offers at the caret of the box it is rewritten in */
	readonly offered: ReadonlyArray<NameOffered>
	/** the workspace's key prefixes, now and before, for links to issues named in a message */
	readonly prefixes: ReadonlyArray<string>
	/** the message whose emoji picker is open */
	readonly picking: string | null
	/** the shell's shared time, for "5m ago" */
	readonly now: number | null
	/**
	 * What a message here is called where it offers to start a Code session with its words, said
	 * in the offer's hint; null where it does not. A comment on a doc, a design or a whiteboard
	 * does not: it is about what is on the page, not work for the code. Nor does a message only its
	 * channel's people read: a session is the whole workspace's to read.
	 */
	readonly offersCode: "message" | "comment" | null
	/**
	 * The thread's home is archived: its messages are read, not changed. They offer no actions
	 * and their reactions read only, as the board refuses every change there until it is restored.
	 */
	readonly homeArchived: boolean
	/** the reader may only look: they copy a link and mark what they have read, no more */
	readonly looking: boolean
	/** the messages are a channel's: each may be pinned to it, or have its pin taken off */
	readonly inChannel: boolean
}

/**
 * A message's files: pictures as thumbnails that open the viewer on them (see PictureViewer),
 * anything else as a row that opens the file.
 */
const filesView = (h: Html.H<ThreadMessage>, message: string, files: ReadonlyArray<StoredFile>) => {
	const shown = files.filter((file) => !file.archived)
	const pictures = picturesOf(files)
	// the kinds the server serves to be shown: any other would be a thumbnail that only downloads
	const others = shown.filter((file) => !SHOWN_PICTURES.has(file.kind))
	return (
		shown.length > 0 &&
		h.div.attrs(sx(styles.files)).children(
			pictures.length > 0 &&
				h.div.attrs(sx(styles.pictures)).children(
					pictures.map((file, index) =>
						h.button
							.key(file.id)
							.attrs({
								type: "button",
								"aria-label": `View ${file.name}`,
								title: file.name,
								...sx(styles.thumbnail),
							})
							.on("click", ThreadMessage.OpenedPicture({ message, index }))
							.children(
								h.img.attrs({
									src: fileHref(file),
									alt: file.name,
									loading: "lazy",
									...sx(styles.picture),
								}),
							),
					),
				),
			others.length > 0 &&
				FileList(h, {
					label: "Files",
					files: others.map((file) => ({
						id: file.id,
						name: file.name,
						size: file.size,
						href: fileHref(file),
					})),
				}),
		)
	)
}

/** A moment's time of day as short as the locale writes it: "10:42", with no "AM". */
const clockOf = (at: number) =>
	new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
		.formatToParts(at)
		.filter(
			(part) =>
				part.type === "hour" ||
				part.type === "minute" ||
				(part.type === "literal" && part.value.trim() !== ""),
		)
		.map((part) => part.value)
		.join("")

/** The box a message is rewritten in: one at a time in a thread. */
export const EditBox = Html.ref("MessageView.edit", "textarea")

/** The edit box takes focus as it opens, with the caret after the words. */
const FocusEdit = /* @__PURE__ */ Mount.make(
	"MessageView.FocusEdit",
	{ args: {} },
	(node: HTMLTextAreaElement) =>
		Effect.sync(() => {
			node.focus({ preventScroll: true })
			node.setSelectionRange(node.value.length, node.value.length)
		}).pipe(Effect.as(Component.noop)),
)

/** The box a posted message is rewritten in, with the names "@" and "#" offer under its caret. */
const editView = (
	h: Html.H<ThreadMessage>,
	message: Message,
	editing: Editing,
	offered: ReadonlyArray<NameOffered>,
) => {
	const field = `edit-${message.id}`
	const list = `edit-names-${message.id}`
	const naming = namingOf(editing)
	const lit =
		editing.menu._tag === "Offered" ? Math.min(editing.menu.active, offered.length - 1) : 0
	return h.form
		.attrs(sx(styles.content))
		.on("submit", () => ThreadMessage.SavedEdit({ id: message.id, was: message.body }), {
			preventDefault: true,
		})
		.children(
			h.textarea
				.ref(EditBox)
				.attrs({
					id: field,
					"aria-label": "Message",
					...namingField(list, offered.length, lit),
					...sx(styles.edit),
				})
				// opened by Edit or by ↑ in the box below: the words are ready to change
				.onMount(FocusEdit())
				.value(editing.body)
				.on("input", ({ value, selectionStart }) =>
					ThreadMessage.TypedEdit({ body: value, caret: selectionStart }),
				)
				.on("selectionchange", ({ selectionStart }) =>
					ThreadMessage.MovedEditCaret({ caret: selectionStart }),
				)
				// the names offered take the keys first. Then Enter saves, as sending does in the box
				// below; Shift+Enter starts a new line; Escape leaves it as it was
				.on(
					"keydown",
					({ key, shift, composing }) => {
						if (composing) {
							return undefined
						}
						if (offered.length > 0) {
							if (key === "ArrowDown") {
								return ThreadMessage.MovedEditName({ by: 1 })
							}
							if (key === "ArrowUp") {
								return ThreadMessage.MovedEditName({ by: -1 })
							}
							if ((key === "Enter" && !shift) || key === "Tab") {
								return ThreadMessage.PickedEditName({ index: lit })
							}
							if (key === "Escape") {
								return ThreadMessage.DismissedEditNames()
							}
						}
						return key === "Enter" && !shift
							? ThreadMessage.SavedEdit({ id: message.id, was: message.body })
							: key === "Escape"
								? ThreadMessage.CanceledEdit()
								: undefined
					},
					{ preventDefault: true },
				),
			naming !== null &&
				offered.length > 0 &&
				MentionMenu(h, {
					id: list,
					field,
					from: naming.from,
					items: offered,
					active: lit,
					pick: (index) => ThreadMessage.PickedEditName({ index }),
				}),
			h.div
				.attrs(sx(styles.actions))
				.children(
					Button(h, { size: "sm", tone: "accent", type: "submit" }).children("Save"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", ThreadMessage.CanceledEdit())
						.children("Cancel"),
				),
		)
}

export const messageView = (
	h: Html.H<ThreadMessage>,
	message: Message,
	{
		actors,
		people,
		me,
		editing,
		offered,
		prefixes,
		picking,
		now,
		offersCode,
		homeArchived,
		looking,
		inChannel,
	}: Shown,
	isReply: boolean,
	canReply: boolean,
	/** on a doc's comment thread: whether it is settled; undefined where a thread is never settled */
	resolved?: boolean,
	/** said by the same person just after their last message: it reads as one with it, without its own head */
	follows = false,
) => {
	const mine = me !== undefined && message.by === me
	// what it was written for answers for it: a person takes down what their own agent wrote
	const answers = me !== undefined && (message.by === me || message.author === me)
	const writer = writerOf(actors, people, message)
	const author = writer.name
	// a bot the page cannot name (one since disconnected) is "Ada via a bot"; a bot it can is the
	// writer itself, so no "via" follows its name
	const via =
		message.by === message.author || writer.bot
			? null
			: (actors.find((actor) => actor.email === message.by)?.via ?? "a bot")
	const run = message.run ?? null
	const ghost = { size: "sm", emphasis: "ghost" } as const
	return h.article
		.key(`message:${message.id}`)
		.attrs({
			// a scrolling list keeps its place by it, whatever is read in above
			"data-anchor": "",
			// a link to a thread lands on it
			id: messageAnchor(message.id),
			"aria-label": `${author}'s message`,
			// a tap on it holds the focus, which shows its actions on a touch screen
			tabindex: "-1",
			...sx(
				stylex.defaultMarker(),
				styles.message,
				isReply && styles.reply,
				follows && styles.follows,
			),
		})
		.children(
			follows
				? // the time it was said, where the avatar would be, while the pointer or focus is on it
					h.time
						.attrs({ dateTime: new Date(message.createdAt).toISOString(), ...sx(styles.gutter) })
						.children(clockOf(message.createdAt))
				: writer.bot
					? Avatar(h, { id: message.by, name: author, agent: true }, 20)
					: Avatar(h, { id: message.author, name: author }, 20),
			h.div.attrs(sx(styles.content)).children(
				// a message pinned to its channel says who pinned it
				inChannel &&
					message.pinned === true &&
					!message.archived &&
					h.span
						.attrs(sx(styles.pinnedBy))
						.children(
							message.pinnedBy === undefined
								? "Pinned"
								: `Pinned by ${nameOf(actors, message.pinnedBy)}`,
						),
				!follows &&
					h.div.attrs(sx(styles.meta)).children(
						h.span
							.attrs(sx(styles.author))
							.children(
								via === null ? author : `${author} via `,
								via !== null &&
									isBot(message.by) &&
									NamedBotFace(h, { key: `by:${message.id}`, props: { bot: message.by } }),
								via,
							),
						// posted by an automation's run: which, as an issue's activity names it (KIR-1388)
						run !== null &&
							h.span.attrs(sx(styles.muted)).children(
								"via automation ",
								h.a
									.attrs({
										href: automationRunHref(run.automation, run.number),
										...sx(styles.runLink),
									})
									.children(`${run.title}, run ${run.number}`),
							),
						h.span
							.attrs({
								...(message.outsideWhy === "holdsTool"
									? { title: OUTSIDE_TOOL_NOTE, "aria-description": OUTSIDE_TOOL_NOTE }
									: {}),
								...sx(styles.muted),
							})
							.children(
								`${ago(message.createdAt, now)}${message.editedAt !== null && !message.archived ? " · edited" : ""}`,
							),
						message.outside === true &&
							message.outsideWhy !== "holdsTool" &&
							(message.outsideWhy === "untrusted"
								? OutsideMark(h, UNTRUSTED_TITLE, "not trusted")
								: typeof message.outsideRead === "string"
									? OutsideMark(h, readTitle(message.outsideRead))
									: OutsideMark(h)),
					),
				follows &&
					message.editedAt !== null &&
					!message.archived &&
					h.span.attrs(sx(styles.muted, styles.edited)).children("edited"),
				message.archived
					? h.p.attrs(sx(styles.body, styles.muted)).children("This message was deleted.")
					: editing?.id === message.id
						? editView(h, message, editing, offered)
						: h.div
								.attrs(
									sx(
										styles.body,
										keyRuns(message.body, prefixes).some(({ key }) => key) && styles.keyed,
									),
								)
								.children(
									Said(h, message.body, {
										people,
										key: message.id,
										prefixes,
										broadcasts: inChannel,
									}),
								),
				!message.archived && filesView(h, message.id, message.files ?? []),
				// what came of asking here: the Code sessions started from this message, as they stand now
				!message.archived &&
					(message.sessions ?? []).length > 0 &&
					h.div
						.attrs({ role: "group", "aria-label": "Sessions started here", ...sx(styles.sessions) })
						.children(
							...(message.sessions ?? []).flatMap((id) => [
								CodeChip(h, { key: `asked:${message.id}:${id}`, props: { kind: "Session", id } }),
								// and what came of it on the code host
								SessionPullChip(h, { key: `pull:${message.id}:${id}`, props: { id } }),
							]),
						),
				// the chips, with the picker after them; with none yet the picker sits in the toolbar
				// not while the message is being edited: its reactions (and their picker, which the press on
				// Edit opened over the editor) come back with the edited message
				!message.archived &&
					editing?.id !== message.id &&
					(message.emoji ?? []).length > 0 &&
					Reactions(h, {
						reactions: (message.emoji ?? []).map(({ emoji, members }) => ({
							emoji,
							count: members.length,
							mine: me !== undefined && members.includes(me),
							names: members.map((member) => nameOf(actors, member)),
						})),
						onToggle: (emoji, on) => ThreadMessage.PickedEmoji({ id: message.id, emoji, on }),
						...(homeArchived || looking ? { can: [] } : {}),
						picker: {
							id: `emoji-${message.id}`,
							open: picking === message.id,
							onToggle: (open) => ThreadMessage.ToggledPicker({ id: message.id, open }),
						},
					}),
				editing?.id !== message.id &&
					!homeArchived &&
					h.div
						.attrs({
							role: "toolbar",
							"aria-label": "Message actions",
							...sx(styles.toolbar, styles.floating, styles.tapped),
						})
						.children(
							!looking &&
								!message.archived &&
								(message.emoji ?? []).length === 0 &&
								ReactionPicker(h, {
									id: `emoji-${message.id}`,
									open: picking === message.id,
									onToggle: (open) => ThreadMessage.ToggledPicker({ id: message.id, open }),
									onPick: (emoji, on) => ThreadMessage.PickedEmoji({ id: message.id, emoji, on }),
								}),
							canReply &&
								!message.archived &&
								Button(h, ghost)
									.on("click", ThreadMessage.ClickedReply({ id: message.id }))
									.children("Reply"),
							!looking &&
								resolved !== undefined &&
								Button(h, ghost)
									.on(
										"click",
										ThreadMessage.ClickedResolve({ id: message.id, resolved: !resolved }),
									)
									.children(resolved ? "Reopen" : "Resolve"),
							mine &&
								!looking &&
								!message.archived &&
								Button(h, ghost)
									.on(
										"click",
										ThreadMessage.ClickedEdit({
											id: message.id,
											body: typedMentions(message.body, people, inChannel),
										}),
									)
									.children("Edit"),
							// a retracted message is brought back with a button of its own: nothing else is
							// offered on it, so there is no menu. Retracting waits behind More, so the row
							// of actions does not wrap in a narrow thread
							answers &&
								!looking &&
								message.archived &&
								Button(h, ghost)
									.on(
										"click",
										ThreadMessage.ClickedRetract({ id: message.id, archived: message.archived }),
									)
									.children("Undo"),
							// what is not done every minute, last, behind More: starting a session spends
							// model time, so it is not one slip of the pointer away
							!message.archived &&
								Menu(h, {
									key: `more-${message.id}`,
									props: {
										label: MESSAGE_MORE,
										iconOnly: true,
										emphasis: "ghost",
										size: "sm",
										align: "end",
										entries: [
											...(inChannel && !looking
												? [
														{
															_tag: "Item" as const,
															value: message.pinned ? MORE.unpin : MORE.pin,
															label: message.pinned ? "Unpin" : "Pin to channel",
															description: message.pinned
																? "Takes it off the channel's pinned messages"
																: "Keeps it in view at the top of the channel",
														},
													]
												: []),
											...(inChannel
												? [
														{
															_tag: "Item" as const,
															value: MORE.unseen,
															label: "Mark unread from here",
															description: "This message and what follows read as new again",
														},
													]
												: []),
											{
												_tag: "Item" as const,
												value: MORE.link,
												label: "Copy link",
												description: "An address that lands on this message",
											},
											...(answers && !looking
												? [
														{
															_tag: "Item" as const,
															value: MORE.retract,
															label: "Delete",
															description: "Takes it off the thread; Undo brings it back",
														},
													]
												: []),
											...(offersCode !== null && !looking && message.body.trim() !== ""
												? [
														{
															_tag: "Item" as const,
															value: MORE.session,
															label: "Start a session",
															// a message's words as a Code session's first
															description: `From this ${offersCode}'s words`,
														},
													]
												: []),
										],
									},
									onEmit: only({
										RequestedPick: ({ value }) =>
											value === MORE.session
												? ThreadMessage.PickedStartSession({ id: message.id })
												: value === MORE.link
													? ThreadMessage.PickedCopyLink({ id: message.id })
													: value === MORE.unseen
														? ThreadMessage.PickedUnseen({ id: message.id })
														: value === MORE.retract
															? ThreadMessage.ClickedRetract({ id: message.id, archived: false })
															: value === MORE.pin || value === MORE.unpin
																? ThreadMessage.PickedPin({
																		id: message.id,
																		on: value === MORE.pin,
																	})
																: undefined,
									}),
								}),
						),
			),
		)
}
