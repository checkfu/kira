import { WORKSPACE } from "@kira/board/Connections"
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
import { readFrom, Unread } from "../CodeRun.ts"
import { ConnectionsOf, failureText, GetMe, People, StartConnection } from "../Kira.ts"
import { askAnAdmin } from "../kira/Selectors.ts"
import { nameFields, namesGiven, NO_NAMES, TypedNames } from "./AccountNames.ts"
import { BeginSignIn } from "./ConnectionSignIn.ts"
import type { Failure } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// The agent service's own catalogue, read live through kira's server (never copied into kira), and
// the form that connects one of its apps. Each entry says how the app signs in before anyone
// chooses it: a key (which goes to the workspace's vault on the agent service, from the card the
// connection gets), no sign-in, or an account sign-in, begun at the app's own page. An entry fills
// its address from itself (and the few settings it asks for) and makes the connection the usual
// way: checked first, its tools read before any is listed. An app's own words are data, shown as
// text. Connecting asks no bot: what is connected here is the workspace's.

/** A page of the list, for a search. */
export class CatalogOf extends UiHttpApi.QueryService<CatalogOf>()("kira/CatalogOf", {
	api: CatalogApi,
	client: CatalogClient,
	group: "catalog",
	endpoint: "list",
	args: {
		query: Schema.String,
		page: Schema.NullOr(Schema.String),
		/** only the apps of this kind, all of them; "" for the list as it comes */
		kind: Schema.optional(Schema.String),
	},
	request: ({ query, page, kind }) => ({
		query: {
			...(query === "" ? {} : { query }),
			...(page === null ? {} : { page }),
			...(kind === undefined || kind === "" ? {} : { kind }),
		},
	}),
	// the server keeps it an hour; a page looked at again a minute later is not asked for again
	staleTime: "1 minute",
}) {}

/** One app, with what the form to connect it needs. */
export class CatalogEntryOf extends Query.Service<CatalogEntryOf>()("kira/CatalogEntryOf", {
	args: { id: Schema.String },
	success: CatalogDetail,
	error: Unread,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					readFrom(
						http,
						HttpClientRequest.get(`/api/catalog/${encodeURIComponent(id)}`),
						CatalogDetail,
					),
		),
	)
}

/** What a person is told of what a connected app may do, before they choose one. */
const APP_WRITES_NOTE =
	"What an app can do is read from the app itself once it is connected, and each tool then says whether it only reads. A tool that sends, posts, changes or deletes asks you first, until you let it run."

/** What an app that signs in with an account asks of the person: nothing but a sign-in at its own page. */
export const SIGN_IN_WORDS =
	"It signs in with an account. Press Connect, sign in at the app's own page, and you come back here with it connected. kira never sees your password, and no token is shown or kept in kira."

/** What a key app asks of the person after it is connected. */
export const keyWords = (header: string | null): string =>
	`It signs in with a key. Once it is connected, give its key on its card, and its tools are listed: it goes straight to the agent service's vault for the workspace, for this app's address alone, and kira keeps none of it. The key goes in ${header === null ? "the Authorization header, as a bearer" : `the ${header} header`}.`

const Message = UiSchema.TaggedEnum({
	TypedSetting: { id: Schema.String, value: Schema.String },
	/** what to call this account, and the one connected before, where there is one */
	TypedAccountNames: { names: TypedNames },
	ClickedConnect: {},
	/** the connection is made: one that signs in with an account goes on to the app's own page */
	SucceededStartConnection: { id: Schema.String, signIn: Schema.Boolean },
	FailedStartConnection: { error: Schema.String },
	SucceededBeginSignIn: {},
	FailedBeginSignIn: { error: Schema.String },
})

/** A bot of the person's that takes what is connected from its page. */
export const TakenBy = Schema.Struct({ id: Schema.String, name: Schema.String })
/** What connecting an app from a bot's page does, said before the press. */
export const takenWords = (name: string): string =>
	`${name} will be able to use it, once you have confirmed its tools.`

/** Said to what shows the form, once a connection is made, so its sheet can close. */
const ConnectFormEvents = UiSchema.TaggedEnum({ Connected: {} })

/** Goes on to the app's own page, for a connection that is made. */
const beginSignIn = (id: string) =>
	BeginSignIn.make({ id }).pipe(
		Command.map(({ error }) =>
			error === null ? Message.SucceededBeginSignIn() : Message.FailedBeginSignIn({ error }),
		),
	)

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	actions: { display: "flex", justifyContent: "end", gap: space.sm },
})

/** The address an app is connected at, with the settings as they are typed. */
const addressIn = (found: CatalogDetail, settings: Readonly<Record<string, string>>) =>
	addressOf(
		found.url,
		Object.fromEntries(
			found.settings.map((setting) => [setting.id, settings[setting.id] ?? setting.default ?? ""]),
		),
	)

/** The form for one app of the catalogue: what it needs filled in, and its Connect. */
export const ConnectForm = Html.component({
	name: "ConnectForm",
	props: Schema.Struct({
		/** the app of the catalogue the form is for */
		id: Schema.String,
		/** whether the sheet holding the form is open: its reads are asked only then */
		open: Schema.Boolean,
		/** the bot's offer it is connected for: that bot takes it */
		offer: Schema.optional(Schema.String),
		/** the person's bot whose page the form is on: that bot takes it */
		bot: Schema.optional(TakenBy),
	}),
	model: Schema.Struct({
		settings: Schema.Record(Schema.String, Schema.String),
		names: TypedNames.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NO_NAMES))),
		/** the connection made for an account's sign-in that did not begin: pressed again, it is begun for this one */
		made: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		asked: Asked,
	}),
	reads: { locale: localeSource },
	message: Message,
	events: ConnectFormEvents,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		entry: {
			query: CatalogEntryOf,
			args: ({ props }) => (props.open ? { id: props.id } : undefined),
		},
		connections: { query: ConnectionsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ settings: {}, names: NO_NAMES, made: null, asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			TypedSetting: ({ id, value }) =>
				$.evolve({
					settings: { ...$.model.settings, [id]: value },
					made: null,
					asked: withoutFailure($.model.asked),
				}),
			TypedAccountNames: ({ names }) => $.evolve({ names, asked: withoutFailure($.model.asked) }),
			ClickedConnect: () => {
				const found = Option.getOrUndefined(stillOpen($.queries.entry))
				if (found === undefined || isBusy($.model.asked) || !canConnect(found.how)) {
					return $.model
				}
				if ($.model.made !== null) {
					return $.evolve({ asked: BUSY }).run(beginSignIn($.model.made))
				}
				const made = addressIn(found, $.model.settings)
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
						asked: ended("Its address isn't an https one, so kira won't connect to it."),
					})
				}
				const names = namesGiven(
					$.model.names,
					Option.getOrElse(stillOpen($.queries.connections), () => []),
					made.url,
					Option.getOrNull(stillOpen($.queries.me))?.email ?? null,
				)
				if (names._tag === "Unnamed") {
					return $.evolve({ asked: ended(names.why) })
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						// the workspace's connection: a bot takes the ones it uses on its page
						owner: WORKSPACE,
						server: made.url,
						// what an app reads may carry words written by people outside kira
						bringsOutside: true,
						ownAccount: null,
						// an app of the catalogue is an API app, known to the agent service by its entry
						kind: "api",
						catalogId: found.id,
						label: names.label,
						other: names.other,
						offer: $.props.offer,
						bot: $.props.bot?.id,
					}).pipe(
						Command.match({
							onSuccess: (id: string) =>
								Message.SucceededStartConnection({ id, signIn: found.how === "sign_in" }),
							onFailure: (failure: typeof Failure.Type) =>
								Message.FailedStartConnection({ error: failureText(failure) }),
						}),
					),
				)
			},
			SucceededStartConnection: ({ id, signIn }) =>
				signIn
					? $.evolve({ made: id, asked: BUSY }).run(beginSignIn(id))
					: $.evolve({ asked: IDLE }).emit(ConnectFormEvents.Connected()),
			// the sign-in begun: off to the app's own page, and back connected
			SucceededBeginSignIn: () => $.evolve({ asked: IDLE }).emit(ConnectFormEvents.Connected()),
			FailedBeginSignIn: ({ error }) => $.evolve({ asked: ended(error) }),
			FailedStartConnection: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const detail = Option.getOrUndefined(stillOpen(h.queries.entry))
		if (detail === undefined) {
			return AsyncResult.isFailure(h.queries.entry)
				? InlineNotice(h, {
						tone: "warning",
						text: "That app can't be read or can't be connected from here.",
					})
				: SkeletonList(h, { label: "Reading the app", shape: "block" })
		}
		const at = addressIn(detail, model.settings)
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		return h.div.attrs(sx(styles.body)).children(
			h.p
				.attrs(sx(styles.note))
				.children(
					`${detail.name}${detail.domain === null ? "" : ` · ${detail.domain}`} · ${HOW_WORDS[detail.how]}`,
				),
			canConnect(detail.how)
				? h.div.attrs(sx(styles.body)).children(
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
						nameFields(h, {
							names: model.names,
							connections: Option.getOrElse(stillOpen(h.queries.connections), () => []),
							server: at._tag === "Address" ? at.url : "",
							me: Option.getOrNull(stillOpen(h.queries.me))?.email ?? null,
							typed: (names) => Message.TypedAccountNames({ names }),
						}),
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
						h.props.bot !== undefined &&
							h.p.attrs(sx(styles.note)).children(takenWords(h.props.bot.name)),
						failed === null
							? h.div.attrs({ hidden: "" })
							: InlineNotice(h, { tone: "danger", text: failed }),
						ask !== null && h.p.attrs(sx(styles.note)).children(ask),
						h.div.attrs(sx(styles.actions)).children(
							Button(h, { size: "sm" })
								.attrs({
									"aria-disabled": busy ? "true" : "false",
									disabled: ask === null ? undefined : "",
								})
								.on("click", Message.ClickedConnect())
								.children(busy ? "Connecting…" : "Connect"),
						),
					)
				: h.p.attrs(sx(styles.note)).children(whyNot(detail.how) ?? ""),
		)
	},
})
