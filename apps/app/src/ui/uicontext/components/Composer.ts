import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui"
import { canDictate, hear, saidAfter, withSaid } from "./Dictation.ts"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Actor } from "./domain/Actor.ts"
import { Outcome, refusalOf } from "./domain/Outcome.ts"
import { buttonStyle } from "./Button.ts"
import { InlineNotice } from "./InlineNotice.ts"
import { Kbd } from "./Kbd.ts"
import { sx } from "./Sx.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"
import { touchArea } from "./touch.stylex.ts"
import { closedEmoji, emojiMatches, emojiQuery, insertEmoji } from "./Emoji.ts"
import { Format, FormatBar, formatOfKey, formatSelection } from "./FormatBar.ts"
import { KeepDraft, keptDraftLayer, ReadDraft } from "./KeptDraft.ts"
import { insertNamed, mentionMatches, mentionSegments, mentionsIn, namingAt } from "./Mention.ts"
import {
	LitInSight,
	MENTION_LIST,
	NameOffered,
	nameKeys,
	nameRows,
	personOffered,
} from "./MentionMenu.ts"
import { isElement } from "./Nodes.ts"
import { PRESS_CONTROLS } from "./PressControls.ts"
import { makeRequestNonce } from "./RequestNonce.ts"
import { ReceiveFiles } from "./upload/Receive.ts"
import type { Received } from "./upload/Receive.ts"

// K-COMPOSER: where a person writes to an agent or a channel. Enter sends, Shift+Enter starts a new
// line. Typing "@" offers the people and agents in `mentionables`; the picked name shows as a chip in
// the text, and `Sent` lists who the message mentions. Attached files show as previews (a thumbnail
// for an image) until the message is sent. While the agent runs (`running`), the send button turns
// into Stop until the person writes again; while it's busy, a message is queued instead (where the
// product queues). When the person can't send (a usage limit, no access), the composer says why
// instead of failing on send.
//
// In a chat, "#" offers the channels in `channels` and ":" offers emoji by name (":tada" → 🎉), Up in
// an empty field asks to edit the person's last message (`RequestedEditLast`), and `Drafted` reports
// the text as it changes. With `draftKey` the composer keeps the draft itself, in the tab's session
// storage under that key: it comes back when a composer with the key is drawn again (a reload, the
// channel opened again) and is let go of once the message is sent.
//
// With `outcome` (the app answers each send), the box empties the moment a message is sent and
// takes the next words at once: "Sending…" shows beside Send if it is slow (with `arrived`, its words too), and Send waits
// until the answer comes (one message on its way at a time; the box stays open for the next).
// Refused, the words go back into the box if it is still empty; if new words were written, the
// refused ones are offered to put back, before the new ones, so neither is lost. An offer stays,
// whatever is sent meanwhile, until the person puts it back or discards it.
// In a thread, `broadcast` adds a checkbox that sends the reply to the channel too.

/** A file the person attached: plain facts about it, and a preview URL for an image. */
export const ComposerFile = Schema.Struct({
	/** unique within the composer: `Attached.added` pairs it with its `File`, and `Sent.files` names it */
	id: Schema.String,
	name: Schema.String,
	size: Schema.Finite,
	type: Schema.String,
	/** an object URL for an image's thumbnail, or null */
	preview: Schema.NullOr(Schema.String),
})
export type ComposerFile = typeof ComposerFile.Type

/** A channel "#" offers: its id, and the name people type. */
export const ComposerChannel = Schema.Struct({ id: Schema.String, name: Schema.String })
export type ComposerChannel = typeof ComposerChannel.Type

/** A file the browser handed over, with its thumbnail URL when it's an image. */
const IncomingFile = Schema.Struct({
	file: Schema.instanceOf(File),
	preview: Schema.NullOr(Schema.String),
})

/** A slash command the composer offers when the message starts with "/". */
export const ComposerCommand = Schema.Struct({
	/** typed after the slash: "summarize" */
	name: Schema.String,
	/** what it does, in a few words: "Summarize this thread" */
	description: Schema.optional(Schema.String),
	/** what may be written after it: "[what to look at]" */
	hint: Schema.optional(Schema.String),
	/** the group it stands in, under that name: those of a group come one after another */
	group: Schema.optional(Schema.String),
	/** words it stands for: picked, they take its place in the box, to change before they are sent */
	text: Schema.optional(Schema.String),
})
export type ComposerCommand = typeof ComposerCommand.Type

const ComposerMessage = UiSchema.TaggedEnum({
	/** the draft kept under `draftKey`, read as the composer is drawn ("" for none) */
	RestoredDraft: { text: Schema.String },
	/** the messages kept as sent and not yet confirmed (see `sendingKept`), as read back */
	RestoredSending: { text: Schema.String },
	/** a message has been on its way for longer than a send takes (see `arrived`) */
	GrewSlow: { request: Schema.String },
	/** words offered or put back, as maybe not sent, are among those that arrived */
	FoundArrived: {},
	/** the browser went offline or came back */
	ChangedConnection: { online: Schema.Boolean },
	/**
	 * `draftKey` changed: the person became known, or the words go elsewhere now. The draft kept under the
	 * new one is read; words in the box already are kept there, and no more under the one before
	 */
	ChangedDraftKey: { before: Schema.NullOr(Schema.String) },
	ChangedDraft: {
		text: Schema.String,
		caret: Schema.optional(Schema.NullOr(Schema.Finite)),
		/** where the selection ends, when words are selected */
		end: Schema.optional(Schema.NullOr(Schema.Finite)),
	},
	MovedCaret: {
		caret: Schema.NullOr(Schema.Finite),
		end: Schema.optional(Schema.NullOr(Schema.Finite)),
	},
	/** a format of the formatting bar or its keys, over the selection `from`..`to` */
	Formatted: { kind: Format, from: Schema.Finite, to: Schema.Finite },
	ChangedMode: { mode: Schema.String },
	/** `interrupts`: Stop and send, the agent's run is stopped, then this message goes */
	SubmittedDraft: {
		interrupts: Schema.optional(Schema.Boolean),
		/** `how`: with `whileRunning`, the one it is sent as: steering the turn it is in, or waiting for it */
		how: Schema.optional(Schema.Literals(["steer", "queue"])),
	},
	SettledSubmission: { outcome: Outcome },
	PickedFiles: { files: Schema.Array(IncomingFile) },
	PastedFiles: { files: Schema.Array(IncomingFile) },
	DroppedFiles: { files: Schema.Array(IncomingFile) },
	DraggedFilesIn: {},
	DraggedFilesOut: {},
	ClickedRemoveFile: { index: Schema.Finite },
	/** an image's thumbnail couldn't be drawn (a damaged or unsupported file): show its tile instead */
	FailedPreview: { file: Schema.String },
	PressedMentionKey: { key: Schema.String },
	PickedMention: { index: Schema.Finite },
	PickedChannel: { name: Schema.String },
	PickedEmoji: { emoji: Schema.String },
	PressedEditLastKey: {},
	ToggledBroadcast: { checked: Schema.Boolean },
	PickedCommand: { index: Schema.Int },
	ClickedStop: {},
	/** Escape in an empty field while the agent runs */
	PressedStopKey: {},
	/** the mic: starts dictation, or stops it */
	ClickedDictate: {},
	HeardWords: { text: Schema.String, final: Schema.Boolean },
	EndedDictation: { why: Schema.NullOr(Schema.String) },
	/** the words of a refused send, offered beside new ones: put them back in the box */
	/** which of the offers: back into the box, or let go of */
	ClickedPutBack: { at: Schema.Int },
	ClickedDiscard: { at: Schema.Int },
	/** the app gave words back (`given`): they go before what is written, with the caret after them */
	GaveWords: { text: Schema.String, after: Schema.optional(Schema.Boolean) },
	/** Up or Down where `recall` walks: the message before the one shown, or the one after it */
	Recalled: { older: Schema.Boolean },
})

/** What the composer asks of the app. */
export const ComposerEvents = UiSchema.TaggedEnum({
	/** the person sent what they wrote, with the chosen mode; `queued` while the agent is busy */
	Sent: {
		text: Schema.String,
		mode: Schema.NullOr(Schema.String),
		queued: Schema.Boolean,
		request: Schema.optional(Schema.String),
		/**
		 * Names the message, not the attempt: the same through every send of the same words after one
		 * that did not get an answer, so the app can make them one message. A `request` is each send's.
		 */
		id: Schema.optional(Schema.String),
		/** who the message mentions by "@Name", from `mentionables` */
		mentions: Schema.optional(Schema.Array(Actor)),
		/** the attached files, by the ids `Attached.added` gave their `File`s */
		files: Schema.optional(Schema.Array(ComposerFile)),
		/** the slash command the message starts with, from `commands`: "summarize" */
		command: Schema.optional(Schema.String),
		/** in a thread with `broadcast`: send the reply to the channel too */
		broadcast: Schema.optional(Schema.Boolean),
		/** sent with Stop and send: the run in progress is to be stopped first, then this goes */
		interrupts: Schema.optional(Schema.Boolean),
		/** with `whileRunning`, sent while the agent worked: steering its turn, or waiting for it to end */
		how: Schema.optional(Schema.Literals(["steer", "queue"])),
	},
	/**
	 * The attachments changed: picked, pasted, dropped or removed. `files` is the list now, and
	 * `added` hands over the new `File`s, to upload or keep until `Sent` names them.
	 */
	Attached: {
		/** Files that are still needed by pending, queued or refused messages outside the draft. */
		retained: Schema.optional(Schema.Array(Schema.String)),
		names: Schema.Array(Schema.String),
		files: Schema.optional(Schema.Array(ComposerFile)),
		added: Schema.optional(
			Schema.Array(Schema.Struct({ id: Schema.String, file: Schema.instanceOf(File) })),
		),
	},
	/** the person picked another of `modes` */
	PickedMode: { mode: Schema.String },
	/** the person pressed Stop while the agent was running */
	RequestedStop: {},
	/** Up in an empty field: open the person's last message for editing */
	RequestedEditLast: {},
	/** with `names`: the letters after an "@" or "#" at the caret, as they are typed; null once none are */
	Named: { query: Schema.NullOr(Schema.String) },
	/** the text changed, by typing, a pick or a send that emptied it: keep it as the draft */
	Drafted: { text: Schema.String },
})

/** The draft kept under `key`, read back into the field. */
const restored = (key: string) =>
	ReadDraft.make({ key }).pipe(Command.map((text) => ComposerMessage.RestoredDraft({ text })))

/** The messages kept as on their way for `key`, read back to be sent again. */
const restoredSending = (props: Keeps) =>
	props.draftKey === undefined || !keepsOnItsWay(props)
		? []
		: [
				ReadDraft.make({ key: sendingAt(props.draftKey), consumedBy: props.draftKey }).pipe(
					Command.map((text) => ComposerMessage.RestoredSending({ text })),
				),
			]

/** The keeping of the words, for a composer with a `draftKey` (see KeptDraft). */
const kept = (props: { readonly draftKey?: string | undefined }, text: string) =>
	props.draftKey === undefined ? [] : [KeepDraft.make({ key: props.draftKey, text })]

const narrow = "@container composer (max-width: 420px)"
const mirrorText = {
	boxSizing: "border-box",
	width: "100%",
	// a line is 44px under a finger: its own 24 and the rest as padding
	paddingBlock: { default: space.xs, "@media (pointer: coarse)": "calc((44px - 1lh) / 2)" },
	paddingInline: space.sm,
	borderWidth: 0,
	fontFamily: "inherit",
	// 16px on touch screens, so a phone doesn't zoom into the field when it takes focus
	fontSize: { default: font.base, "@media (pointer: coarse)": "1rem" },
	lineHeight: 1.5,
	letterSpacing: "normal",
	whiteSpace: "pre-wrap",
	overflowWrap: "break-word",
} as const

/** A field's resting line, as every field has it (FormControls' fieldLine): quiet until hovered. */
const restingLine = `color-mix(in srgb, ${color.controlLine} 35%, ${color.line})`
/** The same line while the composer is written in: brighter than hover's, and the only mark of focus. */
const focusLine = `color-mix(in srgb, ${color.fg} 70%, ${color.line})`

const styles = stylex.create({
	// one surface with a field's resting line; hover brings the control line, focus brightens it: one
	// thin border, with no halo and no ring beside it
	composer: {
		position: "relative",
		containerName: "composer",
		containerType: "inline-size",
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		padding: space.md,
		borderRadius: corner.modal,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: {
			default: restingLine,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.controlLine },
			":focus-within": focusLine,
		},
		backgroundColor: color.panel,
		transitionProperty: "border-color",
		transitionDuration: motion.base,
	},
	// one line: what leads, the field and the buttons side by side, the buttons at the field's last line
	oneLine: { display: "flex", alignItems: "flex-end", gap: space.sm, minWidth: 0 },
	// what leads is as tall as the buttons are, so its face sits at their middle
	leading: { display: "flex", alignItems: "center", minHeight: 32, flexShrink: 0 },
	// a compact composer's box is as tall as its line
	compact: { padding: space.xs, paddingInlineStart: space.sm },
	// files dragged over the composer: the surface says it will take them
	dropping: {
		borderColor: { default: color.accent, ":focus-within": color.accent },
		borderStyle: "dashed",
		backgroundColor: `color-mix(in srgb, ${color.accent} 5%, ${color.panel})`,
	},
	dropHint: {
		position: "absolute",
		inset: 0,
		zIndex: 1,
		display: "grid",
		placeItems: "center",
		borderRadius: corner.modal,
		color: color.fg,
		fontSize: font.sm,
		fontWeight: 500,
		pointerEvents: "none",
		backgroundColor: `color-mix(in srgb, ${color.panel} 70%, transparent)`,
	},
	commandName: {
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontWeight: 500,
		whiteSpace: "nowrap",
	},
	commandHint: {
		flexShrink: 1000,
		minWidth: 0,
		color: color.faint,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	commandText: {
		flexGrow: 1,
		minWidth: 0,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	field: { position: "relative", display: "grid", minWidth: 0 },
	fieldGrows: { flexGrow: 1 },
	textarea: {
		...mirrorText,
		gridRow: "1",
		gridColumn: "1",
		// one line at rest; the text under it (the mirror) grows the cell as lines are written
		minHeight: { default: `calc(1lh + 2 * ${space.xs})`, "@media (pointer: coarse)": 44 },
		maxHeight: 240,
		margin: 0,
		resize: "none",
		fieldSizing: "content",
		backgroundColor: "transparent",
		color: color.fg,
		caretColor: color.fg,
		outline: { default: "none", ":focus": "2px solid transparent" },
		"::placeholder": { color: color.faint },
	},
	// the same text under the field, invisible but for each mention's chip behind its name
	mirror: {
		...mirrorText,
		gridRow: "1",
		gridColumn: "1",
		color: "transparent",
		pointerEvents: "none",
		userSelect: "none",
		overflow: "hidden",
	},
	// the same text again over the field, for the formatting bar to hang from the words selected: the
	// words are invisible, the bar is not, and it takes presses though the words do not
	overlay: {
		...mirrorText,
		gridRow: "1",
		gridColumn: "1",
		color: "transparent",
		pointerEvents: "none",
		userSelect: "none",
		overflow: "visible",
		zIndex: 1,
	},
	selectionAnchor: { position: "relative" },
	chip: {
		borderRadius: corner.tag,
		backgroundColor: `color-mix(in srgb, ${color.info} 13%, transparent)`,
		boxShadow: `0 0 0 2px color-mix(in srgb, ${color.info} 13%, transparent)`,
	},
	agentChip: {
		backgroundColor: `color-mix(in srgb, ${color.agent} 14%, transparent)`,
		boxShadow: `0 0 0 2px color-mix(in srgb, ${color.agent} 14%, transparent)`,
	},
	// the typeahead opens above the field, so it never covers what the person is writing
	// in the top layer, anchored above the field, so no scrolling or clipping parent cuts it off
	mentions: {
		position: "fixed",
		inset: "auto",
		bottom: "anchor(top)",
		insetInlineStart: "anchor(self-start)",
		margin: 0,
		marginBottom: space.sm,
		positionTryFallbacks: "flip-block",
		boxSizing: "border-box",
		width: "min(20rem, calc(100vw - 32px))",
		color: color.fg,
		padding: space.xs,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		boxShadow: elevation.modal,
	},
	// as tall as a few groups of names; the keys keep the lit one in sight
	mentionList: { maxHeight: "min(320px, 40dvh)", overflowY: "auto", overscrollBehavior: "contain" },
	mentionHead: {
		paddingInline: space.sm,
		paddingBlock: space.xs,
		color: color.faint,
		fontSize: font.xs,
		fontWeight: 500,
	},
	option: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		width: "100%",
		minHeight: 34,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
	},
	optionActive: { backgroundColor: { default: color.selected, ":hover": color.selected } },
	optionName: {
		flexGrow: 1,
		minWidth: 0,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	optionGlyph: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 22,
		height: 22,
		color: color.muted,
		fontSize: 16,
		lineHeight: 1,
	},
	broadcast: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		minBlockSize: { default: 28, "@media (pointer: coarse)": 40 },
		color: color.muted,
		fontSize: font.sm,
		cursor: "pointer",
	},
	broadcastBox: {
		flexShrink: 0,
		width: 15,
		height: 15,
		margin: 0,
		accentColor: color.accent,
		cursor: "pointer",
	},
	broadcastLabel: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	hint: { display: "inline-flex", alignItems: "center", gap: space.xs },
	row: {
		display: "flex",
		flexWrap: { default: "nowrap", [narrow]: "wrap" },
		alignItems: "center",
		gap: space.sm,
		minHeight: 32,
		minWidth: 0,
	},
	spacer: { flexGrow: 1 },
	hints: {
		display: { default: "inline-flex", [narrow]: "none", "@media (hover: none)": "none" },
		alignItems: "center",
		gap: space.md,
		color: color.faint,
		fontSize: font.xs,
		whiteSpace: "nowrap",
	},
	// said as the app's other archived notes are: muted words, not a warning
	reason: { fontSize: font.sm, color: color.muted },
	progress: { fontSize: font.sm, color: color.muted, fontVariantNumeric: "tabular-nums" },
	// seen only once a send is slow: most land before anyone could read it
	late: {
		flexShrink: 0,
		animationName: stylex.keyframes({
			from: { visibility: "hidden" },
			to: { visibility: "hidden" },
		}),
		animationDuration: "600ms",
	},
	// the words sent, above the box, quiet while they are on their way or offered back
	onItsWay: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		minHeight: 28,
		paddingInline: space.sm,
		fontSize: font.sm,
		color: color.muted,
	},
	// why, on a line of its own, then the words and what can be done with them
	offered: { flexWrap: "wrap", rowGap: 0 },
	offeredWhy: { flexBasis: "100%", minWidth: 0 },
	// the button stays beside them
	offeredWords: { flexBasis: 0 },
	onItsWayWords: {
		flexGrow: 1,
		minWidth: 0,
		color: color.faint,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	select: {
		appearance: "none",
		height: 28,
		paddingInlineStart: space.sm,
		paddingInlineEnd: 24,
		backgroundImage: `linear-gradient(45deg, transparent calc(50% - .75px), ${color.muted} calc(50% - .75px), ${color.muted} calc(50% + .75px), transparent calc(50% + .75px)), linear-gradient(-45deg, transparent calc(50% - .75px), ${color.muted} calc(50% - .75px), ${color.muted} calc(50% + .75px), transparent calc(50% + .75px))`,
		backgroundRepeat: "no-repeat",
		backgroundPosition: {
			default: "right 12px center, right 8px center",
			":dir(rtl)": "left 8px center, left 12px center",
		},
		backgroundSize: "4px 4px",
		borderRadius: corner.pill,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
	},
	// the native picker stays in the page for keyboards and assistive tech; a round icon button shows it
	attach: {
		position: "relative",
		display: "inline-grid",
		placeItems: "center",
		flexShrink: 0,
		width: 28,
		height: 28,
		borderRadius: corner.pill,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		cursor: "pointer",
		outline: { default: "none", ":focus-within": `2px solid ${color.focusRing}` },
		outlineOffset: 2,
		// a finger gets 44px around it
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	// the mic is a button where attach is a label: the same round icon at rest, with none of a button's own border, and a ring only for the keyboard
	dictate: {
		borderWidth: 0,
		padding: 0,
		fontFamily: "inherit",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	// the mic while it hears: pressed, as a toolbar's pressed button is
	hearing: { color: color.fg, backgroundColor: color.selected },
	file: {
		position: "absolute",
		width: 1,
		height: 1,
		opacity: 0,
		overflow: "hidden",
		clipPath: "inset(50%)",
	},
	icon16: { display: "block", width: 16, height: 16 },
	// attachments sit above the text as small cards: a thumbnail for an image, a tile for the rest
	files: {
		display: "flex",
		flexWrap: "wrap",
		gap: space.sm,
		margin: 0,
		padding: `${space.xs} ${space.xs} 0`,
		listStyle: "none",
	},
	fileCard: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		maxWidth: 220,
		height: 48,
		paddingInlineStart: 4,
		paddingInlineEnd: space.md,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.raised,
	},
	thumb: {
		display: "block",
		flexShrink: 0,
		width: 40,
		height: 40,
		borderRadius: corner.control,
		objectFit: "cover",
		backgroundColor: color.hover,
	},
	fileTile: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 40,
		height: 40,
		borderRadius: corner.control,
		backgroundColor: color.panel,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
		color: color.muted,
		fontSize: 10,
		fontWeight: 600,
		letterSpacing: "0.02em",
	},
	fileText: { display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.3 },
	fileName: {
		fontSize: font.xs,
		fontWeight: 500,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	fileMeta: { fontSize: font.xs, color: color.faint },
	remove: {
		position: "absolute",
		insetBlockStart: -6,
		insetInlineEnd: -6,
		display: "grid",
		placeItems: "center",
		width: 20,
		height: 20,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.pill,
		backgroundColor: color.fg,
		color: color.panel,
		cursor: "pointer",
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover")]: 1,
			":focus-visible": 1,
			"@media (hover: none)": 1,
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 1,
		// a 20px dot looks right on the card; a finger gets 40px around it
		"::after": { content: '""', position: "absolute", inset: -10 },
	},
	// a round button with an arrow, the shape people know from chat apps; Stop takes its place.
	// Quiet (no fill) while there is nothing to send, filled once there is
	send: {
		width: { default: 32, "@media (pointer: coarse)": 44 },
		height: { default: 32, "@media (pointer: coarse)": 44 },
		paddingInline: 0,
		borderRadius: corner.pill,
		// unavailable reads as the same button, faded: never a dead gray
		opacity: { default: 1, ":disabled": 0.3 },
	},
	stopIcon: {
		display: "block",
		width: 10,
		height: 10,
		borderRadius: 2,
		backgroundColor: "currentColor",
	},
})

type ComposerProps = {
	readonly agentId?: string | undefined
	readonly label: string
	readonly placeholder?: string | undefined
	readonly busy?: boolean | undefined
	readonly running?: boolean | undefined
	readonly disabledReason?: string | null | undefined
	readonly sendDisabled?: boolean | undefined
	readonly mentionables?: ReadonlyArray<Actor> | undefined
	readonly commands?: ReadonlyArray<ComposerCommand> | undefined
	readonly attachments?: boolean | undefined
	readonly channels?: ReadonlyArray<ComposerChannel> | undefined
	readonly names?:
		| { readonly query: string | null; readonly items: ReadonlyArray<NameOffered> }
		| undefined
	readonly emoji?: boolean | undefined
	readonly broadcast?: string | undefined
	readonly recall?: ReadonlyArray<string> | undefined
	readonly modes?: ReadonlyArray<{ readonly id: string; readonly label: string }> | undefined
	readonly mode?: string | undefined
	readonly refusalOver?: boolean | undefined
}

/**
 * A message written and sent while another is on its way: its words as written (to put back) and
 * files, and what its `Sent` will say, fixed as it was sent.
 */
const Queued = Schema.Struct({
	words: Schema.String,
	files: Schema.Array(ComposerFile),
	mode: Schema.NullOr(Schema.String),
	mentions: Schema.optional(Schema.Array(Actor)),
	command: Schema.optional(Schema.String),
	broadcast: Schema.optional(Schema.Boolean),
	interrupts: Schema.optional(Schema.Boolean),
	how: Schema.optional(Schema.Literals(["steer", "queue"])),
	/** its name as a message (see `Sent.id`), where one was given as it was queued or kept */
	id: Schema.optional(Schema.String),
})
type Queued = typeof Queued.Type

/**
 * A send the app answers (with `outcome`), one state at a time: none; one on its way, its words and
 * files out of the box at once (kept to put back), with those sent after it `queued` in order, each
 * to go once the one before is taken; refused, its words (and the queued ones') put back in the box
 * that was still empty, with why. Refused once new words were written, they are an `Offer`.
 * The queue is part of Sending: there is nothing queued without one on its way.
 */
const Send = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Sending", {
		request: Schema.String,
		words: Schema.String,
		files: Schema.Array(ComposerFile),
		// a page kept by an earlier build has none queued
		queued: Schema.Array(Queued).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the message's own name (see `Sent.id`); a page kept by an earlier build has none: its request */
		id: Schema.optional(Schema.String),
		/** the message as sent: its mode, mentions and the rest, to be kept and sent again */
		message: Schema.optional(Queued),
		/** written offline: kept as on its way, and sent (as `Sent`) once the browser is back */
		waiting: Schema.optional(Schema.Boolean),
		/** the same words had arrived before it was sent, so seeing them says nothing of this one */
		repeats: Schema.optional(Schema.Boolean),
	}),
	Schema.TaggedStruct("PutBack", {
		why: Schema.String,
		/** the words put back, and their files' ids */
		words: Schema.optional(Schema.String),
		files: Schema.optional(Schema.Array(Schema.String)),
		repeats: Schema.optional(Schema.Boolean),
	}),
])
type Send = typeof Send.Type
const IDLE: Send = { _tag: "Idle" }

/** The latest send that got no answer, alone: the same words and files sent again are that message. */
const Again = Schema.Struct({
	id: Schema.String,
	words: Schema.String,
	files: Schema.Array(Schema.String),
})

/** Words that came back while others were in the box: beside it until their person answers. */
const Offer = Schema.Struct({
	words: Schema.String,
	files: Schema.Array(ComposerFile),
	why: Schema.String,
	/** not refused: nobody knows whether they were sent */
	unsure: Schema.optional(Schema.Boolean),
	repeats: Schema.optional(Schema.Boolean),
	again: Schema.optional(Again),
})
type Offer = typeof Offer.Type

/** How long a send may take before its words are shown as on their way: most are over well before. */
const SLOW_AFTER = "3 seconds"

/** Where the messages on their way are kept: beside the draft, never over it. */
const sendingAt = (key: string) => `${key}:sending`

interface Keeps {
	readonly draftKey?: string | undefined
	readonly keepsSending?: boolean | undefined
	readonly arrived?: ReadonlyArray<string> | undefined
}

/** Whether what is on its way is kept through a reload: to be sent again, or to be offered back. */
const keepsOnItsWay = (props: Keeps) => props.keepsSending === true || props.arrived !== undefined

/** What is said of words that were on their way when the page went. */
const UNSURE =
	"This may have been sent before the page was closed. Look in the conversation before you send it again."

/** Whether the app shows these words among what arrived: then they are not shown here too. */
const hasArrived = (
	props: Keeps,
	send: { readonly words: string; readonly repeats?: boolean | undefined },
) =>
	send.repeats !== true &&
	send.words.trim() !== "" &&
	props.arrived?.includes(send.words.trim()) === true

/** An offer as kept: its files are not, which it says. */
const KeptOffer = /* @__PURE__ */ Schema.Struct({
	words: Schema.String,
	why: Schema.String,
	unsure: Schema.optional(Schema.Boolean),
	repeats: Schema.optional(Schema.Boolean),
})
const keptOffer = ({ words, files, why, unsure, repeats }: Offer): typeof KeptOffer.Type => ({
	words,
	why:
		files.length === 0
			? why
			: `${why.replace(/[.!?]+$/u, "")}. Its files are to be attached again.`,
	...(unsure === true && { unsure }),
	...(repeats === true && { repeats }),
})

/** The messages on their way, as kept: each with its own name, without files (those are not kept). */
const Items = /* @__PURE__ */ Schema.Array(Schema.Struct({ ...Queued.fields, id: Schema.String }))
const KeptSending = /* @__PURE__ */ Schema.fromJsonString(
	Schema.Union([
		Schema.TaggedStruct("Pending", {
			items: Items,
			offers: Schema.optional(Schema.Array(KeptOffer)),
		}),
		// older tabs kept one offer, or a bare array
		Schema.TaggedStruct("Offered", KeptOffer.fields),
		Items,
	]),
)
const decodeSending = /* @__PURE__ */ Schema.decodeUnknownOption(KeptSending)
const encodeSending = /* @__PURE__ */ Schema.encodeSync(KeptSending)

/**
 * Keeps words put back into the box, and lets go of them as sent or offered: in one write where
 * nothing else is on its way or offered, else the box first, so a page closed between the two loses nothing.
 */
const recovered = (
	props: Keeps,
	text: string,
	left: { readonly send: Send; readonly offers: ReadonlyArray<Offer> },
) =>
	props.draftKey === undefined || !keepsOnItsWay(props)
		? kept(props, text)
		: left.offers.length === 0 && left.send._tag !== "Sending"
			? [KeepDraft.make({ key: props.draftKey, text, consumes: sendingAt(props.draftKey) })]
			: [KeepDraft.make({ key: props.draftKey, text, now: true }), ...sendingKept(props, left)]

/** What is on its way, as words to offer back: their page went before anyone heard of them. */
const unsureOffer = (sending: Extract<Send, { readonly _tag: "Sending" }>): Offer => ({
	...joined([sending, ...sending.queued]),
	why: UNSURE,
	unsure: true,
	repeats: sending.repeats,
})

/**
 * Keeps the messages on their way (the one sent and those queued behind it) until the app confirms
 * them, so a reload or leaving the page brings them back to be sent, each once under its own name.
 * Nothing on its way and nothing offered lets go of the record at once. Where the app can't know a message sent twice for
 * one (`arrived`), they are kept as words to offer back.
 */
const sendingKept = (
	props: Keeps,
	held: { readonly send: Send; readonly offers: ReadonlyArray<Offer> } | undefined,
) => {
	if (props.draftKey === undefined || !keepsOnItsWay(props)) {
		return []
	}
	const send = held?.send
	const resends = props.keepsSending === true
	const offers = [
		...(held?.offers ?? []),
		...(send?._tag === "Sending" && !resends ? [unsureOffer(send)] : []),
	].flatMap((offer) => (offer.words === "" ? [] : [keptOffer(offer)]))
	const items =
		send?._tag === "Sending" && resends
			? [
					...(send.message === undefined || send.files.length > 0
						? []
						: [{ ...send.message, files: [], id: send.id ?? send.request }]),
					...send.queued.flatMap((queued) =>
						queued.files.length > 0 || queued.id === undefined
							? []
							: [{ ...queued, files: [], id: queued.id }],
					),
				]
			: []
	return [
		KeepDraft.make({
			key: sendingAt(props.draftKey),
			text:
				items.length === 0 && offers.length === 0
					? ""
					: encodeSending({ _tag: "Pending", items, ...(offers.length > 0 && { offers }) }),
			// a message sent is kept before the page can close on it, not once the typing rests
			now: true,
		}),
	]
}

const ComposerModel = Schema.Struct({
	draft: Schema.String,
	/** the request that has been on its way for long */
	slow: Schema.optional(Schema.String),
	/** false while the browser is offline (only watched where `keepsSending`) */
	online: Schema.optional(Schema.Boolean),
	caret: Schema.optional(Schema.NullOr(Schema.Finite)),
	/** where the words selected end, while any are: the caret is where they start */
	selectedTo: Schema.optional(Schema.NullOr(Schema.Finite)),
	mode: Schema.NullOr(Schema.String),
	files: Schema.Array(ComposerFile),
	/** the highlighted typeahead choice; null when the person dismissed it for this query */
	mention: Schema.optional(Schema.NullOr(Schema.Finite)),
	/** how many files were ever attached, for the next file's id */
	fileSequence: Schema.optional(Schema.Finite),
	/** files are being dragged over the composer */
	dropping: Schema.optional(Schema.Boolean),
	/** the thread reply goes to the channel too */
	broadcast: Schema.optional(Schema.Boolean),
	/** the earlier message Up put in the field, and which of `recall` it is; stale once the words change */
	recalled: Schema.optional(Schema.Struct({ at: Schema.Int, text: Schema.String })),
	/**
	 * Dictation, one state at a time. On: what is said goes between `before` and `after`, the draft
	 * on either side of the caret when it began; settled words join `before`. Failed: it ended, with why.
	 * Left out: off, the one way to be off.
	 */
	hearing: Schema.optional(
		Schema.Union([
			Schema.TaggedStruct("On", { before: Schema.String, after: Schema.String }),
			Schema.TaggedStruct("Failed", { why: Schema.String }),
		]),
	),
	submission: Schema.optional(
		Schema.Struct({
			nonce: Schema.String,
			sequence: Schema.Finite,
			// a page kept by an earlier build has none: nothing is on its way
			send: Send.pipe(Schema.withDecodingDefaultKey(Effect.succeed(IDLE))),
			offers: Schema.Array(Offer).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
			again: Schema.optional(Again),
		}),
	),
})
type ComposerModel = typeof ComposerModel.Type

const Draft = Html.ref("Composer.draft", "textarea")

/** What a press on the box's card is read by: the control it landed on, if any, and the field's state. */
export interface CardPress {
	/** the mouse's button: 0 is the main one, and a finger's or a pen's tap */
	readonly button: number
	/** it landed on a control (PRESS_CONTROLS), or on words to copy, or inside one */
	readonly onControl: boolean
	/** the field takes no text now */
	readonly disabled: boolean
}

/**
 * Whether a press on the box's card puts the caret in its field: the card's padding, the blank in
 * its row of buttons, anywhere that is not a control.
 */
export const pressGivesField = (press: CardPress): boolean =>
	press.button === 0 && !press.onControl && !press.disabled

/** What on the card a press is never the field's: a control, a list open over it, why a send was refused. */
const CARD_CONTROLS = `${PRESS_CONTROLS}, [role="alert"]`

/**
 * Listens on the field's card for a press that is the field's (`pressGivesField`). It is taken as it
 * goes down, so the field never loses the caret on the way. A field without it gets it after what is
 * written; one that has it keeps it where it is. Answers how to stop.
 */
const takeCardPresses = (field: HTMLTextAreaElement) => {
	const card = field.form
	const down = (event: MouseEvent) => {
		if (
			!isElement(event.target) ||
			!pressGivesField({
				button: event.button,
				onControl: event.target.closest(CARD_CONTROLS) !== null,
				disabled: field.disabled,
			})
		) {
			return
		}
		event.preventDefault()
		if (field.ownerDocument.activeElement !== field) {
			field.focus({ preventScroll: true })
			field.setSelectionRange(field.value.length, field.value.length)
		}
	}
	card?.addEventListener("mousedown", down)
	return () => card?.removeEventListener("mousedown", down)
}

/** The subscription that holds the microphone while dictation is on. */
export const DICTATION = "composer-dictation"
/**
 * Takes focus when the composer mounts asking for it, and again each time it is asked anew, as a
 * Reply opens it; and on a press anywhere on the box's card that is not on a control.
 */
// `reveal`, when given, asks for the cursor again each time it changes, with the field scrolled into
// view: what a comment will be about was just chosen somewhere else on the page.
export const FocusDraft = Mount.make(
	"Composer.FocusDraft",
	{
		args: {
			focus: Schema.Boolean,
			fine: Schema.optional(Schema.Boolean),
			reveal: Schema.optional(Schema.String),
		},
	},
	(node: HTMLTextAreaElement, args, changes) => {
		// `fine`: only where the pointer is fine. On a touch screen taking the caret raises the
		// keyboard over what the person came to read
		const wanted = (focus: boolean, fine: boolean | undefined) =>
			focus &&
			(fine !== true ||
				node.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches !== true)
		let asked = wanted(args.focus, args.fine)
		let revealed = args.reveal
		const reveal = () => {
			node.focus({ preventScroll: true })
			node.scrollIntoView({ block: "nearest" })
		}
		if (revealed !== undefined) {
			reveal()
		} else if (asked) {
			node.focus({ preventScroll: true })
		}
		const follow = Stream.runForEach(changes, ({ focus: asks, fine, reveal: next }) =>
			Effect.sync(() => {
				const focus = wanted(asks, fine)
				if (next !== undefined && next !== revealed) {
					reveal()
				} else if (focus && !asked) {
					node.focus({ preventScroll: true })
				}
				asked = focus
				revealed = next
			}),
		)
		return Effect.acquireUseRelease(
			Effect.sync(() => takeCardPresses(node)),
			() => follow,
			(stop) => Effect.sync(stop),
		).pipe(Effect.as(Component.noop))
	},
)

/** Anchors the typeahead to the field through the CSSOM (anchor names are per instance). */
const AnchorTo = Mount.makeStream(
	"Composer.AnchorTo",
	{ args: { anchor: Schema.String } },
	(node: HTMLElement, args) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const anchor = document.getElementById(args.anchor)
					if (anchor === null) {
						return () => {}
					}
					if (CSS.supports("anchor-name: --a")) {
						const name = `--${args.anchor.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`
						anchor.style.setProperty("anchor-name", name)
						node.style.setProperty("position-anchor", name)
						return () => anchor.style.removeProperty("anchor-name")
					}
					const rect = anchor.getBoundingClientRect()
					node.style.setProperty("left", `${rect.left}px`)
					node.style.setProperty("bottom", `${window.innerHeight - rect.top + 6}px`)
					return () => {}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)
const silent = () => Component.noop

/** Where the words selected end, or null when none are: the caret alone is no selection. */
const selectedTo = (caret: number | null | undefined, end: number | null | undefined) =>
	caret !== null && caret !== undefined && end !== null && end !== undefined && end > caret
		? end
		: null

/** A thumbnail for an image the browser can show; nothing for other files (or off the browser). */
const previewOf = (file: File) =>
	file.type.startsWith("image/") &&
	typeof URL !== "undefined" &&
	typeof URL.createObjectURL === "function"
		? URL.createObjectURL(file)
		: null
const incoming = (files: ReadonlyArray<File>) =>
	files.map((file) => ({ file, preview: previewOf(file) }))

/**
 * Files dragged onto the composer (or, with `dropAnywhere`, anywhere on the page) and files pasted
 * into it (a screenshot, a copied file) attach like picked ones; pasted text goes into the field as
 * usual. The upload components' listener does the work, so a drop or a paste behaves the same here.
 */
const receivedMessage = (received: Received) =>
	received._tag === "Over"
		? received.where === "none"
			? ComposerMessage.DraggedFilesOut()
			: ComposerMessage.DraggedFilesIn()
		: received.via === "paste"
			? ComposerMessage.PastedFiles({ files: incoming(received.files) })
			: ComposerMessage.DroppedFiles({ files: incoming(received.files) })

/** An image thumbnail's object URL lives as long as its <img>. */
const ReleasePreview = Mount.makeStream(
	"Composer.ReleasePreview",
	{ args: { url: Schema.String } },
	(_node: HTMLImageElement, args) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(Effect.void, () =>
				Effect.sync(() => {
					if (args.url.startsWith("blob:")) {
						URL.revokeObjectURL(args.url)
					}
				}),
			),
		),
)

const initializeSubmission = () => ({
	nonce: makeRequestNonce(),
	sequence: 0,
	send: IDLE,
	offers: [],
})
/**
 * The mode in force: the app's, when it says which; else the one picked, while it is still offered;
 * else the first offered. Modes may come after the composer does.
 */
const modeOf = (model: ComposerModel, props: ComposerProps): string | null => {
	const mode = props.mode ?? model.mode
	return props.modes?.some((m) => m.id === mode) === true ? mode : (props.modes?.[0]?.id ?? null)
}

/** A send's words as its line shows them, or its files' names when it was files alone. */
const sentShown = (send: { readonly words: string; readonly files: ReadonlyArray<ComposerFile> }) =>
	send.words.trim() === "" ? send.files.map((f) => f.name).join(", ") : send.words.trim()
const isSending = (model: ComposerModel) => model.submission?.send._tag === "Sending"

/** The box's words and files as a message to send, its `Sent` fixed now. */
const queuedOf = (
	model: ComposerModel,
	props: ComposerProps,
	interrupts = false,
	how?: "steer" | "queue",
): Queued => {
	const text = model.draft.trim()
	const mentions =
		props.mentionables === undefined ? undefined : [...mentionsIn(text, props.mentionables)]
	const command = commandIn(text, props.commands ?? [])
	return {
		words: model.draft,
		files: model.files,
		mode: modeOf(model, props),
		...(mentions === undefined ? {} : { mentions }),
		...(command === undefined ? {} : { command }),
		...(props.broadcast === undefined ? {} : { broadcast: model.broadcast === true }),
		...(interrupts ? { interrupts } : {}),
		...(how === undefined ? {} : { how }),
	}
}

/** What `Sent` says of a message, as it goes. */
const sentOf = (message: Queued, busy: boolean) => ({
	text: message.words.trim(),
	mode: message.mode,
	queued: busy,
	...(message.mentions === undefined ? {} : { mentions: message.mentions }),
	...(message.files.length === 0 ? {} : { files: message.files }),
	...(message.command === undefined ? {} : { command: message.command }),
	...(message.broadcast === undefined ? {} : { broadcast: message.broadcast }),
	...(message.interrupts === true ? { interrupts: true } : {}),
	...(message.how === undefined ? {} : { how: message.how }),
})

/** The submission with `message` on its way under the next request, `queued` behind it, and its `Sent`. */
const dispatched = (
	submission: NonNullable<ComposerModel["submission"]>,
	message: Queued,
	queued: ReadonlyArray<Queued>,
	busy: boolean,
) => {
	const request = `${submission.nonce}.${submission.sequence}`
	// the same words and files as the last send that got no answer: that message, named as it was
	const again = submission.again
	const id =
		message.id ??
		(again !== undefined &&
		again.words === message.words.trim() &&
		again.files.join() === message.files.map((file) => file.id).join()
			? again.id
			: request)
	return {
		submission: {
			...submission,
			sequence: submission.sequence + 1,
			send: {
				_tag: "Sending" as const,
				request,
				words: message.words,
				files: message.files,
				queued,
				id,
				message,
			},
		},
		sent: { ...sentOf(message, busy), request, id },
	}
}

/**
 * `dispatched`, but offline (where the app keeps what is sent): the message is on its way as
 * waiting, kept and not yet `Sent`; it goes by itself once the browser is back.
 */
const goes = (
	props: Keeps & { readonly busy?: boolean | undefined },
	online: boolean | undefined,
	submission: NonNullable<ComposerModel["submission"]>,
	message: Queued,
	queued: ReadonlyArray<Queued>,
) => {
	const { submission: sent, ...rest } = dispatched(submission, message, queued, props.busy === true)
	const repeats = hasArrived(props, message)
	const go = {
		...rest,
		submission: { ...sent, send: { ...sent.send, ...(repeats && { repeats }) } },
	}
	return props.keepsSending === true && online === false
		? {
				submission: { ...go.submission, send: { ...go.submission.send, waiting: true } },
				sent: undefined,
			}
		: { submission: go.submission, sent: go.sent }
}

/** Messages put back together, in order: their words joined by blank lines, their files in turn. */
const joined = (
	messages: ReadonlyArray<{ readonly words: string; readonly files: ReadonlyArray<ComposerFile> }>,
) => ({
	words: messages.flatMap((m) => m.words.trim() || []).join("\n\n"),
	files: messages.flatMap((m) => m.files),
})
/** Why the latest send was refused, while it says so. */
const refusalIn = (model: ComposerModel, props: ComposerProps): string | null => {
	return model.submission?.offers.at(-1)?.why ?? putBackFor(model, props)
}
/** Why the words are back in the box: said until the app says what stood in the way is gone. */
const putBackFor = (model: ComposerModel, props: ComposerProps): string | null => {
	const send = model.submission?.send
	return send?._tag === "PutBack" && props.refusalOver !== true ? send.why : null
}
/**
 * What came back unsent as far as anyone knew, stands here still, and has arrived after all, as a
 * computer that wakes may have taken it: the offers, and the box's words as they were put back.
 */
const arrivedOf = (model: ComposerModel, props: Keeps) => {
	const send = model.submission?.send
	return {
		offers: model.submission?.offers.filter((offer) => hasArrived(props, offer)) ?? [],
		box:
			send?._tag === "PutBack" &&
			send.words === model.draft &&
			hasArrived(props, { words: send.words, repeats: send.repeats })
				? send
				: undefined,
	}
}
/** The other of steering and queueing. */
const otherOf = (how: "steer" | "queue"): "steer" | "queue" => (how === "steer" ? "queue" : "steer")
/** Something to send: words, or files on their own. */
const hasContent = (model: ComposerModel) => model.draft.trim() !== "" || model.files.length > 0
const canSubmit = (model: ComposerModel, props: ComposerProps) =>
	props.sendDisabled !== true && (props.disabledReason ?? null) === null && hasContent(model)
/** Which of `recall` the field shows, unchanged; -1 for none. */
const recalledAt = (model: ComposerModel, props: ComposerProps): number =>
	model.recalled !== undefined && model.recalled.text === model.draft && model.draft !== ""
		? Math.min(model.recalled.at, (props.recall ?? []).length - 1)
		: -1

/** Stop shows in the send button's place while the agent runs and there's nothing to send. */
const showsStop = (model: ComposerModel, props: ComposerProps) =>
	props.running === true && !hasContent(model) && !isSending(model)

/** Puts "/name ", or the words the command stands for, in place of the "/partial" before the caret. */
const insertCommand = (
	draft: string,
	caret: number | null | undefined,
	command: ComposerCommand,
) => {
	const at = caret ?? draft.length
	const rest = draft.slice(at).replace(/^\S*/u, "").replace(/^ /u, "")
	const put = command.text ?? `/${command.name} `
	return { text: put + rest, caret: put.length }
}

/** The name being typed at the caret: "@" where anyone or anything can be named, "#" where things can. */
const namingIn = (model: ComposerModel, props: ComposerProps) => {
	const naming = namingAt(
		model.draft,
		model.caret,
		(props.mentionables ?? []).map((actor) => actor.name),
	)
	return naming === null ||
		(naming.mark === "#" && (props.names === undefined || (props.channels ?? []).length > 0))
		? null
		: naming
}

/** The typeahead's choices at the caret, or none when it's closed or dismissed: people first after an "@". */
const mentionChoices = (model: ComposerModel, props: ComposerProps): ReadonlyArray<NameOffered> => {
	const naming = model.mention === null ? null : namingIn(model, props)
	if (naming === null) {
		return []
	}
	const people = mentionMatches(props.mentionables ?? [], naming.query).map(personOffered)
	// those found for other letters are not what is being typed
	const things = props.names?.query === naming.query ? props.names.items : []
	return naming.mark === "#" ? [...things, ...people] : [...people, ...things]
}

/** What to tell the app is being named once the model is `next`; undefined while that has not changed. */
const newlyNamed = (
	model: ComposerModel,
	props: ComposerProps,
	next: ComposerModel,
): string | null | undefined => {
	const query = namingIn(next, props)?.query ?? null
	return props.names === undefined || query === (namingIn(model, props)?.query ?? null)
		? undefined
		: query
}

/** The "#query" just before the caret, or null. */
const channelQuery = (draft: string, caret?: number | null) =>
	/(?:^|\s)#([\p{L}\p{N}_-]*)$/u.exec(draft.slice(0, caret ?? draft.length))?.[1] ?? null

/** The channels "#" offers at the caret: names that start with what's typed, then names that hold it. */
const channelChoices = (
	model: ComposerModel,
	props: ComposerProps,
): ReadonlyArray<ComposerChannel> => {
	const channels = props.channels ?? []
	if (model.mention === null || channels.length === 0) {
		return []
	}
	const query = channelQuery(model.draft, model.caret)
	if (query === null) {
		return []
	}
	const q = query.toLowerCase()
	return [
		...channels.filter((c) => c.name.toLowerCase().startsWith(q)),
		...channels.filter(
			(c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q),
		),
	].slice(0, 6)
}

/** The emoji ":" offers at the caret. */
const emojiChoices = (model: ComposerModel, props: ComposerProps) => {
	if (model.mention === null || props.emoji !== true) {
		return []
	}
	const query = emojiQuery(model.draft, model.caret)
	return query === null ? [] : emojiMatches(query, 6)
}

/** The draft with "#query" before the caret replaced by "#name ". */
const insertChannel = (draft: string, caret: number | null | undefined, name: string) => {
	const at = Math.min(caret ?? draft.length, draft.length)
	const before = draft.slice(0, at).replace(/#([\p{L}\p{N}_-]*)$/u, `#${name} `)
	const after = draft.slice(at)
	return { text: before + (after.startsWith(" ") ? after.slice(1) : after), caret: before.length }
}

type Typeahead =
	| { readonly kind: "command"; readonly items: ReadonlyArray<ComposerCommand> }
	| { readonly kind: "mention"; readonly items: ReadonlyArray<NameOffered> }
	| { readonly kind: "channel"; readonly items: ReadonlyArray<ComposerChannel> }
	| {
			readonly kind: "emoji"
			readonly items: ReadonlyArray<{ readonly emoji: string; readonly name: string }>
	  }

/** What the typeahead offers at the caret: commands, people, channels or emoji, whichever is being typed. */
const typeahead = (model: ComposerModel, props: ComposerProps): Typeahead | null => {
	const commands = commandChoices(model, props)
	if (commands.length > 0) {
		return { kind: "command", items: commands }
	}
	const mentions = mentionChoices(model, props)
	if (mentions.length > 0) {
		return { kind: "mention", items: mentions }
	}
	const channels = channelChoices(model, props)
	if (channels.length > 0) {
		return { kind: "channel", items: channels }
	}
	const emoji = emojiChoices(model, props)
	if (emoji.length > 0) {
		return { kind: "emoji", items: emoji }
	}
	return null
}

/** The draft after picking the typeahead's `index`th choice. */
const pickChoice = (model: ComposerModel, choices: Typeahead, index: number) => {
	switch (choices.kind) {
		case "command": {
			const item = choices.items[index]
			return item === undefined ? null : insertCommand(model.draft, model.caret, item)
		}
		case "mention": {
			const item = choices.items[index]
			return item === undefined ? null : insertNamed(model.draft, model.caret, item.text)
		}
		case "channel": {
			const item = choices.items[index]
			return item === undefined ? null : insertChannel(model.draft, model.caret, item.name)
		}
		case "emoji": {
			const item = choices.items[index]
			return item === undefined ? null : insertEmoji(model.draft, model.caret, item.emoji)
		}
	}
}

/** The most of one group's commands offered at once: typing finds the rest. */
const COMMANDS_SHOWN = 8

/** The slash commands that match what's typed, while the caret is still in a leading "/word". */
const commandChoices = (
	model: ComposerModel,
	props: ComposerProps,
): ReadonlyArray<ComposerCommand> => {
	const commands = props.commands ?? []
	if (model.mention === null || commands.length === 0) {
		return []
	}
	const caret = model.caret ?? model.draft.length
	const typed = /^\/([^\s/]*)$/u.exec(model.draft.slice(0, caret))
	if (typed === null) {
		return []
	}
	const query = (typed[1] ?? "").toLowerCase()
	const shown = new Map<string | undefined, number>()
	return commands.filter(({ name, group }) => {
		const among = shown.get(group) ?? 0
		// a name in parts, "team:review", is found by any of them
		if (among === COMMANDS_SHOWN || !`:${name.toLowerCase()}`.includes(`:${query}`)) {
			return false
		}
		shown.set(group, among + 1)
		return true
	})
}

/** The command a message starts with, when it names one of `commands`. */
const commandIn = (text: string, commands: ReadonlyArray<ComposerCommand>) => {
	const name = /^\/([^\s/]+)/u.exec(text)?.[1]
	return name === undefined ? undefined : commands.find((c) => c.name === name)?.name
}

const fileSize = (bytes: number) =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1024 * 1024
			? `${Math.round(bytes / 1024)} KB`
			: `${(bytes / (1024 * 1024)).toFixed(1)} MB`
const extensionOf = (name: string) => {
	const dot = name.lastIndexOf(".")
	return dot <= 0 ? "FILE" : name.slice(dot + 1, dot + 5).toUpperCase()
}

const retained = (submission: ComposerModel["submission"]) => {
	const send = submission?.send
	const messages = [
		...(submission?.offers ?? []),
		...(send?._tag === "Sending" ? [send, ...send.queued] : []),
	]
	const ids = messages.flatMap((message) => message.files.map((file) => file.id))
	return ids.length === 0 ? {} : { retained: ids }
}

/** New files join the list with ids of their own; the app gets their `File`s once, in `Attached`. */
const addFiles = (
	$: { readonly model: ComposerModel },
	files: ReadonlyArray<{ readonly file: File; readonly preview: string | null }>,
) => {
	const start = $.model.fileSequence ?? 0
	const added = files.map(({ file, preview }, i) => ({
		id: `file-${start + i + 1}`,
		name: file.name === "" ? "Pasted file" : file.name,
		size: file.size,
		type: file.type,
		preview,
		file,
	}))
	const all = [...$.model.files, ...added.map(({ file: _, ...meta }) => meta)]
	return {
		fields: { files: all, fileSequence: start + added.length, dropping: false },
		event: ComposerEvents.Attached({
			...retained($.model.submission),
			names: all.map((f) => f.name),
			files: all,
			added: added.map(({ id, file }) => ({ id, file })),
		}),
	}
}

const ComposerSnapshot = Schema.Struct({
	draft: Schema.String,
	busy: Schema.Boolean,
	disabledReason: Schema.NullOr(Schema.String),
	sending: Schema.optional(Schema.Boolean),
	refusal: Schema.optional(Schema.String),
	mentionable: Schema.optional(Schema.Array(Schema.String)),
})

/** Agents write a message and send it, as a person would. */
const ComposerAgent = Agent.contract<
	ComposerModel,
	ComposerProps,
	typeof ComposerMessage.Type,
	typeof ComposerSnapshot.Type
>({
	component: "Composer",
	message: ComposerMessage,
	id: (props) => props.agentId ?? `composer:${props.label}`,
	label: (_model, props) => props.label,
	snapshot: {
		schema: ComposerSnapshot,
		from: (model, props) => ({
			draft: model.draft,
			busy: props.busy === true,
			disabledReason: props.disabledReason ?? null,
			sending: model.submission === undefined ? undefined : isSending(model),
			refusal: refusalIn(model, props) ?? undefined,
			mentionable:
				props.mentionables === undefined ? undefined : props.mentionables.map((a) => a.name),
		}),
	},
	actions: {
		ChangedDraft: {
			description:
				'Write the message (replaces the draft). Mention someone with "@Name" (see mentionable)',
			enabled: (_model, props) => (props.disabledReason ?? null) === null,
		},
		SubmittedDraft: {
			description: "Send the draft",
			enabled: canSubmit,
			settled: (model) => !isSending(model),
		},
	},
})

const ComposerShown = Html.component({
	name: "Composer",
	props: Schema.Struct({
		/** the id agents see this composer by; derived from `label` when left out */
		agentId: Schema.optional(Schema.String),
		/** puts the cursor in the field when it appears: a screen whose only job is to write */
		/** takes the caret as it is drawn; "fine" only where the pointer is fine (not on a touch screen) */
		autoFocus: Schema.optional(Schema.Union([Schema.Boolean, Schema.Literal("fine")])),
		/** puts the cursor in the field, scrolled into view, each time this changes: the words a comment is about */
		reveal: Schema.optional(Schema.String),
		/** the field's accessible name: "Message the agent" */
		label: Schema.String,
		/** hint text in the empty field; "Write a message…" when left out */
		placeholder: Schema.optional(Schema.String),
		/** the agent is working: sending queues the message */
		busy: Schema.optional(Schema.Boolean),
		/** the agent is running a reply: with nothing written, the send button is Stop */
		running: Schema.optional(Schema.Boolean),
		/**
		 * while the agent runs a reply and something is written, a second choice beside Queue: Stop and
		 * send. Its `Sent` carries `interrupts`, and the app stops the run before it sends
		 */
		stopAndSend: Schema.optional(Schema.Boolean),
		/**
		 * what Enter does while the agent runs a reply: `steer` it, or `queue` for its turn to end. The
		 * other is Cmd or Ctrl+Enter and a second button; each `Sent` says which it is in `how`
		 */
		whileRunning: Schema.optional(Schema.Literals(["steer", "queue"])),
		/** what the Stop that stands in the send button's place is called: "Stop" when left out */
		stopLabel: Schema.optional(Schema.String),
		/** why the person can't send right now ("You've used this week's limit"), or null */
		disabledReason: Schema.optional(Schema.NullOr(Schema.String)),
		/** Keep drafting while the destination gets ready. */
		sendDisabled: Schema.optional(Schema.Boolean),
		/** modes or models to pick from ("Agent", "Ask"); the first is the default */
		modes: Schema.optional(
			Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
		),
		/** the mode in force, when the app keeps it: it hears `PickedMode`, and says the new one here */
		mode: Schema.optional(Schema.String),
		/** what `modes` are, to a screen reader: "Who answers"; "Mode" when left out */
		modesLabel: Schema.optional(Schema.String),
		/** let the person attach files */
		attachments: Schema.optional(Schema.Boolean),
		/** with `attachments`: files dropped or pasted anywhere on the page attach here, as in a chat that is the whole page */
		dropAnywhere: Schema.optional(Schema.Boolean),
		/** who "@" offers: the channel's members and agents */
		mentionables: Schema.optional(Schema.Array(Actor)),
		/**
		 * what else "@" offers, and "#" with it: issues, docs, whatever the app has. The composer says
		 * what is typed (`Named`); the app answers with what it found for those letters
		 */
		names: Schema.optional(
			Schema.Struct({ query: Schema.NullOr(Schema.String), items: Schema.Array(NameOffered) }),
		),
		/** what "/" offers at the start of a message; `Sent.command` names the one used */
		commands: Schema.optional(Schema.Array(ComposerCommand)),
		/** what "#" offers: the channels a message can link to */
		channels: Schema.optional(Schema.Array(ComposerChannel)),
		/** Up in an empty field asks to edit the last message (`RequestedEditLast`) */
		editLast: Schema.optional(Schema.Boolean),
		/** ":" offers emoji by name */
		emoji: Schema.optional(Schema.Boolean),
		/** the text the field starts with: the draft the app kept from `Drafted` (read once, as it mounts) */
		initialDraft: Schema.optional(Schema.String),
		/**
		 * where the composer keeps its own draft in the tab's session: the same key brings it back on the
		 * next mount. Name the place and the person ("ada@acme.com:channel:c1"), so no draft is shown in
		 * another place or to another person. `initialDraft`, when given, comes first.
		 */
		draftKey: Schema.optional(Schema.String),
		/**
		 * With a `draftKey` and an `outcome`: the messages on their way are kept until the app confirms
		 * them, and sent again, each under its `Sent.id`, when the page is drawn anew. Only for an app
		 * that makes one message of every send of one `id`.
		 */
		keepsSending: Schema.optional(Schema.Boolean),
		/**
		 * In place of `keepsSending`, for an app where a message sent twice may be two: the words that
		 * arrived, as the app shows them. One slow on its way is shown above the box, and after a
		 * reload it is offered back, never sent by itself; either only while it is not among these.
		 */
		arrived: Schema.optional(Schema.Array(Schema.String)),
		/** in a thread: the label of a checkbox that sends the reply to the channel too, "Also send to #general" */
		broadcast: Schema.optional(Schema.String),
		/**
		 * Words the app gives back to the person, a message they took back before it was read: put before
		 * what is written, or `after` it, once for each new `id`. Nothing written is lost.
		 */
		given: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					id: Schema.String,
					text: Schema.String,
					after: Schema.optionalKey(Schema.Boolean),
				}),
			),
		),
		/** A file the app puts beside what is written, as if its person had: once for each new `id`. */
		handed: Schema.optional(
			Schema.NullOr(Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) })),
		),
		/**
		 * The person's earlier messages, the newest first: Up in an empty field puts the last one in it,
		 * and Up and Down walk through them until the words are changed or the caret is moved into them.
		 */
		recall: Schema.optional(Schema.Array(Schema.String)),
		/** show the keyboard hints beside the send button (on by default where there's room) */
		hints: Schema.optional(Schema.Boolean),
		/**
		 * one line at rest: the face, the field, the buttons side by side, growing only as words are
		 * written. The box's outline is the same as any composer's.
		 */
		compact: Schema.optional(Schema.Boolean),
		/**
		 * the key that sends: Enter (a chat), or Mod+Enter where messages run to paragraphs (an email, a
		 * support reply), so Enter starts a new line; Enter by default
		 */
		send: Schema.optional(Schema.Literals(["enter", "mod+enter"])),
		/**
		 * The app's answer to the latest send (`Sent.request`). Pass null on the first mount to keep the
		 * draft until the app accepts it; a refusal keeps the draft and shows the reason.
		 */
		outcome: Schema.optional(Schema.NullOr(Outcome)),
		/** what the latest send was refused for is so no more: its words stay, and why is not said */
		refusalOver: Schema.optional(Schema.Boolean),
		/**
		 * a mic beside the attach button: what the person says is written into the field. Shown only
		 * where the browser can hear (its own speech recognition); kira keeps no sound
		 */
		dictation: Schema.optional(Schema.Boolean),
	}),
	model: ComposerModel,
	message: ComposerMessage,
	events: ComposerEvents,
	/**
	 * `tools`: controls beside the attach button, such as a model picker, a mic or a context meter.
	 * `leading`: what starts the line of a `compact` composer, such as the writer's face.
	 */
	slots: ["tools", "leading"],
	restore: (model, props) => {
		// messages still waiting behind one on its way were never sent: back in the box, before
		// what was written since, but for those kept beside the draft, which come back from there
		const send = model.submission?.send
		const isKept = props.draftKey !== undefined && keepsOnItsWay(props)
		const waiting = joined(
			send?._tag === "Sending"
				? send.queued.filter(
						({ files }) => !isKept || (props.keepsSending === true && files.length > 0),
					)
				: [],
		)
		return {
			...model,
			draft: [waiting.words, model.draft].filter((words) => words !== "").join("\n\n"),
			// object URLs don't outlive the page
			files: [...waiting.files, ...model.files].map((file) => ({ ...file, preview: null })),
			dropping: false,
			// the microphone doesn't outlive the page
			hearing: undefined,
			submission: props.outcome === undefined ? undefined : initializeSubmission(),
		}
	},
}).make({
	init: ($) => {
		const model = {
			draft: $.props.initialDraft ?? "",
			caret: null,
			mode: $.props.modes?.[0]?.id ?? null,
			files: [],
			mention: 0,
			submission: $.props.outcome === undefined ? undefined : initializeSubmission(),
		}
		// the words the app gave come first; otherwise the draft kept here, if any
		return $.props.draftKey === undefined || $.props.initialDraft !== undefined
			? model
			: $.set(model).run(restored($.props.draftKey), ...restoredSending($.props))
	},
	onPropsChange: (props, previous) =>
		props.given !== undefined && props.given !== null && props.given.id !== previous.given?.id
			? ComposerMessage.GaveWords({
					text: props.given.text,
					...(props.given.after === undefined ? {} : { after: props.given.after }),
				})
			: props.handed !== undefined &&
				  props.handed !== null &&
				  props.handed.id !== previous.handed?.id
				? ComposerMessage.PickedFiles({ files: incoming([props.handed.file]) })
				: props.draftKey !== previous.draftKey && props.draftKey !== undefined
					? ComposerMessage.ChangedDraftKey({ before: previous.draftKey ?? null })
					: undefined,
	subscriptions: ($) => {
		const outcome = $.props.outcome
		const send = $.model.submission?.send
		const arrived = arrivedOf($.model, $.props)
		const arrivedWords = [...arrived.offers, ...(arrived.box === undefined ? [] : [arrived.box])]
		return [
			ComposerAgent($),
			$.props.keepsSending === true &&
				HtmlSubscription.onConnectivity((online) => ComposerMessage.ChangedConnection({ online })),
			outcome !== undefined &&
				outcome !== null &&
				outcome._tag !== "Pending" &&
				send?._tag === "Sending" &&
				outcome.request === send.request &&
				Subscription.make("composer-submission", outcome.request, () =>
					Stream.make(ComposerMessage.SettledSubmission({ outcome })),
				),
			$.props.arrived !== undefined &&
				send?._tag === "Sending" &&
				$.model.slow !== send.request &&
				Subscription.make("composer-slow", send.request, (request) =>
					Stream.fromEffect(
						Effect.as(Effect.sleep(SLOW_AFTER), ComposerMessage.GrewSlow({ request })),
					),
				),
			arrivedWords.length > 0 &&
				Subscription.make(
					"composer-arrived",
					arrivedWords.map(({ words }) => words).join("\u0001"),
					() => Stream.make(ComposerMessage.FoundArrived()),
				),
			// the microphone is held only while dictation is on, and let go of as it goes off
			$.model.hearing?._tag === "On" &&
				Subscription.make(DICTATION, "on", () =>
					hear.pipe(
						Stream.map((heard) =>
							heard._tag === "Words"
								? ComposerMessage.HeardWords({ text: heard.text, final: heard.final })
								: ComposerMessage.EndedDictation({ why: heard.why }),
						),
					),
				),
		]
	},
	update: {
		// a kept draft fills only a field nothing was typed in yet
		RestoredDraft: ($, { text }) =>
			text === "" || $.model.draft !== "" ? $.model : $.evolve({ draft: text, caret: null }),
		ChangedDraftKey: ($, { before }) =>
			$.props.draftKey === undefined
				? $.model
				: $.model.draft !== ""
					? $.run(
							...(before === null
								? []
								: [KeepDraft.make({ key: before, text: "" }), ...kept($.props, $.model.draft)]),
							...restoredSending($.props),
						)
					: $.run(restored($.props.draftKey), ...restoredSending($.props)),
		// messages kept as on their way when the page went: sent again under their names, in order,
		// and only where nothing is on its way here already
		RestoredSending: ($, { text }) => {
			const { submission } = $.model
			const stored = Option.getOrNull(decodeSending(text))
			if (submission === undefined || submission.send._tag !== "Idle" || stored === null) {
				return $.model
			}
			const entry = "_tag" in stored ? stored : { _tag: "Pending" as const, items: stored }
			const [items, offers] =
				entry._tag === "Offered" ? [[], [entry]] : [entry.items, entry.offers ?? []]
			const back = {
				...submission,
				offers:
					submission.offers.length > 0
						? submission.offers
						: offers.map(({ words, why, unsure, repeats }) => ({
								words,
								files: [],
								why,
								unsure,
								repeats,
							})),
			}
			const [first, ...rest] = items
			if (first === undefined) {
				return $.evolve({ submission: back })
			}
			const go = goes($.props, $.model.online, back, first, rest)
			const started = $.evolve({ submission: go.submission })
			return go.sent === undefined ? started : started.emit(ComposerEvents.Sent(go.sent))
		},
		GrewSlow: ($, { request }) => $.evolve({ slow: request }),
		FoundArrived: ($) => {
			const { submission } = $.model
			if (submission === undefined) {
				return $.model
			}
			const arrived = arrivedOf($.model, $.props)
			const offers = submission.offers.filter((offer) => !arrived.offers.includes(offer))
			const { box } = arrived
			if (box === undefined) {
				const left = { ...submission, offers }
				return $.evolve({ submission: left }).run(...sendingKept($.props, left))
			}
			const left = { ...submission, offers, again: undefined, send: IDLE }
			// a file attached since is not of the message that arrived
			const files = $.model.files.filter(({ id }) => box.files?.includes(id) !== true)
			const taken = $.evolve({ submission: left, draft: "", caret: null, files })
				.emit(ComposerEvents.Drafted({ text: "" }))
				.run(...kept($.props, ""), ...sendingKept($.props, left))
			return files.length === $.model.files.length
				? taken
				: taken.emit(
						ComposerEvents.Attached({
							...retained(left),
							names: files.map((f) => f.name),
							files,
							added: [],
						}),
					)
		},
		ChangedConnection: ($, { online }) => {
			const { submission } = $.model
			const send = submission?.send
			if (
				submission === undefined ||
				!online ||
				send?._tag !== "Sending" ||
				send.waiting !== true ||
				send.message === undefined
			) {
				return $.evolve({ online })
			}
			// back: what was written offline goes now, under the name it was given
			return $.evolve({
				online,
				submission: { ...submission, send: { ...send, waiting: false } },
			}).emit(
				ComposerEvents.Sent({
					...sentOf(send.message, $.props.busy === true),
					request: send.request,
					id: send.id ?? send.request,
				}),
			)
		},
		GaveWords: ($, { text, after }) => {
			const written = after === true ? $.model.draft.trimEnd() : $.model.draft
			const parts = after === true ? [written, text] : [text, written]
			const draft = parts.filter((words) => words !== "").join("\n\n")
			const caret = after === true ? draft.length : text.length
			return $.evolve({ draft, caret, mention: 0, hearing: undefined })
				.emit(ComposerEvents.Drafted({ text: draft }))
				.run(...kept($.props, draft))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: caret }))
		},
		Recalled: ($, { older }) => {
			const at = recalledAt($.model, $.props) + (older ? 1 : -1)
			const text = at < 0 ? "" : $.props.recall?.[at]
			// the oldest stays: there is nothing before it
			return text === undefined
				? $.model
				: $.evolve({
						draft: text,
						caret: text.length,
						mention: null,
						recalled: at < 0 ? undefined : { at, text },
					})
						.emit(ComposerEvents.Drafted({ text }))
						.run(...kept($.props, text))
						.run(HtmlCommand.select(Draft, silent, { start: text.length }))
		},
		// typing ends dictation: the person has taken the field back
		ChangedDraft: ($, { text, caret, end }) => {
			const closed = selectedTo(caret, end) === null ? closedEmoji(text, caret) : null
			if (closed !== null) {
				return $.evolve({
					draft: closed.text,
					caret: closed.caret,
					selectedTo: null,
					mention: 0,
					hearing: undefined,
				})
					.emit(ComposerEvents.Drafted({ text: closed.text }))
					.run(...kept($.props, closed.text))
					.run(HtmlCommand.select(Draft, silent, { start: closed.caret }))
			}
			const typed = $.evolve({
				draft: text,
				caret: caret ?? null,
				selectedTo: selectedTo(caret, end),
				mention: 0,
				hearing: undefined,
			})
				.emit(ComposerEvents.Drafted({ text }))
				.run(...kept($.props, text))
			const query = newlyNamed($.model, $.props, { ...$.model, draft: text, caret: caret ?? null })
			return query === undefined ? typed : typed.emit(ComposerEvents.Named({ query }))
		},
		ClickedDictate: ($) => {
			if ($.props.dictation !== true) {
				return $.model
			}
			if ($.model.hearing?._tag === "On") {
				return $.evolve({ hearing: undefined })
			}
			const at = $.model.caret ?? $.model.draft.length
			return $.evolve({
				hearing: { _tag: "On", before: $.model.draft.slice(0, at), after: $.model.draft.slice(at) },
			})
		},
		HeardWords: ($, { text, final }) => {
			const hearing = $.model.hearing
			if (hearing?._tag !== "On") {
				return $.model
			}
			// settled words join what is before; words still being heard stand until the next ones replace them
			const before = final ? saidAfter(hearing.before, text) : hearing.before
			const draft = withSaid(hearing.before, text, hearing.after)
			return $.evolve({ draft, caret: null, mention: 0, hearing: { ...hearing, before } })
				.emit(ComposerEvents.Drafted({ text: draft }))
				.run(...kept($.props, draft))
		},
		EndedDictation: ($, { why }) =>
			$.model.hearing?._tag !== "On"
				? $.model
				: $.evolve({ hearing: why === null ? undefined : { _tag: "Failed", why } }),
		PressedEditLastKey: ($) =>
			$.model.draft === "" ? $.emit(ComposerEvents.RequestedEditLast()) : $.model,
		ToggledBroadcast: ($, { checked }) => $.evolve({ broadcast: checked }),
		PickedChannel: ($, { name }) => {
			const next = insertChannel($.model.draft, $.model.caret, name)
			return $.evolve({ draft: next.text, caret: next.caret, mention: 0 })
				.emit(ComposerEvents.Drafted({ text: next.text }))
				.run(...kept($.props, next.text))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: next.caret }))
		},
		PickedEmoji: ($, { emoji }) => {
			const next = insertEmoji($.model.draft, $.model.caret, emoji)
			return $.evolve({ draft: next.text, caret: next.caret, mention: 0 })
				.emit(ComposerEvents.Drafted({ text: next.text }))
				.run(...kept($.props, next.text))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: next.caret }))
		},
		MovedCaret: ($, { caret, end }) => {
			const to = selectedTo(caret, end)
			if ($.model.caret === caret && ($.model.selectedTo ?? null) === to) {
				return $.model
			}
			const moved = $.evolve({ caret, selectedTo: to })
			const query = newlyNamed($.model, $.props, { ...$.model, caret })
			return query === undefined ? moved : moved.emit(ComposerEvents.Named({ query }))
		},
		Formatted: ($, { kind, from, to }) => {
			const next = formatSelection($.model.draft, from, to, kind)
			return $.evolve({
				draft: next.text,
				caret: next.from,
				selectedTo: selectedTo(next.from, next.to),
				mention: 0,
			})
				.emit(ComposerEvents.Drafted({ text: next.text }))
				.run(...kept($.props, next.text))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: next.from, end: next.to }))
		},
		ChangedMode: ($, { mode }) => $.evolve({ mode }).emit(ComposerEvents.PickedMode({ mode })),
		// a file picked or pasted leaves the caret in the field, as a dropped one does: the field grows
		// with its card, and the next keys are still the message's
		PickedFiles: ($, { files }) => {
			if ($.props.attachments !== true || files.length === 0) {
				return $.model
			}
			const { fields, event } = addFiles($, files)
			return $.evolve(fields).emit(event).run(HtmlCommand.focus(Draft, silent))
		},
		PastedFiles: ($, { files }) => {
			if ($.props.attachments !== true || files.length === 0) {
				return $.model
			}
			const { fields, event } = addFiles($, files)
			return $.evolve(fields).emit(event).run(HtmlCommand.focus(Draft, silent))
		},
		DroppedFiles: ($, { files }) => {
			if ($.props.attachments !== true || files.length === 0) {
				return $.evolve({ dropping: false })
			}
			const { fields, event } = addFiles($, files)
			return $.evolve(fields).emit(event).run(HtmlCommand.focus(Draft, silent))
		},
		DraggedFilesIn: ($) => ($.model.dropping === true ? $.model : $.evolve({ dropping: true })),
		DraggedFilesOut: ($) => ($.model.dropping === true ? $.evolve({ dropping: false }) : $.model),
		FailedPreview: ($, { file }) =>
			$.evolve({
				files: (files) => files.map((f) => (f.id === file ? { ...f, preview: null } : f)),
			}),
		ClickedRemoveFile: ($, { index }) => {
			if (index < 0 || index >= $.model.files.length) {
				return $.model
			}
			const files = $.model.files.filter((_, i) => i !== index)
			return $.evolve({ files })
				.emit(
					ComposerEvents.Attached({
						...retained($.model.submission),
						names: files.map((f) => f.name),
						files,
						added: [],
					}),
				)
				.run(HtmlCommand.focus(Draft, silent))
		},
		PressedMentionKey: ($, { key }) => {
			const choices = typeahead($.model, $.props)
			if (choices === null) {
				return $.model
			}
			const count = choices.items.length
			const index = Math.min($.model.mention ?? 0, count - 1)
			if (key === "ArrowDown" || key === "ArrowUp") {
				return $.evolve({ mention: (index + (key === "ArrowDown" ? 1 : -1) + count) % count })
			}
			if (key === "Escape") {
				return $.evolve({ mention: null })
			}
			const next = pickChoice($.model, choices, index)
			if (next === null) {
				return $.model
			}
			const picked = $.evolve({ draft: next.text, caret: next.caret, mention: 0 })
				.emit(ComposerEvents.Drafted({ text: next.text }))
				.run(...kept($.props, next.text))
				.run(HtmlCommand.select(Draft, silent, { start: next.caret }))
			// a folder picked is still being named: say so, for what is in it
			const query = newlyNamed($.model, $.props, {
				...$.model,
				draft: next.text,
				caret: next.caret,
			})
			return query === undefined ? picked : picked.emit(ComposerEvents.Named({ query }))
		},
		PickedCommand: ($, { index }) => {
			const command = commandChoices($.model, $.props)[index]
			if (command === undefined) {
				return $.model
			}
			const next = insertCommand($.model.draft, $.model.caret, command)
			return $.evolve({ draft: next.text, caret: next.caret, mention: 0 })
				.emit(ComposerEvents.Drafted({ text: next.text }))
				.run(...kept($.props, next.text))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: next.caret }))
		},
		PressedStopKey: ($) =>
			showsStop($.model, $.props) ? $.emit(ComposerEvents.RequestedStop()) : $.model,
		PickedMention: ($, { index }) => {
			const offered = mentionChoices($.model, $.props)[index]
			if (offered === undefined) {
				return $.model
			}
			const next = insertNamed($.model.draft, $.model.caret, offered.text)
			const picked = $.evolve({ draft: next.text, caret: next.caret, mention: 0 })
				.emit(ComposerEvents.Drafted({ text: next.text }))
				.run(...kept($.props, next.text))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: next.caret }))
			// a folder picked is still being named: say so, for what is in it
			const query = newlyNamed($.model, $.props, {
				...$.model,
				draft: next.text,
				caret: next.caret,
			})
			return query === undefined ? picked : picked.emit(ComposerEvents.Named({ query }))
		},
		ClickedStop: ($) =>
			$.props.running === true ? $.emit(ComposerEvents.RequestedStop()) : $.model,
		SubmittedDraft: ($, { interrupts, how }) => {
			if (!canSubmit($.model, $.props)) {
				return $.model
			}
			const { submission } = $.model
			const message = queuedOf(
				$.model,
				$.props,
				interrupts === true && $.props.stopAndSend === true && $.props.running === true,
				// said only while it is asked for and the agent works: otherwise a message is just sent
				$.props.whileRunning === undefined || $.props.running !== true
					? undefined
					: (how ?? $.props.whileRunning),
			)
			// sent by Send as by Enter, the box is empty at once and the caret is in it for what
			// comes next: Send goes quiet (disabled) once nothing is left to send, and the focus on
			// it would fall to the page, where letters run the page's keys. The microphone is let go
			// of, and the kept draft with it. Where the app answers, the words are on their way
			// until it does; while one is on its way, these wait behind it, in order
			const cleared = { draft: "", caret: null, files: [], broadcast: false, hearing: undefined }
			const go =
				submission === undefined
					? undefined
					: goes($.props, $.model.online, submission, message, [])
			const waiting =
				submission?.send._tag === "Sending"
					? {
							...submission,
							send: {
								...submission.send,
								// named as the request it will go under: the same after a reload
								queued: [
									...submission.send.queued,
									{
										...message,
										id: `${submission.nonce}.${submission.sequence + submission.send.queued.length}`,
									},
								],
							},
						}
					: undefined
			const next =
				submission === undefined || go === undefined
					? $.evolve(cleared).emit(ComposerEvents.Sent(sentOf(message, $.props.busy === true)))
					: waiting !== undefined
						? $.evolve({ ...cleared, submission: waiting })
						: go.sent === undefined
							? $.evolve({ ...cleared, submission: go.submission })
							: $.evolve({ ...cleared, submission: go.submission }).emit(
									ComposerEvents.Sent(go.sent),
								)
			return next
				.emit(ComposerEvents.Drafted({ text: "" }))
				.run(...kept($.props, ""), ...sendingKept($.props, waiting ?? go?.submission))
				.run(HtmlCommand.focus(Draft, silent))
		},
		ClickedDiscard: ($, { at }) => {
			const { submission } = $.model
			const offered = submission?.offers[at]
			if (submission === undefined || offered === undefined) {
				return $.model
			}
			const left = { ...submission, offers: submission.offers.filter((offer) => offer !== offered) }
			const gone = $.evolve({ submission: left }).run(
				...sendingKept($.props, left),
				HtmlCommand.focus(Draft, silent),
			)
			const { files } = $.model
			return offered.files.length === 0
				? gone
				: gone.emit(
						ComposerEvents.Attached({
							...retained(left),
							names: files.map((f) => f.name),
							files,
							added: [],
						}),
					)
		},
		ClickedPutBack: ($, { at }) => {
			const { submission } = $.model
			const offered = submission?.offers[at]
			if (submission === undefined || offered === undefined) {
				return $.model
			}
			const left = {
				...submission,
				offers: submission.offers.filter((offer) => offer !== offered),
				again: offered.again ?? submission.again,
				// what the box held of an earlier refusal is not all it holds now
				send: submission.send._tag === "PutBack" ? IDLE : submission.send,
			}
			// before what was written since, on a line of its own: neither is lost
			const draft = $.model.draft === "" ? offered.words : `${offered.words}\n${$.model.draft}`
			const files = [...offered.files, ...$.model.files]
			const back = $.evolve({
				draft,
				caret: offered.words.length,
				files,
				submission: left,
			})
				.emit(ComposerEvents.Drafted({ text: draft }))
				.run(...recovered($.props, draft, left))
				.run(HtmlCommand.focus(Draft, silent))
				.run(HtmlCommand.select(Draft, silent, { start: offered.words.length }))
			return offered.files.length === 0
				? back
				: back.emit(
						ComposerEvents.Attached({
							...retained(left),
							names: files.map((f) => f.name),
							files,
							added: [],
						}),
					)
		},
		SettledSubmission: ($, { outcome }) => {
			const { submission } = $.model
			if (
				outcome._tag === "Pending" ||
				submission?.send._tag !== "Sending" ||
				submission.send.request !== outcome.request
			) {
				return $.model
			}
			const sent = submission.send
			const why = refusalOf(outcome)
			// taken: the first queued goes next, the rest still behind it
			if (why === null) {
				const [first, ...rest] = sent.queued
				if (first === undefined) {
					const left = { ...submission, send: IDLE, again: undefined }
					return $.evolve({ submission: left }).run(...sendingKept($.props, left))
				}
				const go = goes($.props, $.model.online, { ...submission, again: undefined }, first, rest)
				const next = $.evolve({ submission: go.submission })
				return (go.sent === undefined ? next : next.emit(ComposerEvents.Sent(go.sent))).run(
					...sendingKept($.props, go.submission),
				)
			}
			// refused: it and all queued behind it, in order; back in the box if nothing was written
			// since, else offered beside what was
			const back = joined([sent, ...sent.queued])
			// alone, the message may have been taken: its words sent again are the same message
			const again =
				sent.queued.length === 0
					? {
							id: sent.id ?? sent.request,
							words: sent.words.trim(),
							files: sent.files.map((file) => file.id),
						}
					: undefined
			if (hasContent($.model)) {
				const left = {
					...submission,
					send: IDLE,
					again,
					offers: [...submission.offers, { ...back, why, repeats: sent.repeats, again }],
				}
				return $.evolve({ submission: left }).run(
					...sendingKept($.props, left),
					...(keepsOnItsWay($.props) && $.props.draftKey !== undefined
						? [KeepDraft.make({ key: $.props.draftKey, text: $.model.draft, now: true })]
						: []),
				)
			}
			const put = $.evolve({
				draft: back.words,
				caret: null,
				files: back.files,
				submission: {
					...submission,
					again,
					send: {
						_tag: "PutBack",
						why,
						words: back.words,
						files: back.files.map(({ id }) => id),
						repeats: sent.repeats,
					},
				},
			})
				.emit(ComposerEvents.Drafted({ text: back.words }))
				.run(...recovered($.props, back.words, { ...submission, send: IDLE }))
			return back.files.length === 0
				? put
				: put.emit(
						ComposerEvents.Attached({
							...retained({ ...submission, send: IDLE }),
							names: back.files.map((f) => f.name),
							files: back.files,
							added: [],
						}),
					)
		},
	},
	view: (h, model) => {
		const blocked = (h.props.disabledReason ?? null) !== null
		const modSend = h.props.send === "mod+enter"
		/** what Enter does now: while the agent runs a reply and the app asked to be told which */
		const whenRunning = h.props.running === true ? h.props.whileRunning : undefined
		const send = model.submission?.send
		const sending = send?._tag === "Sending"
		/** its words are above the box: it is slow, and the app does not show them yet */
		const slow = sending && model.slow === send.request && !hasArrived(h.props, send)
		const refusal = putBackFor(model, h.props)
		const mentionables = h.props.mentionables ?? []
		const ahead = typeahead(model, h.props)
		const commands = ahead?.kind === "command" ? ahead.items : []
		const mentions = ahead?.kind === "mention" ? ahead.items : []
		const channelItems = ahead?.kind === "channel" ? ahead.items : []
		const emojiItems = ahead?.kind === "emoji" ? ahead.items : []
		const choices = ahead?.items ?? []
		const active = Math.min(model.mention ?? 0, Math.max(0, choices.length - 1))
		const listId = h.id("mentions")
		const fieldId = h.id("field")
		const stop = showsStop(model, h.props)
		const segments = mentionables.length === 0 ? [] : mentionSegments(model.draft, mentionables)
		const hasChips = segments.some((s) => s._tag === "Mention")
		const suggests =
			mentionables.length > 0 ||
			h.props.names !== undefined ||
			(h.props.commands ?? []).length > 0 ||
			(h.props.channels ?? []).length > 0 ||
			h.props.emoji === true
		const heading =
			ahead === null
				? ""
				: { command: "Commands", mention: "Mention", channel: "Channels", emoji: "Emoji" }[
						ahead.kind
					]
		const accepts = h.props.attachments === true && !blocked
		const hearing = model.hearing?._tag === "On"
		const option = (key: string, i: number) =>
			h.button.key(key).attrs({
				type: "button",
				id: `${listId}-${i}`,
				role: "option",
				tabindex: "-1",
				"aria-selected": `${i === active}`,
				...sx(styles.option, i === active && styles.optionActive),
			})
		const form = h.form
			.attrs({
				"aria-label": h.props.label,
				...sx(
					styles.composer,
					h.props.compact === true && styles.compact,
					model.dropping === true && styles.dropping,
				),
			})
			.on("submit", ComposerMessage.SubmittedDraft({}))
		// files come in three ways: the picker, a paste, and a drop on the composer
		const receiving = accepts
			? form.onMount(
					ReceiveFiles({ page: h.props.dropAnywhere === true, disabled: false }).pipe(
						Mount.map(receivedMessage),
					),
				)
			: form
		const fieldView = h.div
			.key("field")
			.attrs({ id: fieldId, ...sx(styles.field, h.props.compact === true && styles.fieldGrows) })
			.children(
				// over the field while words in it are selected
				model.caret !== null &&
					model.caret !== undefined &&
					model.selectedTo !== null &&
					model.selectedTo !== undefined &&
					!blocked &&
					h.div
						.key("format")
						.attrs(sx(styles.overlay))
						.children(
							h.span
								.key("before")
								.attrs({ "aria-hidden": "true", "data-format-before": "" })
								.children(model.draft.slice(0, model.caret)),
							// the bar is over the words it is for, where they are set in the text
							h.span
								.key("anchor")
								.attrs({ "data-format-anchor": "", ...sx(styles.selectionAnchor) })
								.children(
									FormatBar(h, {
										label: "Format",
										onPress: (kind) =>
											ComposerMessage.Formatted({
												kind,
												from: model.caret ?? 0,
												to: model.selectedTo ?? 0,
											}),
									}),
									h.span
										.key("selected")
										.attrs({ "aria-hidden": "true", "data-format-selected": "" })
										.children(model.draft.slice(model.caret, model.selectedTo)),
								),
							h.span
								.key("after")
								.attrs({ "aria-hidden": "true" })
								.children(model.draft.slice(model.selectedTo), "​"),
						),
				hasChips &&
					h.div
						.key("mirror")
						.attrs({ "aria-hidden": "true", ...sx(styles.mirror) })
						.children(
							...segments.map((s, i) =>
								s._tag === "Text"
									? s.text
									: h.span
											.key(`m${i}`)
											.attrs(sx(styles.chip, s.actor.kind !== "person" && styles.agentChip))
											.children(s.text),
							),
							// a trailing line break needs something after it to take up its line
							"​",
						),
				h.textarea
					.key("draft")
					.ref(Draft)
					.onMount(
						FocusDraft({
							focus: h.props.autoFocus === true || h.props.autoFocus === "fine",
							...(h.props.autoFocus === "fine" ? { fine: true } : {}),
							...(h.props.reveal === undefined ? {} : { reveal: h.props.reveal }),
						}),
					)
					.attrs({
						// typed text runs the way its language does, whatever the page's direction
						dir: "auto",
						"aria-label": h.props.label,
						placeholder:
							h.props.placeholder ??
							(mentionables.length > 0 ? "Write a message… @ to mention" : "Write a message…"),
						rows: "1",
						// a phone keyboard labels its Enter key Send when Enter sends
						enterkeyhint: modSend ? "enter" : "send",
						"aria-keyshortcuts": modSend ? "Meta+Enter Control+Enter" : undefined,
						"aria-controls": choices.length > 0 ? listId : undefined,
						role: suggests ? "combobox" : undefined,
						"aria-expanded": suggests ? `${choices.length > 0}` : undefined,
						"aria-autocomplete": suggests ? "list" : undefined,
						"aria-activedescendant": choices.length > 0 ? `${listId}-${active}` : undefined,
						...sx(styles.textarea),
					})
					.disabled(blocked)
					.value(model.draft)
					.on("input", ({ value, selectionStart, selectionEnd }) =>
						ComposerMessage.ChangedDraft({
							text: value,
							caret: selectionStart,
							end: selectionEnd,
						}),
					)
					.on("selectionchange", ({ selectionStart, selectionEnd }) =>
						ComposerMessage.MovedCaret({ caret: selectionStart, end: selectionEnd }),
					)
					.on(
						"keydown",
						({ key, shift, meta, ctrl, composing, selectionStart, selectionEnd }) =>
							composing
								? undefined
								: (meta || ctrl) && formatOfKey(key, shift) !== undefined
									? ComposerMessage.Formatted({
											kind: formatOfKey(key, shift) ?? "bold",
											from: selectionStart ?? model.draft.length,
											to: selectionEnd ?? selectionStart ?? model.draft.length,
										})
									: choices.length > 0 &&
										  ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(key)
										? ComposerMessage.PressedMentionKey({ key })
										: (key === "ArrowUp" || key === "ArrowDown") &&
											  !shift &&
											  (h.props.recall ?? []).length > 0 &&
											  // from an empty field up; then either way, while the caret stays at the end
											  (model.draft === ""
													? key === "ArrowUp"
													: recalledAt(model, h.props) >= 0 &&
														(selectionStart ?? model.draft.length) === model.draft.length)
											? ComposerMessage.Recalled({ older: key === "ArrowUp" })
											: key === "Escape" && hearing
												? // it lets go of the microphone, and is no part of Escape twice: it is taken here
													ComposerMessage.ClickedDictate()
												: key === "ArrowUp" && model.draft === "" && h.props.editLast === true
													? ComposerMessage.PressedEditLastKey()
													: key === "Enter" && whenRunning !== undefined && (meta || ctrl)
														? // the other of the two, which Enter does not
															ComposerMessage.SubmittedDraft({ how: otherOf(whenRunning) })
														: key === "Enter" && (modSend ? meta || ctrl : !shift)
															? ComposerMessage.SubmittedDraft({})
															: key === "Escape" && stop
																? ComposerMessage.PressedStopKey()
																: undefined,
						{ preventDefault: true },
					),
			)
		const refusalView =
			refusal !== undefined &&
			refusal !== null &&
			h.div.key("refusal").children(InlineNotice(h, { tone: "danger", text: refusal }))
		const actionsView = h.div
			.key("actions")
			.attrs(sx(styles.row))
			.children(
				(h.props.modes?.length ?? 0) > 1 &&
					h.select
						.attrs({ "aria-label": h.props.modesLabel ?? "Mode", ...sx(styles.select) })
						.value(modeOf(model, h.props) ?? "")
						.on("change", ({ value }) => ComposerMessage.ChangedMode({ mode: value }))
						.children(
							...(h.props.modes ?? []).map((m) =>
								h.option.attrs({ value: m.id }).children(m.label),
							),
						),
				h.props.attachments === true &&
					h.label
						.key("attach")
						.attrs({ title: "Attach files", ...sx(styles.attach) })
						.children(
							h.svg
								.attrs({
									viewBox: "0 0 16 16",
									fill: "none",
									"aria-hidden": "true",
									...sx(styles.icon16),
								})
								.children(
									h.path.attrs({
										d: "m13.5 7.5-5.3 5.3a3.2 3.2 0 0 1-4.5-4.5l5.6-5.6a2.1 2.1 0 0 1 3 3L6.7 11.3a1 1 0 0 1-1.5-1.5l5-5",
										stroke: "currentColor",
										"stroke-width": "1.5",
										"stroke-linecap": "round",
										"stroke-linejoin": "round",
									}),
								),
							// a new picker for each send: the files sent are not still picked in it
							h.input
								.key(`attachments-${model.submission?.sequence ?? 0}`)
								.attrs({
									type: "file",
									multiple: "",
									"aria-label": "Attach files",
									...sx(styles.file),
								})
								.on("change", ({ files }) =>
									ComposerMessage.PickedFiles({
										files: incoming(files),
									}),
								),
						),
				h.props.dictation === true &&
					!blocked &&
					canDictate() &&
					h.button
						.key("dictate")
						.attrs({
							type: "button",
							"aria-pressed": hearing ? "true" : "false",
							"aria-label": hearing ? "Stop dictating" : "Dictate",
							title: hearing
								? "Stop dictating"
								: "Dictate: your browser turns what you say into words here, and may send the sound to its maker to do it",
							...sx(styles.attach, styles.dictate, hearing && styles.hearing),
						})
						.on("click", ComposerMessage.ClickedDictate())
						.children(
							h.svg
								.attrs({
									viewBox: "0 0 16 16",
									fill: "none",
									"aria-hidden": "true",
									...sx(styles.icon16),
								})
								.children(
									h.path.attrs({
										d: "M8 1.75a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0v-4a2 2 0 0 0-2-2ZM3.75 7.5a4.25 4.25 0 0 0 8.5 0M8 11.75v2.5",
										stroke: "currentColor",
										"stroke-width": "1.5",
										"stroke-linecap": "round",
										"stroke-linejoin": "round",
									}),
								),
						),
				h.slots.tools,
				hearing &&
					h.span
						.key("hearing")
						.attrs({ role: "status", ...sx(styles.progress) })
						.children("Listening…"),
				model.hearing?._tag === "Failed" &&
					h.span
						.key("unheard")
						.attrs({ role: "alert", ...sx(styles.reason) })
						.children(model.hearing.why),
				h.props.broadcast !== undefined &&
					!blocked &&
					h.label
						.key("broadcast")
						.attrs(sx(styles.broadcast))
						.children(
							h.input
								.attrs({ type: "checkbox", ...sx(styles.broadcastBox) })
								.checked(model.broadcast === true)
								.on("change", ({ checked }) => ComposerMessage.ToggledBroadcast({ checked })),
							h.span.attrs(sx(styles.broadcastLabel)).children(h.props.broadcast),
						),
				blocked &&
					h.span
						.attrs({ role: "status", ...sx(styles.reason) })
						.children(h.props.disabledReason ?? ""),
				h.span.attrs(sx(styles.spacer)),
				// in the row that is always there, so the box keeps its size while a message goes.
				// SEEN: a row of its own came and went with each send, and the box jumped (KIR-530)
				sending &&
					!slow &&
					h.span
						.key("on-its-way")
						.attrs({ role: "status", ...sx(styles.progress, styles.late) })
						.children(
							send?.waiting === true
								? "Waiting to send…"
								: h.props.busy === true
									? "Queuing…"
									: "Sending…",
						),
				h.props.hints !== false &&
					!blocked &&
					h.span
						.key("hints")
						.attrs({ "aria-hidden": "true", ...sx(styles.hints) })
						.children(
							stop
								? h.span.attrs(sx(styles.hint)).children(Kbd(h, "esc", { size: "sm" }), "to stop")
								: h.span
										.attrs(sx(styles.hint))
										.children(
											Kbd(h, modSend ? "mod+enter" : "enter", { size: "sm" }),
											h.props.busy === true ? "to queue" : "to send",
										),
							!modSend &&
								h.span
									.attrs(sx(styles.hint))
									.children(Kbd(h, "shift+enter", { size: "sm" }), "new line"),
						),
				// while it runs and words are written: Stop and send, beside Queue
				!stop &&
					h.props.stopAndSend === true &&
					h.props.running === true &&
					hasContent(model) &&
					h.button
						.key("stop-and-send")
						.attrs({
							type: "button",
							title: "Stop what it is doing, then send this",
							...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })),
						})
						.disabled(blocked)
						.on("click", ComposerMessage.SubmittedDraft({ interrupts: true }))
						.children("Stop and send"),
				// while it works and words are written: the one Enter does not, for a screen with no such keys
				!stop &&
					whenRunning !== undefined &&
					hasContent(model) &&
					h.button
						.key("other-way")
						.attrs({
							type: "button",
							title:
								otherOf(whenRunning) === "steer"
									? "Tell it now, in the turn it is in"
									: "Send once its turn is over",
							...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })),
						})
						.disabled(blocked)
						.on("click", ComposerMessage.SubmittedDraft({ how: otherOf(whenRunning) }))
						.children(otherOf(whenRunning) === "steer" ? "Steer" : "Queue"),
				// one slot: Send, or Stop while the agent runs and nothing is written
				stop
					? h.button
							.key("send")
							.attrs({
								type: "button",
								"aria-label": h.props.stopLabel ?? "Stop",
								title: h.props.stopLabel ?? "Stop",
								...sx(...buttonStyle({ tone: "primary", style: styles.send })),
							})
							.on("click", ComposerMessage.ClickedStop())
							.children(h.span.attrs({ "aria-hidden": "true", ...sx(styles.stopIcon) }))
					: h.button
							.key("send")
							.attrs({
								type: "submit",
								"aria-label":
									whenRunning === undefined
										? h.props.busy === true
											? "Queue"
											: "Send"
										: whenRunning === "steer"
											? "Steer"
											: "Queue",
								// while one is on its way, Enter and Send put the next behind it, and the button says so
								title: sending
									? "Send after the one on its way"
									: whenRunning === undefined
										? h.props.busy === true
											? "Queue"
											: "Send"
										: whenRunning === "steer"
											? "Steer"
											: "Queue",
								// the one filled thing in the composer only once there is something to send
								"data-look": hasContent(model) ? "filled" : "quiet",
								...sx(
									...buttonStyle(
										hasContent(model)
											? { tone: "primary", style: styles.send }
											: { emphasis: "ghost", style: styles.send },
									),
								),
							})
							.disabled(!canSubmit(model, h.props))
							.children(
								h.svg
									.attrs({
										viewBox: "0 0 16 16",
										fill: "none",
										"aria-hidden": "true",
										...sx(styles.icon16),
									})
									.children(
										h.path.attrs({
											d: "M8 13V3M3.5 7.5 8 3l4.5 4.5",
											stroke: "currentColor",
											"stroke-width": "1.75",
											"stroke-linecap": "round",
											"stroke-linejoin": "round",
										}),
									),
							),
			)
		return receiving.children(
			// SEEN: to a computer asleep, one was on its way for 50 seconds with its words nowhere
			slow &&
				h.div
					.key("slow")
					.attrs(sx(styles.onItsWay))
					.children(
						h.span.attrs(sx(styles.onItsWayWords)).children(sentShown(send)),
						h.span.attrs({ role: "status", ...sx(styles.progress) }).children("Sending…"),
					),
			// any other on its way is not echoed here, so its words show once, where the thread puts
			// them when it lands; that it is on its way is said beside Send. Those sent after it wait
			// here, in the order they will go, with their words
			// written offline, the first waits too, and is listed first: it is not on its way yet
			...(send?._tag === "Sending"
				? [...(send.waiting === true ? [send] : []), ...send.queued]
				: []
			).map((queued, index) =>
				h.div
					.key(`queued:${index}`)
					.attrs(sx(styles.onItsWay))
					.children(
						h.span.attrs(sx(styles.onItsWayWords)).children(sentShown(queued)),
						h.span.attrs(sx(styles.progress)).children("Waiting to send"),
					),
			),
			// refused once new words were written: the refused ones, to put back before them
			// and those nobody heard of before the page went
			...(model.submission?.offers ?? []).map((offer, at) =>
				h.div
					.key(`offer:${at}`)
					.attrs({
						role: "group",
						"aria-label": `Not sent: ${sentShown(offer)}`,
						...sx(styles.onItsWay, styles.offered),
					})
					.children(
						h.div.attrs(sx(styles.offeredWhy)).children(
							offer.unsure === true
								? InlineNotice(h, { tone: "warning", text: offer.why })
								: InlineNotice(h, {
										tone: "danger",
										text: `Couldn't send: ${offer.why.replace(/[.!?]+$/u, "")}.`,
									}),
						),
						h.span.attrs(sx(styles.onItsWayWords, styles.offeredWords)).children(sentShown(offer)),
						h.button
							.key("put-back")
							.attrs({ type: "button", ...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })) })
							.on("click", ComposerMessage.ClickedPutBack({ at }))
							.children("Put it back"),
						h.button
							.key("discard")
							.attrs({ type: "button", ...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })) })
							.on("click", ComposerMessage.ClickedDiscard({ at }))
							.children("Discard"),
					),
			),
			model.dropping === true &&
				h.div
					.key("drop")
					.attrs({ "aria-hidden": "true", ...sx(styles.dropHint) })
					.children("Drop to attach"),
			choices.length > 0 &&
				h.div
					.key("mentions")
					.attrs(sx(styles.mentions))
					.popover("manual", true)
					.onMount(AnchorTo({ anchor: fieldId }))
					.children(
						// names stand under their own groups
						ahead?.kind !== "mention" &&
							commands[0]?.group === undefined &&
							h.div.attrs({ "aria-hidden": "true", ...sx(styles.mentionHead) }).children(heading),
						h.div
							.attrs({
								id: listId,
								role: "listbox",
								"aria-label": ahead?.kind === "mention" ? MENTION_LIST : heading,
								...sx(styles.mentionList),
							})
							.onMount(LitInSight({ active }))
							.children(
								...commands.flatMap((c, i) => [
									c.group !== undefined &&
										c.group !== commands[i - 1]?.group &&
										h.div
											.key(`group:${c.group}`)
											.attrs({ role: "presentation", ...sx(styles.mentionHead) })
											.children(c.group),
									option(`${c.group ?? ""}/${c.name}`, i)
										.on("mousedown", ComposerMessage.PickedCommand({ index: i }), {
											preventDefault: true,
										})
										.children(
											h.span.attrs(sx(styles.commandName)).children(`/${c.name}`),
											c.hint !== undefined && h.span.attrs(sx(styles.commandHint)).children(c.hint),
											c.description !== undefined &&
												h.span.attrs(sx(styles.commandText)).children(c.description),
										),
								]),
								...nameRows(h, {
									id: listId,
									items: mentions,
									active,
									pick: (index) => ComposerMessage.PickedMention({ index }),
								}),
								...channelItems.map((c, i) =>
									option(`#${c.id}`, i)
										.on("mousedown", ComposerMessage.PickedChannel({ name: c.name }), {
											preventDefault: true,
										})
										.children(
											h.span
												.attrs({ "aria-hidden": "true", ...sx(styles.optionGlyph) })
												.children("#"),
											h.span.attrs(sx(styles.optionName)).children(c.name),
										),
								),
								...emojiItems.map((e, i) =>
									option(`:${e.name}`, i)
										.on("mousedown", ComposerMessage.PickedEmoji({ emoji: e.emoji }), {
											preventDefault: true,
										})
										.children(
											h.span
												.attrs({ "aria-hidden": "true", ...sx(styles.optionGlyph) })
												.children(e.emoji),
											h.span.attrs(sx(styles.optionName)).children(`:${e.name}:`),
										),
								),
							),
						nameKeys(h),
					),
			model.files.length > 0 &&
				h.ul
					.key("files")
					.attrs({ "aria-label": "Attached files", ...sx(styles.files) })
					.children(
						...model.files.map((file, i) =>
							h.li
								.key(file.id)
								.attrs({ title: file.name, ...sx(styles.fileCard, stylex.defaultMarker()) })
								.children(
									file.preview !== null
										? h.img
												.attrs({
													src: file.preview,
													alt: "",
													width: "40",
													height: "40",
													...sx(styles.thumb),
												})
												.on("error", () => ComposerMessage.FailedPreview({ file: file.id }))
												.onMount(ReleasePreview({ url: file.preview }))
										: h.span
												.attrs({ "aria-hidden": "true", ...sx(styles.fileTile) })
												.children(extensionOf(file.name)),
									h.span
										.attrs(sx(styles.fileText))
										.children(
											h.span.attrs(sx(styles.fileName)).children(file.name),
											h.span.attrs(sx(styles.fileMeta)).children(fileSize(file.size)),
										),
									h.button
										.attrs({
											type: "button",
											"aria-label": `Remove ${file.name}`,
											title: "Remove",
											...sx(styles.remove),
										})
										.on("click", ComposerMessage.ClickedRemoveFile({ index: i }))
										.children(
											h.svg
												.attrs({
													viewBox: "0 0 10 10",
													width: "10",
													height: "10",
													"aria-hidden": "true",
												})
												.children(
													h.path.attrs({
														d: "M2.5 2.5l5 5M7.5 2.5l-5 5",
														stroke: "currentColor",
														"stroke-width": "1.5",
														"stroke-linecap": "round",
													}),
												),
										),
								),
						),
					),
			// one line: what leads, the field and the buttons side by side; a refusal under them
			...(h.props.compact === true
				? [
						h.div
							.key("one-line")
							.attrs({ "data-row": "one-line", ...sx(styles.oneLine) })
							.children(
								h.span.attrs(sx(styles.leading)).children(h.slots.leading),
								fieldView,
								actionsView,
							),
						refusalView,
					]
				: [fieldView, refusalView, actionsView]),
		)
	},
})

/** The composer, with where it keeps a draft under `draftKey`: this tab's session storage. */
export const Composer = ComposerShown.pipe(Component.provide(keptDraftLayer))
