import {
	addressOf,
	canConnect,
	CatalogDetail,
	HOW_WORDS,
	isHttpsAddress,
	whyNot,
} from "@kira/board/Catalog"
import type { CatalogRow } from "@kira/board/Catalog"
import { CatalogApi } from "@kira/wire/CatalogApi"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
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
import { CatalogClient } from "../CatalogClient.ts"
import { call } from "../CodeRun.ts"
import { Bots, failureText, GetMe, StartConnection } from "../Kira.ts"
import { BeginSignIn } from "./ConnectionSignIn.ts"
import type { Failure } from "../kira/Client.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// Connecting an app from a list: the agent service's own catalogue, read live through Kira's server
// (never copied into Kira), searched by name. Each line says how the app signs in before anyone
// chooses it: a key (which goes to the bot's own vault on the agent service, from the card the
// connection gets), no sign-in, or an account sign-in Kira can't start yet, which is said and not
// offered. Choosing one fills its address from the entry (and the few settings it asks for) and makes
// the connection the usual way: checked first, its tools read before any is listed. An app's own
// words are data, shown as text.

/** A page of the list, for a search. */
export class CatalogOf extends UiHttpApi.QueryService<CatalogOf>()("kira/CatalogOf", {
	api: CatalogApi,
	client: CatalogClient,
	group: "catalog",
	endpoint: "list",
	args: { query: Schema.String, page: Schema.NullOr(Schema.String) },
	request: ({ query, page }) => ({
		query: {
			...(query === "" ? {} : { query }),
			...(page === null ? {} : { page }),
		},
	}),
	// the server keeps it an hour; a page looked at again a minute later is not asked for again
	staleTime: "1 minute",
}) {}

/** One app, with what the form to connect it needs. */
export class CatalogEntryOf extends Query.Service<CatalogEntryOf>()("kira/CatalogEntryOf", {
	args: { id: Schema.String },
	success: CatalogDetail,
	error: Schema.String,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(
						http,
						HttpClientRequest.get(`/api/catalog/${encodeURIComponent(id)}`),
						CatalogDetail,
					),
		),
	)
}

const styles = stylex.create({
	// the button sits in the page's top bar, as New bot does on Your bots
	root: { display: "flex" },
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		width: "100%",
		minWidth: 0,
		padding: space.sm,
		textAlign: "start",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: { default: "transparent", ":hover": color.raised },
		color: color.fg,
		cursor: "pointer",
	},
	rowOff: { cursor: "default", color: color.muted },
	head: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: space.sm },
	name: { fontSize: font.base, fontWeight: 600, overflowWrap: "anywhere" },
	how: { fontSize: font.sm, color: color.muted, flexShrink: 0 },
	line: { fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	actions: { display: "flex", justifyContent: "space-between", gap: space.sm },
	form: { display: "flex", flexDirection: "column", gap: space.sm },
})

/** What a person is told of what a connected app may do, before they choose one. */
const APP_WRITES_NOTE =
	"What an app can do is read from the app itself once it is connected, and each tool then says whether it only reads. A tool that sends, posts, changes or deletes asks you first, until you let it run."

/** What an app that signs in with an account asks of the person: nothing but a sign-in at its own page. */
export const SIGN_IN_WORDS =
	"It signs in with an account. Press Connect, sign in at the app's own page, and you come back here with it connected. Kira never sees your password, and no token is shown or kept in Kira."

/** What a key app asks of the person after it is connected. */
export const keyWords = (header: string | null): string =>
	`It signs in with a key. Once it is connected and its tools are checked, give its key on its card: it goes straight to the agent service's vault for this bot, for this app's address alone, and Kira keeps none of it. The key goes in ${header === null ? "the Authorization header, as a bearer" : `the ${header} header`}.`

const Message = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	TypedSearch: { value: Schema.String },
	SubmittedSearch: {},
	ClickedNext: { page: Schema.String },
	ClickedPrevious: {},
	Chose: { id: Schema.String },
	ClickedList: {},
	PickedOwner: { value: Schema.String },
	TypedSetting: { id: Schema.String, value: Schema.String },
	ClickedConnect: { owner: Schema.String },
	/** the connection is made: one that signs in with an account goes on to the app's own page */
	Made: { id: Schema.String, signIn: Schema.Boolean },
	Settled: { error: Schema.NullOr(Schema.String) },
})

/** Goes on to the app's own page, for a connection that is made. */
const beginSignIn = (id: string) =>
	BeginSignIn.make({ id }).pipe(Command.map(({ error }) => Message.Settled({ error })))

/** The "Connect an app" button and the sheet it opens. */
export const ConnectApp = Html.component({
	name: "ConnectApp",
	model: Schema.Struct({
		open: Schema.Boolean,
		/** what is typed in the search box, and what was last searched */
		typed: Schema.String,
		query: Schema.String,
		/** the pages gone through, the last being the one shown; null is the first */
		pages: Schema.Array(Schema.NullOr(Schema.String)),
		/** the app chosen, or "" while the list is shown */
		chosen: Schema.String,
		owner: Schema.String,
		settings: Schema.Record(Schema.String, Schema.String),
		/** the connection made for an account's sign-in that did not begin: pressed again, it is begun for this one */
		made: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		asked: Asked,
	}),
	reads: { locale: localeSource },
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		me: { query: GetMe, args: ({ model }) => (model.open ? {} : undefined) },
		bots: { query: Bots, args: ({ model }) => (model.open ? {} : undefined) },
		list: {
			query: CatalogOf,
			args: ({ model }) =>
				model.open && model.chosen === ""
					? { query: model.query, page: model.pages.at(-1) ?? null }
					: undefined,
		},
		entry: {
			query: CatalogEntryOf,
			args: ({ model }) => (model.open && model.chosen !== "" ? { id: model.chosen } : undefined),
		},
	},
}).make({
	init: () => ({
		open: false,
		typed: "",
		query: "",
		pages: [null],
		chosen: "",
		owner: "",
		settings: {},
		made: null,
		asked: IDLE,
	}),
	update: ($, message) =>
		Message.match(message, {
			ChangedOpen: ({ open }) =>
				open
					? $.evolve({ open: true })
					: $.evolve({
							open: false,
							chosen: "",
							settings: {},
							made: null,
							asked: withoutFailure($.model.asked),
						}),
			TypedSearch: ({ value }) => $.evolve({ typed: value }),
			SubmittedSearch: () => $.evolve({ query: $.model.typed.trim(), pages: [null] }),
			ClickedNext: ({ page }) => $.evolve({ pages: [...$.model.pages, page] }),
			ClickedPrevious: () =>
				$.evolve({ pages: $.model.pages.length > 1 ? $.model.pages.slice(0, -1) : $.model.pages }),
			// an ask on its way stays on its way, whatever the person turns to meanwhile
			Chose: ({ id }) =>
				$.evolve({ chosen: id, settings: {}, made: null, asked: withoutFailure($.model.asked) }),
			ClickedList: () =>
				$.evolve({ chosen: "", settings: {}, made: null, asked: withoutFailure($.model.asked) }),
			PickedOwner: ({ value }) => $.evolve({ owner: value, made: null }),
			TypedSetting: ({ id, value }) =>
				$.evolve({
					settings: { ...$.model.settings, [id]: value },
					made: null,
					asked: withoutFailure($.model.asked),
				}),
			ClickedConnect: ({ owner }) => {
				const found = Option.getOrUndefined(AsyncResult.value($.queries.entry))
				if (
					found === undefined ||
					isBusy($.model.asked) ||
					owner === "" ||
					!canConnect(found.how)
				) {
					return $.model
				}
				if ($.model.made !== null) {
					return $.evolve({ asked: BUSY }).run(beginSignIn($.model.made))
				}
				const values = Object.fromEntries(
					found.settings.map((setting) => [
						setting.id,
						$.model.settings[setting.id] ?? setting.default ?? "",
					]),
				)
				const made = addressOf(found.url, values)
				if (made._tag !== "Address") {
					const label = found.settings.find((setting) => setting.id === made.setting)?.label
					return $.evolve({
						asked: ended(
							made._tag === "Missing"
								? `${label ?? made.setting}: fill this in to connect.`
								: `${label ?? made.setting}: letters, digits, dots and dashes only.`,
						),
					})
				}
				if (!isHttpsAddress(made.url)) {
					return $.evolve({
						asked: ended("Its address isn't an https one, so Kira won't connect to it."),
					})
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						owner,
						server: made.url,
						// what an app reads may carry words written by people outside Kira
						bringsOutside: true,
						ownAccount: null,
					}).pipe(
						Command.match({
							onSuccess: (id: string) => Message.Made({ id, signIn: found.how === "sign_in" }),
							onFailure: (failure: typeof Failure.Type) =>
								Message.Settled({ error: failureText(failure) }),
						}),
					),
				)
			},
			Made: ({ id, signIn }) =>
				signIn
					? $.evolve({ made: id, asked: BUSY }).run(beginSignIn(id))
					: $.evolve({ open: false, chosen: "", settings: {}, made: null, asked: IDLE }),
			Settled: ({ error }) =>
				error === null
					? $.evolve({ open: false, chosen: "", settings: {}, made: null, asked: IDLE })
					: $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const mine = bots.filter((bot) => bot.owner === me?.email && bot.connected)
		const owner = model.owner === "" ? (mine[0]?.id ?? "") : model.owner
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const listed = Option.getOrUndefined(AsyncResult.value(h.queries.list))
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.entry))

		const row = (app: CatalogRow) => {
			const how = app.how
			const off = how !== null && !canConnect(how)
			const words = [app.domain, ...app.categories]
				.filter((part) => part !== null && part !== "")
				.join(" · ")
			const inside = [
				h.span
					.attrs(sx(styles.head))
					.children(
						h.span.attrs(sx(styles.name)).children(app.name),
						h.span.attrs(sx(styles.how)).children(how === null ? "" : HOW_WORDS[how]),
					),
				h.span.attrs(sx(styles.line)).children(words),
				how !== null && off && h.span.attrs(sx(styles.line)).children(whyNot(how) ?? ""),
			]
			// one Kira can't connect is a line of text, not a button: pressing it would do nothing
			return h.li.key(app.id).children(
				off
					? h.div.attrs(sx(styles.row, styles.rowOff)).children(inside)
					: h.button
							.attrs({
								type: "button",
								"aria-label": `${app.name}${how === null ? "" : `, ${HOW_WORDS[how]}`}`,
								...sx(styles.row),
							})
							.on("click", Message.Chose({ id: app.id }))
							.children(inside),
			)
		}

		const listView = h.div.attrs(sx(styles.body)).children(
			h.form
				.attrs({ "aria-label": "Find an app", role: "search", ...sx(styles.form) })
				.on("submit", Message.SubmittedSearch())
				.children(
					Input(h, { size: "sm" })
						.attrs({ "aria-label": "Search apps", type: "search", placeholder: "Search by name" })
						.value(model.typed)
						.on("input", ({ value }) => Message.TypedSearch({ value })),
				),
			listed === undefined
				? AsyncResult.isFailure(h.queries.list)
					? InlineNotice(h, {
							tone: "warning",
							text: "The list couldn't be read just now. Try again.",
						})
					: SkeletonList(h, { label: "Reading the apps", shape: "rows" })
				: listed._tag === "Unavailable"
					? InlineNotice(h, {
							tone: "info",
							text: "The agent service has no list of apps, so connect a server by its address below.",
						})
					: listed.rows.length === 0
						? h.p.attrs(sx(styles.note)).children("No app matches that.")
						: h.ul
								.attrs({ "aria-label": "Apps", ...sx(styles.list) })
								.children(listed.rows.map(row)),
			listed !== undefined &&
				listed._tag === "Listed" &&
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ "aria-disabled": model.pages.length > 1 ? "false" : "true" })
						.on("click", Message.ClickedPrevious())
						.children("Previous"),
					listed.next !== null &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", Message.ClickedNext({ page: listed.next }))
							.children("Next"),
				),
			h.p.attrs(sx(styles.note)).children(APP_WRITES_NOTE),
		)

		const chosenView = h.div.attrs(sx(styles.body)).children(
			detail === undefined
				? AsyncResult.isFailure(h.queries.entry)
					? InlineNotice(h, {
							tone: "warning",
							text: "That app can't be read or can't be connected from here.",
						})
					: SkeletonList(h, { label: "Reading the app", shape: "block" })
				: h.div.attrs(sx(styles.body)).children(
						h.p
							.attrs(sx(styles.note))
							.children(
								`${detail.name}${detail.domain === null ? "" : ` · ${detail.domain}`} · ${HOW_WORDS[detail.how]}`,
							),
						canConnect(detail.how)
							? h.div.attrs(sx(styles.body)).children(
									mine.length === 0
										? h.p
												.attrs(sx(styles.note))
												.children("Connect or make a bot first: an app is given to a bot.")
										: FormField(h, { id: "app-owner", label: "Bot" }, (attrs) =>
												Select(h, { size: "sm" })
													.attrs(attrs)
													.value(owner)
													.on("change", ({ value }) => Message.PickedOwner({ value }))
													.children(
														mine.map((bot) =>
															h.option.key(bot.id).attrs({ value: bot.id }).children(bot.client),
														),
													),
											),
									detail.settings.map((setting) =>
										FormField(
											h,
											{ id: `app-setting-${setting.id}`, label: setting.label },
											(attrs) =>
												setting.choices.length > 0
													? Select(h, { size: "sm" })
															.attrs(attrs)
															.value(model.settings[setting.id] ?? setting.default ?? "")
															.on("change", ({ value }) =>
																Message.TypedSetting({ id: setting.id, value }),
															)
															.children(
																setting.choices.map((choice) =>
																	h.option
																		.key(choice.value)
																		.attrs({ value: choice.value })
																		.children(choice.label),
																),
															)
													: Input(h, { size: "sm" })
															.attrs({
																...attrs,
																placeholder: setting.placeholder ?? "",
															})
															.value(model.settings[setting.id] ?? setting.default ?? "")
															.on("input", ({ value }) =>
																Message.TypedSetting({ id: setting.id, value }),
															),
										),
									),
									detail.how === "key" &&
										h.p.attrs(sx(styles.note)).children(keyWords(detail.header)),
									detail.how === "sign_in" && h.p.attrs(sx(styles.note)).children(SIGN_IN_WORDS),
									detail.permissions !== null &&
										h.p
											.attrs(sx(styles.note))
											.children(
												detail.how === "sign_in"
													? `The app says signing in gives access to: ${detail.permissions}`
													: `The app says its key needs: ${detail.permissions}`,
											),
									h.p.attrs(sx(styles.note)).children(APP_WRITES_NOTE),
									failed === null
										? h.div.attrs({ hidden: "" })
										: InlineNotice(h, { tone: "danger", text: failed }),
								)
							: h.p.attrs(sx(styles.note)).children(whyNot(detail.how) ?? ""),
					),
		)

		return h.div.attrs(sx(styles.root)).children(
			Button(h, { size: "sm", emphasis: "ghost" })
				.on("click", Message.ChangedOpen({ open: true }))
				.children(FrameIcon(h, "plus"), "Connect an app"),
			Sheet(h, {
				key: "connect-app",
				open: model.open,
				side: "end",
				size: "md",
				title: model.chosen === "" ? "Connect an app" : (detail?.name ?? "Connect an app"),
				description:
					model.chosen === ""
						? "Apps the agent service knows how to connect. Each says how it signs in."
						: "Its tools are checked first, and none is listed until you have read them.",
				onOpenChange: (open) => Message.ChangedOpen({ open }),
				children: [model.chosen === "" ? listView : chosenView],
				footer:
					model.chosen === ""
						? []
						: [
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", Message.ClickedList())
									.children("Back to the list"),
								detail !== undefined &&
									canConnect(detail.how) &&
									Button(h, { size: "sm" })
										.attrs({
											"aria-disabled": busy || mine.length === 0 ? "true" : "false",
										})
										.on("click", Message.ClickedConnect({ owner }))
										.children(busy ? "Connecting…" : "Connect"),
							],
			}),
		)
	},
})
