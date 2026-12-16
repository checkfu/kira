import {
	addressOf,
	canConnect,
	CatalogDetail,
	HOW_WORDS,
	isHttpsAddress,
	whyNot,
} from "@kira/board/Catalog"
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
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// The agent service's own catalogue, read live through Kira's server (never copied into Kira), and
// the form that connects one of its apps. Each entry says how the app signs in before anyone
// chooses it: a key (which goes to the bot's own vault on the agent service, from the card the
// connection gets), no sign-in, or an account sign-in, begun at the app's own page. An entry fills
// its address from itself (and the few settings it asks for) and makes the connection the usual
// way: checked first, its tools read before any is listed. An app's own words are data, shown as
// text. The wall of apps these come from is the connectors page (Connections.ts).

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

/** What a person is told of what a connected app may do, before they choose one. */
export const APP_WRITES_NOTE =
	"What an app can do is read from the app itself once it is connected, and each tool then says whether it only reads. A tool that sends, posts, changes or deletes asks you first, until you let it run."

/** What an app that signs in with an account asks of the person: nothing but a sign-in at its own page. */
export const SIGN_IN_WORDS =
	"It signs in with an account. Press Connect, sign in at the app's own page, and you come back here with it connected. Kira never sees your password, and no token is shown or kept in Kira."

/** What a key app asks of the person after it is connected. */
export const keyWords = (header: string | null): string =>
	`It signs in with a key. Once it is connected and its tools are checked, give its key on its card: it goes straight to the agent service's vault for this bot, for this app's address alone, and Kira keeps none of it. The key goes in ${header === null ? "the Authorization header, as a bearer" : `the ${header} header`}.`

const Message = UiSchema.TaggedEnum({
	PickedOwner: { value: Schema.String },
	TypedSetting: { id: Schema.String, value: Schema.String },
	ClickedConnect: { owner: Schema.String },
	/** the connection is made: one that signs in with an account goes on to the app's own page */
	Made: { id: Schema.String, signIn: Schema.Boolean },
	Settled: { error: Schema.NullOr(Schema.String) },
})

/** Said to what shows the form, once a connection is made, so its sheet can close. */
export const ConnectFormEvents = UiSchema.TaggedEnum({ Connected: {} })

/** Goes on to the app's own page, for a connection that is made. */
const beginSignIn = (id: string) =>
	BeginSignIn.make({ id }).pipe(Command.map(({ error }) => Message.Settled({ error })))

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	actions: { display: "flex", justifyContent: "end", gap: space.sm },
})

/** The form for one app of the catalogue: what it needs filled in, and its Connect. */
export const ConnectForm = Html.component({
	name: "ConnectForm",
	props: Schema.Struct({
		/** the app of the catalogue the form is for */
		id: Schema.String,
		/** whether the sheet holding the form is open: its reads are asked only then */
		open: Schema.Boolean,
	}),
	model: Schema.Struct({
		owner: Schema.String,
		settings: Schema.Record(Schema.String, Schema.String),
		/** the connection made for an account's sign-in that did not begin: pressed again, it is begun for this one */
		made: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		asked: Asked,
	}),
	reads: { locale: localeSource },
	message: Message,
	events: ConnectFormEvents,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		me: { query: GetMe, args: ({ props }) => (props.open ? {} : undefined) },
		bots: { query: Bots, args: ({ props }) => (props.open ? {} : undefined) },
		entry: {
			query: CatalogEntryOf,
			args: ({ props }) => (props.open ? { id: props.id } : undefined),
		},
	},
}).make({
	init: () => ({ owner: "", settings: {}, made: null, asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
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
					: $.evolve({ asked: IDLE }).emit(ConnectFormEvents.Connected()),
			Settled: ({ error }) =>
				error === null
					? $.evolve({ asked: IDLE }).emit(ConnectFormEvents.Connected())
					: $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const mine = bots.filter((bot) => bot.owner === me?.email && bot.connected)
		const owner = model.owner === "" ? (mine[0]?.id ?? "") : model.owner
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.entry))
		if (detail === undefined) {
			return AsyncResult.isFailure(h.queries.entry)
				? InlineNotice(h, {
						tone: "warning",
						text: "That app can't be read or can't be connected from here.",
					})
				: SkeletonList(h, { label: "Reading the app", shape: "block" })
		}
		return h.div.attrs(sx(styles.body)).children(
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
							FormField(h, { id: `app-setting-${setting.id}`, label: setting.label }, (attrs) =>
								setting.choices.length > 0
									? Select(h, { size: "sm" })
											.attrs(attrs)
											.value(model.settings[setting.id] ?? setting.default ?? "")
											.on("change", ({ value }) => Message.TypedSetting({ id: setting.id, value }))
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
											.on("input", ({ value }) => Message.TypedSetting({ id: setting.id, value })),
							),
						),
						detail.how === "key" && h.p.attrs(sx(styles.note)).children(keyWords(detail.header)),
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
						h.div.attrs(sx(styles.actions)).children(
							Button(h, { size: "sm" })
								.attrs({
									"aria-disabled": busy || mine.length === 0 ? "true" : "false",
								})
								.on("click", Message.ClickedConnect({ owner }))
								.children(busy ? "Connecting…" : "Connect"),
						),
					)
				: h.p.attrs(sx(styles.note)).children(whyNot(detail.how) ?? ""),
		)
	},
})
