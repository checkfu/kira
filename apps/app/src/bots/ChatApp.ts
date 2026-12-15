import { SecretValue, SigningSecret, WRONG_SIGNING } from "@kira/board/SecretRefs"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "../Asked.ts"
import { call } from "../CodeRun.ts"
import { problemOf } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// A member's own private conversation in their team's chat app, linked to a bot: what they write
// there starts the bot under their own vault, never anyone else's. The app's token and its signing
// secret are typed here, sent, and never shown again: this component keeps them in no state, and
// nothing of them is saved for Back or a reload. The app itself is made once by whoever runs the
// team's workspace in it; a group conversation in the app is not linked.

const LinkState = Schema.Struct({
	link: Schema.NullOr(
		Schema.Struct({
			type: Schema.String,
			space: Schema.String,
			path: Schema.String,
			at: Schema.Int,
		}),
	),
	/** when messages last came in by the app, newest first as the service gives them */
	conversations: Schema.Array(Schema.Struct({ at: Schema.String })),
	groups: Schema.Boolean,
})
export type LinkState = typeof LinkState.Type

/** The chat apps the agent service can bind: by its catalogue's id, and its name. */
export const ChatApps = Schema.Struct({
	apps: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
})

/** Which chat apps a conversation can be linked from. */
export class ChatAppsOf extends Query.Service<ChatAppsOf>()("kira/ChatApps", {
	args: {},
	success: ChatApps,
	error: Schema.String,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => call(http, HttpClientRequest.get("/api/chat-apps"), ChatApps),
		),
	)
}

/** Where a link is kept: a bot's, or a project's (a base path the server gave the card). */
const PATH = (where: string) => `${where}/chat-app`

/** A member's link of the chat app to a bot or a project, if they have one. */
export class ChatAppOf extends Query.Service<ChatAppOf>()("kira/ChatApp", {
	args: { where: Schema.String },
	success: LinkState,
	error: Schema.String,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ where }) =>
					call(http, HttpClientRequest.get(PATH(where)), LinkState),
		),
	)
}

const Settled = Schema.Struct({ error: Schema.NullOr(Schema.String) })

/** Sends a request that changes the link; answers why it did not go, in the server's words, or null. */
const sending = (http: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
	http.execute(request).pipe(
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.succeed(null)
				: Effect.map(problemOf(response), (said) => said ?? "That couldn't be linked."),
		),
		Effect.map((error) => ({ error })),
		Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })),
	)

const Id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/u))

/** Links a member's private conversation to a bot. */
export class LinkChatApp extends AppCommand.Service<LinkChatApp>()("kira/LinkChatApp", {
	args: {
		where: Schema.String,
		app: Schema.String,
		application: Id,
		team: Id,
		space: Id,
		token: Schema.Redacted(SecretValue),
		signing: Schema.Redacted(SigningSecret),
	},
	success: Settled,
	invalidates: ({ where }) => [ChatAppOf.entry({ where })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ where, token, signing, ...given }) =>
					sending(
						http,
						HttpClientRequest.post(PATH(where)).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								...given,
								token: Redacted.value(token),
								signing: Redacted.value(signing),
							}),
						),
					),
		),
	)
}

/** Takes a member's link away. */
export class UnlinkChatApp extends AppCommand.Service<UnlinkChatApp>()("kira/UnlinkChatApp", {
	args: { where: Schema.String },
	success: Settled,
	invalidates: ({ where }) => [ChatAppOf.entry({ where })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ where }) =>
					sending(http, HttpClientRequest.delete(PATH(where))),
		),
	)
}

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: space.sm },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	form: { display: "flex", flexDirection: "column", gap: space.sm, maxInlineSize: "28rem" },
})

/**
 * What the line says of a member's link: which conversation, when it last heard, or what linking does.
 * A bot's chat reaches the bot; a project's starts a coding session in it.
 */
export const linkWords = (
	state: LinkState,
	name: string,
	kind: "bot" | "project" = "bot",
): string => {
	const reaches =
		kind === "bot"
			? `what you write there reaches ${name} under your own sign-ins`
			: `what you write there starts a coding session in ${name}, run under your own sign-ins`
	// a project's session is a run on the agent service: it costs money, and the workspace pays for it
	const costs =
		kind === "project"
			? " Each message there can start a coding session, and a session costs money: this workspace pays for it, as for any session started in Kira."
			: ""
	if (state.link === null) {
		return `Link your own private conversation in your team's chat app: ${reaches}, never a teammate's.${costs} The app itself is made once by someone on your team, which is their own step. A group conversation in it can't be linked: the agent service doesn't say who wrote in one.`
	}
	const last = state.conversations
		.map((each) => new Date(each.at))
		.filter((when) => !Number.isNaN(when.getTime()))
		.sort((a, b) => b.getTime() - a.getTime())
		.at(0)
	return [
		`Your private conversation ${state.link.space} is linked: ${reaches}. The app's token and signing secret are never shown again.`,
		last === undefined
			? null
			: `Last message from the app: ${last.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`,
	]
		.filter((part) => part !== null)
		.join(" ")
}

export const WRONG_TOKEN = "A token is 8 characters or more, with no spaces."
export const WRONG_APP = "Pick the chat app your team uses."
export const WRONG_ID =
	"The app's ID, the workspace's ID and your conversation's ID are letters, numbers, dots, dashes or underscores."

const ChatAppMessage = UiSchema.TaggedEnum({
	ClickedOpen: {},
	Closed: {},
	PickedApp: { value: Schema.String },
	Typed: {},
	Submitted: { fields: Schema.Redacted(Schema.Record(Schema.String, Schema.String)) },
	ClickedRemove: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

/** A member's chat app for one bot: its line, a form to link, and Take it away. */
export const ChatApp = Html.component({
	name: "ChatApp",
	props: Schema.Struct({
		where: Schema.String,
		name: Schema.String,
		kind: Schema.Literals(["bot", "project"]),
	}),
	model: Schema.Struct({ open: Schema.Boolean, app: Schema.String, asked: Asked }),
	message: ChatAppMessage,
	// what is being typed is the form's alone, and a form that was open starts again closed
	restore: false,
	queries: {
		state: { query: ChatAppOf, args: ({ props }) => ({ where: props.where }) },
		apps: { query: ChatAppsOf, args: () => ({}) },
	},
}).make({
	init: () => ({ open: false, app: "", asked: IDLE }),
	update: ($, message) =>
		ChatAppMessage.match(message, {
			ClickedOpen: () => $.evolve({ open: true, asked: IDLE }),
			Closed: () => (isBusy($.model.asked) ? $.model : $.evolve({ open: false, asked: IDLE })),
			PickedApp: ({ value }) => $.evolve({ app: value, asked: withoutFailure }),
			Typed: () => $.evolve({ asked: withoutFailure }),
			Submitted: ({ fields: held }) => {
				const fields = Redacted.value(held)
				if (isBusy($.model.asked)) {
					return $.model
				}
				const token = (fields["app-token"] ?? "").trim()
				const signing = (fields["app-signing"] ?? "").trim()
				if (!Schema.is(SecretValue)(token)) {
					return $.evolve({ asked: ended(WRONG_TOKEN) })
				}
				if (!Schema.is(SigningSecret)(signing)) {
					return $.evolve({ asked: ended(WRONG_SIGNING) })
				}
				const app = $.model.app
				if (app === "") {
					return $.evolve({ asked: ended(WRONG_APP) })
				}
				const application = (fields["app-id"] ?? "").trim()
				const team = (fields["app-team"] ?? "").trim()
				const space = (fields["app-space"] ?? "").trim()
				if (!Schema.is(Id)(application) || !Schema.is(Id)(team) || !Schema.is(Id)(space)) {
					return $.evolve({ asked: ended(WRONG_ID) })
				}
				return $.evolve({ asked: BUSY }).run(
					LinkChatApp.make({
						where: $.props.where,
						app,
						application,
						team,
						space,
						token: Redacted.make(token),
						signing: Redacted.make(signing),
					}).pipe(Command.map(({ error }) => ChatAppMessage.Settled({ error }))),
				)
			},
			ClickedRemove: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							UnlinkChatApp.make({ where: $.props.where }).pipe(
								Command.map(({ error }) => ChatAppMessage.Settled({ error })),
							),
						),
			// refused, its form stays as it was typed
			Settled: ({ error }) =>
				$.evolve({ asked: ended(error), open: error === null ? false : $.model.open }),
		}),
	view: (h, model) => {
		const state = Option.getOrNull(AsyncResult.value(h.queries.state))
		// no agent service to keep a token, or no bot of theirs: nothing is offered
		if (state === null) {
			return h.div.attrs({ hidden: "" })
		}
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const apps = Option.match(AsyncResult.value(h.queries.apps), {
			onNone: () => [],
			onSome: (given) => given.apps,
		})
		const chosen = model.app
		const field = (id: string, label: string, secret: boolean, description?: string) =>
			FormField(h, { id, label, ...(description === undefined ? {} : { description }) }, (attrs) =>
				Input(h, { size: "sm" })
					.attrs({
						...attrs,
						name: id,
						...(secret ? { type: "password" } : {}),
						autocomplete: "off",
						autocapitalize: "off",
						spellcheck: "false",
					})
					.on("input", ChatAppMessage.Typed()),
			)
		return h.div.attrs(sx(styles.box)).children(
			h.p
				.attrs({ role: "status", ...sx(styles.note) })
				.children(linkWords(state, h.props.name, h.props.kind)),
			model.open
				? h.form
						.attrs({ "aria-label": `Link your chat with ${h.props.name}`, ...sx(styles.form) })
						.on("submit", ({ fields }) =>
							ChatAppMessage.Submitted({ fields: Redacted.make(fields) }),
						)
						.children(
							FormField(h, { id: "app-kind", label: "Chat app" }, (attrs) =>
								Select(h, { size: "sm" })
									.attrs(attrs)
									.value(chosen)
									.on("change", ({ value }) => ChatAppMessage.PickedApp({ value }))
									.children(
										h.option.key("none").attrs({ value: "" }).children("Pick one"),
										apps.map((each) =>
											h.option
												.key(each.id)
												.attrs({ value: each.id, selected: each.id === chosen ? "" : undefined })
												.children(each.name),
										),
									),
							),
							field("app-id", "App ID", false, "From the app's own page, made once for your team."),
							field("app-team", "Workspace ID", false),
							field(
								"app-space",
								"Your private conversation's ID",
								false,
								"Your own direct conversation with the app's bot, not a group.",
							),
							field("app-token", "Bot token", true),
							field("app-signing", "Signing secret", true),
							failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
							h.div.attrs(sx(styles.row)).children(
								Button(h, { size: "sm", tone: "primary", type: "submit" })
									.attrs({ disabled: busy ? "" : undefined })
									.children(busy ? "Linking…" : "Link my chat"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ disabled: busy ? "" : undefined })
									.on("click", ChatAppMessage.Closed())
									.children("Cancel"),
							),
						)
				: h.div.attrs(sx(styles.row)).children(
						state.link === null
							? Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ disabled: busy ? "" : undefined })
									.on("click", ChatAppMessage.ClickedOpen())
									.children("Link my chat")
							: Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ disabled: busy ? "" : undefined })
									.on("click", ChatAppMessage.ClickedRemove())
									.children("Take my link away"),
						failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
					),
		)
	},
})
