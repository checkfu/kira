import { EVENT_APPS, eventsIn } from "@kira/board/AutomationEvents"
import type { BotWatch } from "@kira/board/BotWatches"
import { FILTERS_MOST } from "@kira/board/BotWatches"
import { RunsIn } from "@kira/board/ConversationRuns"
import { HookAddress } from "../HookAddress.ts"
import { isApp } from "../AutomationEventPick.ts"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "../Asked.ts"
import type { Failure } from "../kira/Client.ts"
import { failureText } from "../kira/Selectors.ts"
import { GetDoor } from "../settings/Door.ts"
import { Command, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	AddBotWatch,
	MakeWatchAddress,
	BotWatches,
	GetMe,
	PauseBotWatch,
	RemoveBotWatch,
	SetWatchRunsIn,
	settledAs,
} from "../Kira.ts"
import { CreateAutomation, SaveAutomationDraft } from "../kira/Automations.ts"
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
import { automationHref, botChatHref } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { notRead, part } from "./parts.ts"
import { plural } from "../Plural.ts"

// What a bot does when someone says something: each time a person's message in a channel says
// the phrase, a new chat starts with the watch's words and what was said, and its answer
// waits there, unread.

/** The `field = value` lines typed, one to a line, without the empty ones. */
const filtersOf = (text: string): ReadonlyArray<string> =>
	text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "")
		.slice(0, FILTERS_MOST)

/** What a task that watches a page asks of its bot each time, with the note it keeps of what it saw. */
export const pagePrompt = (address: string, about: string): string =>
	`Open ${address} and tell me if ${about} changed since last time. Keep a note of what you saw in your memory (Remember, as watched/page.md) so the next time you can compare; say nothing if nothing changed.`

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
	PickedWhen: { value: Schema.Literals(["message", "event", "webhook", "page"]) },
	PickedEvent: { value: Schema.String },
	TypedFilters: { value: Schema.String },
	/** a webhook watch's address is made anew, and shown once */
	ClickedAddress: { id: Schema.String },
	MadeAddress: {
		id: Schema.String,
		address: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	TypedPage: { value: Schema.String },
	TypedPageAbout: { value: Schema.String },
	ClickedWatchPage: {},
	PageWatched: { reason: Schema.NullOr(Schema.String) },
	/** the automation that watches a page is made; its draft is saved next */
	MadePage: { id: Schema.String },
	PickedRunsIn: { value: RunsIn },
	ClickedAdd: {},
	/** the one Add button: the form opens in place, with the caret in what starts the watch */
	OpenedForm: {},
	/** Cancel on the form with nothing typed: it closes */
	ClosedForm: {},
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
	// the one Add, under the list: room between them
	addRow: { marginBlockStart: 8 },
	form: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 12 },
	said: { marginBlock: 0, marginBlockEnd: 12 },
	link: { color: color.accent, textDecoration: "underline" },
})

const WhenField = Html.ref("BotWatches.when", "select")

/** What removing a watch ends, in the words of its kind. */
const endsWith = (kind: BotWatch["kind"], name: string): string => {
	switch (kind) {
		case "phrase":
			return `a message with those words won't start ${name} again.`
		case "event":
			return `when this happens, ${name} won't start again.`
		case "hook":
			return `what is sent to its address won't start ${name} again, and the address stops working.`
	}
}

/** One bot's watches, and a form to set another. */
export const Watches = Html.component({
	name: "BotWatches",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		prompt: Schema.String,
		phrase: Schema.String,
		/** what starts a new watch: a message, something that happens in kira, a webhook; or, the same form's
		 * other kind, a page opened each morning */
		when: Schema.Literals(["message", "event", "webhook", "page"]),
		/** the form is open: Add opens it, and a watch set (or Cancel) closes it */
		adding: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the event picked, and the `field = value` lines that narrow it, one to a line */
		event: Schema.String,
		filters: Schema.String,
		/** a webhook address just made, shown this once, with the watch it is for */
		address: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
		/** "Watch a page": its address, and what to look for */
		page: Schema.String,
		pageAbout: Schema.String,
		/** where a new watch runs */
		runsIn: RunsIn,
		/** the automation made for a page watch, said with a link until another watch begins */
		made: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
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
	// nothing is on its way after Back or a reload, and an address shown once is never written to
	// the browser's history
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked), address: null }),
	queries: {
		watches: { query: BotWatches, args: ({ props }) => ({ bot: props.bot }) },
		// who is typing: what a new watch should do is kept for them alone until it is set
		me: { query: GetMe, args: () => ({}) },
		// where webhooks are delivered, so an address is made to be used
		door: { query: GetDoor, args: () => ({}) },
	},
}).make({
	init: () => ({
		prompt: "",
		phrase: "",
		when: "message",
		adding: false,
		event: "issue.created",
		filters: "",
		address: null,
		page: "",
		pageAbout: "",
		runsIn: "conversation",
		made: null,
		removing: null,
		leaving: STAYING,
		letGo: KEPT,
		asked: IDLE,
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
			PickedWhen: ({ value }) => $.evolve({ when: value }),
			OpenedForm: () =>
				$.evolve({ adding: true, made: null }).run(
					HtmlCommand.Focus.make({ ref: WhenField }).pipe(Command.asNoop),
				),
			ClosedForm: () =>
				isBusy($.model.asked) ||
				$.model.prompt.trim() !== "" ||
				$.model.phrase.trim() !== "" ||
				$.model.page.trim() !== "" ||
				$.model.pageAbout.trim() !== ""
					? $.model
					: $.evolve({ adding: false, asked: withoutFailure($.model.asked), letGo: KEPT }),
			PickedEvent: ({ value }) => $.evolve({ event: value }),
			TypedFilters: ({ value }) => $.evolve({ filters: value }),
			TypedPage: ({ value }) => $.evolve({ page: value }),
			TypedPageAbout: ({ value }) => $.evolve({ pageAbout: value }),
			ClickedAdd: () =>
				isBusy($.model.asked) ||
				$.model.prompt.trim() === "" ||
				($.model.when === "message" && $.model.phrase.trim().length < 2)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							AddBotWatch.make({
								bot: $.props.bot,
								prompt: $.model.prompt.trim(),
								runsIn: $.model.runsIn,
								...($.model.when === "message"
									? { phrase: $.model.phrase.trim() }
									: $.model.when === "event"
										? {
												kind: "event" as const,
												event: $.model.event,
												filters: filtersOf($.model.filters),
											}
										: { kind: "hook" as const }),
							}).pipe(settledAs((reason) => WatchesMessage.Added({ reason }))),
						),
			Added: ({ reason }) =>
				reason === null
					? $.evolve({
							asked: IDLE,
							prompt: "",
							phrase: "",
							filters: "",
							adding: false,
							letGo: KEPT,
						})
					: $.evolve({ asked: ended(reason) }),
			// the address is shown once, as it is made, and never again: only a digest of it is kept
			ClickedAddress: ({ id }) =>
				$.evolve({ asked: withoutFailure($.model.asked), address: null }).run(
					MakeWatchAddress.make({
						id,
						door: Option.getOrNull(
							Option.map(AsyncResult.value($.queries.door), (door) => door.url),
						),
					}).pipe(
						Command.match({
							onSuccess: (address: string) =>
								WatchesMessage.MadeAddress({ id, address, reason: null }),
							onFailure: (failure: typeof Failure.Type) =>
								WatchesMessage.MadeAddress({ id, address: null, reason: failureText(failure) }),
						}),
					),
				),
			MadeAddress: ({ id, address, reason }) =>
				address === null
					? $.evolve({ asked: ended(reason) })
					: $.evolve({ address: { id, text: address } }),
			// "Watch a page": a task that opens it now and then, with a note kept in the bot's memory
			ClickedWatchPage: () =>
				isBusy($.model.asked) || $.model.page.trim() === "" || $.model.pageAbout.trim() === ""
					? $.model
					: $.evolve({ asked: BUSY }).run(
							// a page is watched by an automation now: made with its words for the bot's
							// chat, its person turns it on from its page. Made by the bot, so it is
							// listed as one of its ("From bots", its page's On its own)
							CreateAutomation.make({
								automation: {
									title: `Watch ${$.model.page.trim()}`,
									description: $.model.pageAbout.trim(),
									madeByBot: $.props.bot,
								},
							}).pipe(
								Command.match({
									onSuccess: (made) => WatchesMessage.MadePage({ id: made.id }),
									onFailure: (failure: typeof Failure.Type) =>
										WatchesMessage.PageWatched({ reason: failureText(failure) }),
								}),
							),
						),
			MadePage: ({ id }) =>
				$.evolve({ asked: BUSY, made: id }).run(
					SaveAutomationDraft.make({
						id,
						was: 0,
						definition: {
							trigger: {
								kind: "schedule",
								cron: "0 9 * * *",
								timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
							},
							start: "chat",
							steps: {
								chat: {
									kind: "chat",
									prompt: pagePrompt($.model.page.trim(), $.model.pageAbout.trim()),
									bot: $.props.bot,
									next: null,
								},
							},
							bot: "",
							budget: 0,
						},
					}).pipe(settledAs((reason) => WatchesMessage.PageWatched({ reason }))),
				),
			PageWatched: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, page: "", pageAbout: "", adding: false })
					: // a failed draft save leaves nothing made: the link would point nowhere
						$.evolve({ asked: ended(reason), made: null }),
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
		const removing = watches.find((watch) => watch.id === model.removing)
		const ready =
			model.prompt.trim() !== "" && (model.when !== "message" || model.phrase.trim().length >= 2)
		const unsaved = unsavedHere(model)
		const unread = notRead(h, h.queries.watches)
		// the form is open after Add, and while words typed before a reload wait in it
		const formOpen =
			model.adding ||
			// words let go of keep the form, so that Undo is there to bring them back
			model.letGo._tag === "Discarded" ||
			model.prompt.trim() !== "" ||
			model.phrase.trim() !== "" ||
			model.page.trim() !== "" ||
			model.pageAbout.trim() !== ""
		// Cancel: closes a form with nothing typed in it; typed words are let go of by Discard
		const closer =
			!formOpen ||
			model.prompt.trim() !== "" ||
			model.phrase.trim() !== "" ||
			model.page.trim() !== "" ||
			model.pageAbout.trim() !== ""
				? false
				: Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ type: "button", disabled: isBusy(model.asked) ? "" : undefined })
						.on("click", WatchesMessage.ClosedForm())
						.children("Cancel")
		return h.div.children(
			// what a watch is, said once where the word first comes on a bot's page
			h.p
				.attrs(sx(part.hint, styles.said))
				.children(
					`A watch starts ${h.props.name} when someone writes words you choose in a channel ${h.props.name} can read, when something you pick happens in kira, or when a webhook is delivered to its address. What it answers waits under Bots, unread.`,
				),
			// what came of "Watch this page": the automation is made, off, for its person to turn on
			model.made !== null &&
				h.p
					.attrs(sx(part.hint))
					.children(
						"Made. It is off: turn it on from ",
						h.a
							.attrs({ href: automationHref(model.made), ...sx(styles.link) })
							.children("its page"),
						".",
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
														watch.kind === "phrase"
															? `When a message says "${watch.phrase}"`
															: `When ${watch.phrase.charAt(0).toLowerCase()}${watch.phrase.slice(1)}${watch.filters.length > 0 ? ` (${watch.filters.join(", ")})` : ""}`,
														watch.paused ? " · paused" : "",
														watch.runs > 0 ? ` · ran ${plural(watch.runs, "time")}` : "",
														watch.runsIn === "chat"
															? " · in chats of its own"
															: " · in your conversation",
													),
											),
										model.address?.id === watch.id &&
											h.div
												.attrs(sx(styles.words))
												.children(
													HookAddress(h, "Its webhook address", model.address.text),
													h.span
														.attrs(sx(part.hint))
														.children(
															"Copy it now: kira keeps only a digest of it and won't show it again. Whatever it receives reaches the bot as words from outside.",
														),
												),
										h.div.attrs(sx(styles.buttons)).children(
											watch.kind === "hook" &&
												Button(h, { size: "sm", emphasis: "ghost" })
													.attrs({
														"aria-label": watch.hook ? "Make a new address" : "Make its address",
													})
													.on("click", WatchesMessage.ClickedAddress({ id: watch.id }))
													.children(watch.hook ? "Make a new address" : "Make its address"),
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
			ConfirmDialog(h, {
				key: "remove-watch",
				// a watch that is gone while it is asked about has nothing left to remove: no question about it
				open: removing !== undefined,
				title: `Remove the watch for "${removing?.phrase ?? ""}"?`,
				description: `It stops for good: ${endsWith(removing?.kind ?? "phrase", h.props.name)} What ${h.props.name} already answered stays.`,
				confirmLabel: "Remove watch",
				onCancel: WatchesMessage.CanceledRemove(),
				onConfirm: WatchesMessage.ConfirmedRemove(),
			}),
			!formOpen
				? h.div
						.attrs(sx(styles.buttons, styles.addRow))
						.children(
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": "Add a watch" })
								.on("click", WatchesMessage.OpenedForm())
								.children("Add a watch"),
						)
				: h.form
						.attrs({ "aria-label": "Set a watch", ...sx(styles.form) })
						.on(
							"submit",
							model.when === "page"
								? WatchesMessage.ClickedWatchPage()
								: WatchesMessage.ClickedAdd(),
						)
						.children(
							FormField(h, { id: `watch-when-${h.props.bot}`, label: "Starts when" }, (attrs) =>
								Select(h, { size: "sm" })
									.ref(WhenField)
									.attrs(attrs)
									.on("change", ({ value }) =>
										WatchesMessage.PickedWhen({
											value:
												value === "event"
													? "event"
													: value === "webhook"
														? "webhook"
														: value === "page"
															? "page"
															: "message",
										}),
									)
									.children(
										h.option
											.key("message")
											.attrs({
												value: "message",
												selected: model.when === "message" ? "" : undefined,
											})
											.children("A message says…"),
										h.option
											.key("event")
											.attrs({ value: "event", selected: model.when === "event" ? "" : undefined })
											.children("Something happens in kira"),
										h.option
											.key("webhook")
											.attrs({
												value: "webhook",
												selected: model.when === "webhook" ? "" : undefined,
											})
											.children("A webhook arrives"),
										h.option
											.key("page")
											.attrs({ value: "page", selected: model.when === "page" ? "" : undefined })
											.children("A page, each morning"),
									),
							),
							model.when === "event" && [
								FormField(h, { id: `watch-event-${h.props.bot}`, label: "What happens" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.on("change", ({ value }) => WatchesMessage.PickedEvent({ value }))
										.children(
											Object.keys(EVENT_APPS).flatMap((app) => {
												if (!isApp(app)) {
													return []
												}
												const events = eventsIn(app)
												return events.length === 0
													? []
													: [
															h.optgroup
																.key(app)
																.attrs({ label: EVENT_APPS[app] })
																.children(
																	events.map((event) =>
																		h.option
																			.key(event.id)
																			.attrs({
																				value: event.id,
																				selected: event.id === model.event ? "" : undefined,
																			})
																			.children(event.words),
																	),
																),
														]
											}),
										),
								),
								FormField(
									h,
									{ id: `watch-filters-${h.props.bot}`, label: "Only when (optional)" },
									(attrs) =>
										Textarea(h, { size: "sm" })
											.attrs({ ...attrs, rows: "2", placeholder: "priority = urgent" })
											.value(model.filters)
											.on("input", ({ value }) => WatchesMessage.TypedFilters({ value })),
								),
							],
							model.when === "webhook" &&
								h.p
									.attrs(sx(part.hint))
									.children(
										"It gets an address of its own once it is set: you make it on the watch, and see it once. What is sent there reaches the bot as words from outside, up to 16 KB.",
									),
							model.when === "message" &&
								FormField(
									h,
									{ id: `watch-phrase-${h.props.bot}`, label: "When a message says" },
									(attrs) =>
										Input(h, { size: "sm" })
											.attrs({ ...attrs, maxLength: "80", placeholder: "outage" })
											.value(model.phrase)
											.on("input", ({ value }) => WatchesMessage.TypedPhrase({ value })),
								),
							model.when !== "page" && [
								FormField(h, { id: `watch-runs-in-${h.props.bot}`, label: "Runs in" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.on("change", ({ value }) =>
											WatchesMessage.PickedRunsIn({
												value: value === "chat" ? "chat" : "conversation",
											}),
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
												.attrs({
													value: "chat",
													selected: model.runsIn === "chat" ? "" : undefined,
												})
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
										.attrs({
											type: "submit",
											disabled: !ready || isBusy(model.asked) ? "" : undefined,
										})
										.children(isBusy(model.asked) ? "Setting…" : "Set watch"),
									unsaved,
									letGo: model.letGo,
									discard: WatchesMessage.DiscardedPrompt(),
									undo: WatchesMessage.UndidDiscard(),
									after: closer,
								}),
							],
							model.when === "page" && [
								h.p
									.attrs(sx(part.hint))
									.children(
										`Watch a page: ${h.props.name} opens it each morning and tells you if something changed, keeping a note of what it saw.`,
									),
								FormField(h, { id: `watch-page-${h.props.bot}`, label: "Page address" }, (attrs) =>
									Input(h, { size: "sm" })
										.attrs({ ...attrs, type: "url", placeholder: "https://example.com/pricing" })
										.value(model.page)
										.on("input", ({ value }) => WatchesMessage.TypedPage({ value })),
								),
								FormField(
									h,
									{ id: `watch-page-about-${h.props.bot}`, label: "What to look for" },
									(attrs) =>
										Input(h, { size: "sm" })
											.attrs({ ...attrs, placeholder: "the prices" })
											.value(model.pageAbout)
											.on("input", ({ value }) => WatchesMessage.TypedPageAbout({ value })),
								),
								// as wide as its words: the form is a column, and a button in one would stretch
								h.div.attrs(sx(styles.buttons)).children(
									Button(h, { size: "sm" })
										.attrs({
											type: "submit",
											disabled:
												model.page.trim() === "" ||
												model.pageAbout.trim() === "" ||
												isBusy(model.asked)
													? ""
													: undefined,
										})
										.children(isBusy(model.asked) ? "Setting…" : "Watch this page"),
									closer,
								),
							],
						),
			// under the button that was pressed: over the form it stood a screen away
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
