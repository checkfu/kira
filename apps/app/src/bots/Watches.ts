import type { BotWatch } from "@kira/board/BotWatches"
import { RunsIn } from "@kira/board/ConversationRuns"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "../Asked.ts"
import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	AddBotWatch,
	BotWatches,
	GetMe,
	PauseBotWatch,
	RemoveBotWatch,
	SetWatchRunsIn,
	settledAs,
} from "../Kira.ts"
import {
	Kept,
	KEPT,
	leaveAsked,
	Leaving,
	SENT,
	STAYING,
	submitRow,
	typedWords,
	UnsavedText,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
} from "../UnsavedText.ts"
import { botChatHref } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { notRead, part } from "./parts.ts"

// What a bot does when someone says something: each time a person's message in a channel says
// the phrase, a new chat starts with the watch's words and what was said, and its person hears
// the answer in their inbox.

/** What Discard let go of, until it is typed over, set, or brought back with Undo. */
const LetGo = Schema.Union([Kept, Schema.TaggedStruct("Discarded", { prompt: Schema.String })])

const WatchesMessage = UiSchema.TaggedEnum({
	TypedPrompt: { value: Schema.String },
	/** what to do, typed before a reload and not set: the form's again */
	RestoredPrompt: { text: Schema.String },
	/** Discard: what to do, typed and not set, is let go of */
	DiscardedPrompt: {},
	/** Undo, after Discard: what to do is the form's again */
	UndidDiscard: {},
	TypedPhrase: { value: Schema.String },
	PickedRunsIn: { value: RunsIn },
	ClickedAdd: {},
	ClickedPause: { id: Schema.String, paused: Schema.Boolean },
	/** a watch set to run in the conversation, or a chat of its own */
	ChangedRunsIn: { id: Schema.String, value: RunsIn },
	ClickedRemove: { id: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	Added: { reason: Schema.NullOr(Schema.String) },
	/** a move away while what to do is typed and not set: asked about first */
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
})

/** What to do, against nothing set: sent with Set watch, nothing asks while it is on its way. */
const unsavedHere = (model: { readonly prompt: string; readonly asked: Asked }) =>
	unsavedOf("", isBusy(model.asked) ? SENT : typedWords(model.prompt))

const styles = stylex.create({
	list: { display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0 },
	watch: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		listStyle: "none",
	},
	words: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
		flexGrow: 1,
		// wide enough to read: on a narrow screen the buttons go under the words, not beside them
		flexBasis: 220,
	},
	prompt: {
		fontSize: font.base,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	buttons: { display: "flex", alignItems: "center", flexShrink: 0 },
	form: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 12 },
	said: { marginBlock: 0, marginBlockEnd: 12 },
})

/** One bot's watches, and a form to set another. */
export const Watches = Html.component({
	name: "BotWatches",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		prompt: Schema.String,
		phrase: Schema.String,
		/** where a new watch runs */
		runsIn: RunsIn,
		/** the add on its way, or the last thing asked here that did not happen */
		asked: Asked,
		/** the watch whose removal is being asked about, if any */
		removing: Schema.NullOr(Schema.String),
		/** a move away asked about while what to do is not set */
		leaving: Leaving,
		/** what Discard let go of, for Undo */
		letGo: LetGo.pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
	}),
	message: WatchesMessage,
	queries: {
		watches: { query: BotWatches, args: ({ props }) => ({ bot: props.bot }) },
		// who is typing: what a new watch should do is kept for them alone until it is set
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({
		prompt: "",
		phrase: "",
		runsIn: "conversation",
		asked: IDLE,
		removing: null,
		leaving: STAYING,
		letGo: KEPT,
	}),
	subscriptions: ($) =>
		unsavedGuard(`watch:${$.props.bot}`, unsavedHere($.model), $.model.leaving, (attempt) =>
			WatchesMessage.Leaving({ attempt }),
		),
	update: ($, message) => {
		const settled = settledAs((reason) => WatchesMessage.Settled({ reason }))
		return WatchesMessage.match(message, {
			TypedPrompt: ({ value }) => $.evolve({ prompt: value, letGo: KEPT }),
			RestoredPrompt: ({ text }) => $.evolve({ prompt: text, letGo: KEPT }),
			DiscardedPrompt: () =>
				$.evolve({ prompt: "", letGo: { _tag: "Discarded", prompt: $.model.prompt } }),
			UndidDiscard: () =>
				$.model.letGo._tag === "Discarded"
					? $.evolve({ prompt: $.model.letGo.prompt, letGo: KEPT })
					: $.model,
			TypedPhrase: ({ value }) => $.evolve({ phrase: value }),
			PickedRunsIn: ({ value }) => $.evolve({ runsIn: value }),
			ClickedAdd: () =>
				isBusy($.model.asked) || $.model.prompt.trim() === "" || $.model.phrase.trim().length < 2
					? $.model
					: $.evolve({ asked: BUSY }).run(
							AddBotWatch.make({
								bot: $.props.bot,
								prompt: $.model.prompt.trim(),
								phrase: $.model.phrase.trim(),
								runsIn: $.model.runsIn,
							}).pipe(settledAs((reason) => WatchesMessage.Added({ reason }))),
						),
			Added: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, prompt: "", phrase: "", letGo: KEPT })
					: $.evolve({ asked: ended(reason) }),
			ChangedRunsIn: ({ id, value }) =>
				$.evolve({ asked: withoutFailure($.model.asked) }).run(
					SetWatchRunsIn.make({ id, runsIn: value }).pipe(settled),
				),
			ClickedPause: ({ id, paused }) =>
				$.evolve({ asked: withoutFailure($.model.asked) }).run(
					PauseBotWatch.make({ id, paused }).pipe(settled),
				),
			// asked first: a watch removed is gone for good
			ClickedRemove: ({ id }) => $.evolve({ removing: id }),
			CanceledRemove: () => $.evolve({ removing: null }),
			ConfirmedRemove: () => {
				const id = $.model.removing
				return id === null
					? $.model
					: $.evolve({ removing: null, asked: withoutFailure($.model.asked) }).run(
							RemoveBotWatch.make({ id }).pipe(settled),
						)
			},
			// a failure is said; a thing that happened takes down none but its own
			Settled: ({ reason }) => (reason === null ? $.model : $.evolve({ asked: ended(reason) })),
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		})
	},
	view: (h, model) => {
		const failed = failureOf(model.asked)
		const watches: ReadonlyArray<BotWatch> = Option.getOrElse(
			AsyncResult.value(h.queries.watches),
			() => [],
		)
		const ready = model.prompt.trim() !== "" && model.phrase.trim().length >= 2
		const unsaved = unsavedHere(model)
		const unread = notRead(h, h.queries.watches)
		return h.div.children(
			// what a watch is, said once where the word first comes on a bot's page
			h.p
				.attrs(sx(part.hint, styles.said))
				.children(
					`A watch starts a chat with ${h.props.name} when someone writes words you choose in a channel ${h.props.name} can read. You hear its answer in your inbox.`,
				),
			unread !== null
				? unread
				: watches.length === 0
					? h.p
							.attrs(sx(part.hint))
							.children(`Nothing yet. Try a word or phrase such as "outage" or "invoice overdue".`)
					: h.ul.attrs(sx(styles.list)).children(
							watches.map((watch) =>
								h.li
									.key(watch.id)
									.attrs(sx(styles.watch))
									.children(
										h.div
											.attrs(sx(styles.words))
											.children(
												h.span.attrs(sx(styles.prompt)).children(watch.prompt),
												h.span
													.attrs(sx(part.hint))
													.children(
														`When a message says "${watch.phrase}"`,
														watch.paused ? " · paused" : "",
														watch.runs > 0
															? ` · ran ${watch.runs} ${watch.runs === 1 ? "time" : "times"}`
															: "",
														watch.runsIn === "chat"
															? " · in chats of its own"
															: " · in your conversation",
													),
											),
										h.div.attrs(sx(styles.buttons)).children(
											watch.lastChat !== null &&
												h.a
													.attrs({ href: botChatHref(watch.lastChat), ...sx(part.hint) })
													.children("Last answer"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": `${watch.runsIn === "chat" ? "Run in your conversation" : "Run in chats of its own"}: ${watch.phrase}`,
												})
												.on(
													"click",
													WatchesMessage.ChangedRunsIn({
														id: watch.id,
														value: watch.runsIn === "chat" ? "conversation" : "chat",
													}),
												)
												.children(watch.runsIn === "chat" ? "Run in conversation" : "Run in chats"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.on(
													"click",
													WatchesMessage.ClickedPause({ id: watch.id, paused: !watch.paused }),
												)
												.children(watch.paused ? "Resume" : "Pause"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({ "aria-label": `Remove the watch for "${watch.phrase}"` })
												.on("click", WatchesMessage.ClickedRemove({ id: watch.id }))
												.children("Remove"),
										),
									),
							),
						),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			ConfirmDialog(h, {
				key: "remove-watch",
				open: model.removing !== null,
				title: `Remove the watch for "${watches.find((watch) => watch.id === model.removing)?.phrase ?? ""}"?`,
				description:
					"It stops for good: a message with those words won't start a chat again. The chats it started stay.",
				confirmLabel: "Remove watch",
				onCancel: WatchesMessage.CanceledRemove(),
				onConfirm: WatchesMessage.ConfirmedRemove(),
			}),
			h.form
				.attrs({ "aria-label": "Set a watch", ...sx(styles.form) })
				.on("submit", WatchesMessage.ClickedAdd())
				.children(
					FormField(
						h,
						{ id: `watch-phrase-${h.props.bot}`, label: "When a message says" },
						(attrs) =>
							Input(h, { size: "sm" })
								.attrs({ ...attrs, maxLength: "80", placeholder: "outage" })
								.value(model.phrase)
								.on("input", ({ value }) => WatchesMessage.TypedPhrase({ value })),
					),
					FormField(h, { id: `watch-runs-in-${h.props.bot}`, label: "Runs in" }, (attrs) =>
						Select(h, { size: "sm" })
							.attrs(attrs)
							.on("change", ({ value }) =>
								WatchesMessage.PickedRunsIn({ value: value === "chat" ? "chat" : "conversation" }),
							)
							.children(
								h.option
									.key("conversation")
									.attrs({
										value: "conversation",
										selected: model.runsIn === "conversation" ? "" : undefined,
									})
									.children("Your conversation with it"),
								h.option
									.key("chat")
									.attrs({ value: "chat", selected: model.runsIn === "chat" ? "" : undefined })
									.children("A chat of its own"),
							),
					),
					FormField(h, { id: `watch-prompt-${h.props.bot}`, label: "What to do" }, (attrs) =>
						Textarea(h, { size: "sm" })
							.attrs({
								...attrs,
								rows: "2",
								placeholder: "Look into what was reported and tell me what you find.",
							})
							.value(model.prompt)
							.on("input", ({ value }) => WatchesMessage.TypedPrompt({ value })),
					),
					submitRow(h, {
						// what to do, typed and not set: kept for a reload, asked about before leaving
						before: UnsavedText(h, {
							key: `unsaved:watch:${h.props.bot}`,
							props: {
								draftKey: unsavedKey(h.queries.me, `watch-prompt:${h.props.bot}`),
								saved: "",
								typed: model.prompt,
								leaving: model.leaving,
							},
							onEmit: {
								Restored: ({ text }) => WatchesMessage.RestoredPrompt({ text }),
								KeptEditing: () => WatchesMessage.KeptEditing(),
								Left: () => WatchesMessage.Left(),
							},
						}),
						submit: Button(h, { size: "sm" })
							.attrs({ type: "submit", disabled: !ready || isBusy(model.asked) ? "" : undefined })
							.children(isBusy(model.asked) ? "Setting…" : "Set watch"),
						unsaved,
						letGo: model.letGo,
						discard: WatchesMessage.DiscardedPrompt(),
						undo: WatchesMessage.UndidDiscard(),
					}),
				),
		)
	},
})
