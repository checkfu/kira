import { EVENT_APPS, eventsIn } from "@kira/board/AutomationEvents"
import type { BotWatch } from "@kira/board/BotWatches"
import type { AppCall, WatchedPage } from "@kira/board/WatchedPages"
import type { Connection } from "@kira/board/Connections"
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
import type { AsyncResult } from "effect/reactivity"
import {
	AddBotWatch,
	MakeWatchAddress,
	BotWatches,
	CheckWatchedPage,
	ConnectionsOf,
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
import { botChatHref, botSettingsHref } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { notRead, part } from "./parts.ts"
import {
	AppPicked,
	askedOfApp,
	askedWith,
	NO_APP,
	watchableApps,
	watchedAppFields,
} from "./WatchedApp.ts"
import { plural } from "../Plural.ts"
import { ago } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { stillOpen } from "../StillOpen.ts"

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

/** How often a watched page may be read, in minutes, and what each is called. */
const PAGE_EVERY: ReadonlyArray<readonly [minutes: number, words: string]> = [
	[5, "Every 5 minutes"],
	[15, "Every 15 minutes"],
	[60, "Every hour"],
	[360, "Every 6 hours"],
	[1440, "Every day"],
]

/** How often a page is read, as its watch says it. */
export const everyWords = (minutes: number): string =>
	(PAGE_EVERY.find(([each]) => each === minutes)?.[1] ?? `Every ${minutes} minutes`).toLowerCase()

/** How a watched page or app stands: when it was read last, and when it last said something new. */
const pageStanding = (page: WatchedPage, now: number | null): string =>
	page.checkedAt === null
		? "not checked yet"
		: page.fault !== null
			? `couldn't be ${page.call === null ? "read" : "asked"} ${ago(page.checkedAt, now)}: ${page.fault}`
			: page.blank
				? `last checked ${ago(page.checkedAt, now)}, and ${page.pick !== null ? "no line says that" : page.call === null ? "no words were on it: it may draw them later" : "it answered nothing"}`
				: `last checked ${ago(page.checkedAt, now)}, ${page.changedAt === null ? "no change yet" : `last changed ${ago(page.changedAt, now)}`}`

/** What can start a new watch, as the form offers it. */
const WHENS = [
	["message", "A message says…"],
	["event", "Something happens in kira"],
	["webhook", "A webhook arrives"],
	["page", "A page changes"],
	["app", "A connected app has something new"],
] as const
const When = Schema.Literals(["message", "event", "webhook", "page", "app"])

const Draft = Schema.Struct({
	prompt: Schema.String,
	phrase: Schema.String,
	filters: Schema.String,
	page: Schema.String,
	pick: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	app: AppPicked.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NO_APP))),
})
type Draft = typeof Draft.Type
const EMPTY: Draft = { prompt: "", phrase: "", filters: "", page: "", pick: "", app: NO_APP }

/**
 * Whether the form says what starts the watch: a phrase, a page's address, all an app is asked
 * (`call`), or a kind that needs none of them.
 */
const startsOn = (
	model: Draft & { readonly when: typeof When.Type },
	call: AppCall | undefined,
): boolean => {
	switch (model.when) {
		case "message":
			return model.phrase.trim().length >= 2
		case "page":
			return model.page.trim() !== ""
		case "app":
			return call !== undefined
		case "event":
		case "webhook":
			return true
	}
}

const firstTyped = (model: Draft) =>
	[
		model.prompt,
		model.phrase,
		model.filters,
		model.page,
		model.pick,
		...Object.values(model.app.given),
	].find((text) => text !== "") ?? ""

/** The bot's apps a watch can ask, as far as they are read: none before that. */
const appsRead = (
	bot: string,
	connections: AsyncResult.AsyncResult<ReadonlyArray<Connection>, unknown>,
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
) =>
	watchableApps(
		Option.getOrElse(stillOpen(connections), () => []),
		bot,
		Option.getOrUndefined(stillOpen(me))?.email,
	)

/** What Discard let go of, until it is typed over, set, or brought back with Undo. */
const LetGo = Schema.Union([Kept, Schema.TaggedStruct("Discarded", { draft: Draft })])

const WatchesMessage = UiSchema.TaggedEnum({
	TypedPrompt: { value: Schema.String },
	/** what to do, typed before a reload and not set: the form's again */
	RestoredPrompt: { text: Schema.String },
	/** Discard the unsaved watch */
	DiscardedDraft: {},
	/** Restore the discarded watch */
	UndidDiscard: {},
	TypedPhrase: { value: Schema.String },
	PickedWhen: { value: When },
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
	TypedPick: { value: Schema.String },
	PickedEvery: { value: Schema.String },
	/** the app a watch asks, then its tool, then what the tool is given */
	PickedApp: { id: Schema.String },
	PickedTool: { name: Schema.String },
	TypedGiven: { path: Schema.String, value: Schema.String },
	/** "Check now" on a watch of a page or an app */
	ClickedCheck: { id: Schema.String },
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

const unsavedHere = (model: Draft & { readonly asked: Asked }) =>
	unsavedOf("", isBusy(model.asked) ? SENT : typedWords(firstTyped(model)))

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
	// five of them are wider than a phone
	buttons: { display: "flex", flexWrap: "wrap", alignItems: "center" },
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
		case "page":
			return `kira won't read the page again, and a change on it won't start ${name}.`
		case "app":
			return `kira won't ask the app again, and a new answer from it won't start ${name}.`
	}
}

/** One bot's watches, and a form to set another. */
export const Watches = Html.component({
	name: "BotWatches",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		...Draft.fields,
		/** what starts a new watch: a message, something that happens in kira, a webhook, a
		 * page that changed, or a connected app that answers something new */
		when: When,
		/** the form is open: Add opens it, and a watch set (or Cancel) closes it */
		adding: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the event picked, and the `field = value` lines that narrow it, one to a line */
		event: Schema.String,
		/** The watch awaiting an address, then the address shown once. */
		address: Schema.NullOr(
			Schema.Struct({ id: Schema.String, text: Schema.NullOr(Schema.String) }),
		),
		/** a page's address, the words its lines must say, and how often it is read, in minutes */
		every: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(60))),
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
	reads: { now: nowSource },
	// nothing is on its way after Back or a reload, and an address shown once is never written to
	// the browser's history
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked), address: null }),
	queries: {
		watches: { query: BotWatches, args: ({ props }) => ({ bot: props.bot }) },
		// who is typing: what a new watch should do is kept for them alone until it is set
		me: { query: GetMe, args: () => ({}) },
		// where webhooks are delivered, so an address is made to be used
		door: { query: GetDoor, args: () => ({}) },
		// read only for a watch on an app
		connections: {
			query: ConnectionsOf,
			args: ({ model }) => (model.when === "app" ? {} : undefined),
		},
	},
}).make({
	init: () => ({
		...EMPTY,
		when: "message",
		adding: false,
		event: "issue.created",
		address: null,
		every: 60,
		runsIn: "conversation",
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
			DiscardedDraft: () => {
				const { prompt, phrase, filters, page, pick, app } = $.model
				return $.evolve({
					...EMPTY,
					letGo: { _tag: "Discarded", draft: { prompt, phrase, filters, page, pick, app } },
				})
			},
			UndidDiscard: () =>
				$.model.letGo._tag === "Discarded"
					? $.evolve({ ...$.model.letGo.draft, letGo: KEPT })
					: $.model,
			TypedPhrase: ({ value }) => $.evolve({ letGo: KEPT, phrase: value }),
			PickedRunsIn: ({ value }) => $.evolve({ letGo: KEPT, runsIn: value }),
			PickedWhen: ({ value }) => $.evolve({ letGo: KEPT, when: value }),
			OpenedForm: () =>
				$.evolve({ letGo: KEPT, adding: true }).run(
					HtmlCommand.Focus.make({ ref: WhenField }).pipe(Command.asNoop),
				),
			ClosedForm: () =>
				isBusy($.model.asked) || firstTyped($.model) !== ""
					? $.model
					: $.evolve({ letGo: KEPT, adding: false, asked: withoutFailure($.model.asked) }),
			PickedEvent: ({ value }) => $.evolve({ letGo: KEPT, event: value }),
			TypedFilters: ({ value }) => $.evolve({ letGo: KEPT, filters: value }),
			TypedPage: ({ value }) => $.evolve({ letGo: KEPT, page: value }),
			TypedPick: ({ value }) => $.evolve({ letGo: KEPT, pick: value }),
			PickedEvery: ({ value }) =>
				$.evolve({
					letGo: KEPT,
					every: PAGE_EVERY.find(([each]) => String(each) === value)?.[0] ?? 60,
				}),
			PickedApp: ({ id }) => $.evolve({ letGo: KEPT, app: { ...NO_APP, connection: id } }),
			PickedTool: ({ name }) =>
				$.evolve({
					letGo: KEPT,
					app: { ...NO_APP, connection: $.model.app.connection, tool: name },
				}),
			TypedGiven: ({ path, value }) =>
				$.evolve({
					letGo: KEPT,
					app: { ...$.model.app, given: { ...$.model.app.given, [path]: value } },
				}),
			ClickedCheck: ({ id }) =>
				$.evolve({ asked: withoutFailure($.model.asked) }).run(
					CheckWatchedPage.make({ id }).pipe(settled),
				),
			ClickedAdd: () => {
				const call = askedOfApp(
					appsRead($.props.bot, $.queries.connections, $.queries.me),
					$.model.app,
				)
				return isBusy($.model.asked) || $.model.prompt.trim() === "" || !startsOn($.model, call)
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
										: $.model.when === "page"
											? {
													kind: "page" as const,
													page: {
														url: $.model.page.trim(),
														every: $.model.every,
														...($.model.pick.trim() === "" ? {} : { pick: $.model.pick.trim() }),
													},
												}
											: $.model.when === "app" && call !== undefined
												? {
														kind: "app" as const,
														app: {
															...call,
															every: $.model.every,
															...($.model.pick.trim() === "" ? {} : { pick: $.model.pick.trim() }),
														},
													}
												: { kind: "hook" as const }),
							}).pipe(settledAs((reason) => WatchesMessage.Added({ reason }))),
						)
			},
			Added: ({ reason }) =>
				reason === null
					? $.evolve({
							asked: IDLE,
							...EMPTY,
							adding: false,
							letGo: KEPT,
						})
					: $.evolve({ asked: ended(reason) }),
			// the address is shown once, as it is made, and never again: only a digest of it is kept
			ClickedAddress: ({ id }) =>
				$.model.address?.text === null
					? $.model
					: $.evolve({ asked: withoutFailure($.model.asked), address: { id, text: null } }).run(
							MakeWatchAddress.make({
								id,
								door: Option.getOrNull(Option.map(stillOpen($.queries.door), (door) => door.url)),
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
					? $.evolve({ asked: ended(reason), address: null })
					: $.evolve({ address: { id, text: address } }),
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
			stillOpen(h.queries.watches),
			() => [],
		)
		const removing = watches.find((watch) => watch.id === model.removing)
		const apps = appsRead(h.props.bot, h.queries.connections, h.queries.me)
		const appsUnread = notRead(h, h.queries.connections)
		const ready = model.prompt.trim() !== "" && startsOn(model, askedOfApp(apps, model.app))
		const unsaved = unsavedHere(model)
		const unread = notRead(h, h.queries.watches)
		// the form is open after Add, and while words typed before a reload wait in it
		const formOpen =
			model.adding ||
			// words let go of keep the form, so that Undo is there to bring them back
			model.letGo._tag === "Discarded" ||
			firstTyped(model) !== ""
		// Cancel: closes a form with nothing typed in it; typed words are let go of by Discard
		const closer =
			!formOpen || firstTyped(model) !== ""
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
					`A watch starts ${h.props.name} when someone writes words you choose in a channel ${h.props.name} can read, when something you pick happens in kira, when a webhook is delivered to its address, when a web page changes, or when a connected app answers something new. What it answers waits under Bots, unread.`,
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
															: `When ${watch.kind === "page" ? watch.phrase : `${watch.phrase.charAt(0).toLowerCase()}${watch.phrase.slice(1)}`}${watch.filters.length > 0 ? ` (${watch.filters.join(", ")})` : ""}`,
														watch.paused ? " · paused" : "",
														watch.page === null
															? ""
															: ` · ${watch.page.call === null || Object.keys(watch.page.call.input).length === 0 ? "" : `asked with ${askedWith(watch.page.call.input)}, `}${watch.page.pick === null ? "" : `lines that say "${watch.page.pick}", `}${everyWords(watch.page.every)}, ${pageStanding(watch.page, nowOf(h))}`,
														watch.runs > 0 ? ` · ran ${plural(watch.runs, "time")}` : "",
														watch.runsIn === "chat"
															? " · in chats of its own"
															: " · in your conversation",
													),
											),
										model.address?.id === watch.id &&
											model.address.text !== null &&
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
														disabled: model.address?.text === null ? "" : undefined,
														"aria-label": watch.hook ? "Make a new address" : "Make its address",
													})
													.on("click", WatchesMessage.ClickedAddress({ id: watch.id }))
													.children(watch.hook ? "Make a new address" : "Make its address"),
											watch.page !== null &&
												!watch.paused &&
												Button(h, { size: "sm", emphasis: "ghost" })
													.attrs({ "aria-label": `Check now: ${watch.phrase}` })
													.on("click", WatchesMessage.ClickedCheck({ id: watch.id }))
													.children("Check now"),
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
						.attrs({
							"aria-label": "Set a watch",
							inert: isBusy(model.asked) ? "" : undefined,
							...sx(styles.form),
						})
						.on("submit", WatchesMessage.ClickedAdd())
						.children(
							FormField(h, { id: `watch-when-${h.props.bot}`, label: "Starts when" }, (attrs) =>
								Select(h, { size: "sm" })
									.ref(WhenField)
									.attrs(attrs)
									.on("change", ({ value }) =>
										WatchesMessage.PickedWhen({
											value: WHENS.find(([each]) => each === value)?.[0] ?? "message",
										}),
									)
									.children(
										WHENS.map(([value, words]) =>
											h.option
												.key(value)
												.attrs({ value, selected: model.when === value ? "" : undefined })
												.children(words),
										),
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
							model.when === "page" && [
								h.p
									.attrs(sx(part.hint))
									.children(
										`kira reads the page on its own, and starts ${h.props.name} only when its words change. It reads what a page sends at first, not what it draws later.`,
									),
								FormField(h, { id: `watch-page-${h.props.bot}`, label: "Page address" }, (attrs) =>
									Input(h, { size: "sm" })
										.attrs({ ...attrs, type: "url", placeholder: "https://example.com/pricing" })
										.value(model.page)
										.on("input", ({ value }) => WatchesMessage.TypedPage({ value })),
								),
							],
							model.when === "app" && [
								h.p
									.attrs(sx(part.hint))
									.children(
										`kira checks a read-only tool ${everyWords(model.every)}. The first answer sets the starting point. Later changes start ${h.props.name}. If your app can send a webhook, choose “A webhook arrives” under “Starts when” for direct delivery.`,
									),
								...(appsUnread !== null
									? [appsUnread]
									: apps.length === 0
										? [
												h.p
													.attrs(sx(part.hint))
													.children(
														`${h.props.name} has no app with such a tool yet: connect one, or take one the workspace has, in `,
														h.a
															.attrs({ href: botSettingsHref(h.props.bot, "may-use") })
															.children("its settings"),
														".",
													),
											]
										: watchedAppFields(h, {
												apps,
												picked: model.app,
												id: h.props.bot,
												on: {
													app: (id) => WatchesMessage.PickedApp({ id }),
													tool: (name) => WatchesMessage.PickedTool({ name }),
													given: (path, value) => WatchesMessage.TypedGiven({ path, value }),
												},
											})),
							],
							(model.when === "page" || model.when === "app") && [
								FormField(
									h,
									{ id: `watch-pick-${h.props.bot}`, label: "Only lines that say (optional)" },
									(attrs) =>
										Input(h, { size: "sm" })
											.attrs({ ...attrs, maxLength: "80", placeholder: "per month" })
											.value(model.pick)
											.on("input", ({ value }) => WatchesMessage.TypedPick({ value })),
								),
								FormField(
									h,
									{
										id: `watch-every-${h.props.bot}`,
										label: model.when === "app" ? "Ask it" : "Read it",
									},
									(attrs) =>
										Select(h, { size: "sm" })
											.attrs(attrs)
											.on("change", ({ value }) => WatchesMessage.PickedEvery({ value }))
											.children(
												PAGE_EVERY.map(([minutes, words]) =>
													h.option
														.key(String(minutes))
														.attrs({
															value: String(minutes),
															selected: minutes === model.every ? "" : undefined,
														})
														.children(words),
												),
											),
								),
							],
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
								discard: WatchesMessage.DiscardedDraft(),
								undo: WatchesMessage.UndidDiscard(),
								after: closer,
							}),
						),
			// under the button that was pressed: over the form it stood a screen away
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
