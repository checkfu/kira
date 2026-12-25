import { SecretValue, SigningSecret, WRONG_SIGNING } from "@kira/board/SecretRefs"
import { ChatAppApi } from "@kira/wire/ChatAppApi"
import type { LinkState } from "@kira/wire/ChatAppApi"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClientError } from "effect/http-api"
import { Command, Query, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "../Asked.ts"
import { ChatAppClient, ProjectChatAppClient } from "../ChatAppClient.ts"
import { askAnAdmin, GetMe, People } from "../Kira.ts"
import { problemOf } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"
import { space } from "../ui/uicontext/components/tokens.stylex.ts"
import { fullMoment } from "../Dates.ts"
import { stillOpen } from "../StillOpen.ts"

// A member's own private conversation in their team's chat app, linked to a bot: what they write
// there starts the bot under their own vault, never anyone else's. The app's token and its signing
// secret are typed here, sent, and never shown again: this component keeps them in no state, and
// nothing of them is saved for Back or a reload. The app itself is made in the chat app's own settings,
// one for each link, as an app reports to one address; a group conversation in the app is not linked.

export type { LinkState }

/** Which chat apps a conversation can be linked from. */
export class ChatAppsOf extends UiHttpApi.QueryService<ChatAppsOf>()("kira/ChatApps", {
	api: ChatAppApi,
	client: ChatAppClient,
	group: "chatApps",
	endpoint: "list",
	staleTime: "1 hour",
}) {}

/** Where a link is kept: a bot's, or a project's (a base path the server gave the card). */
const PATH = (where: string) => `${where}/chat-app`

const linkSchemas = UiHttpApi.schemas({ api: ChatAppApi, group: "chatApps", endpoint: "bot" })

/** The base path of a link is a bot's or a project's: the one it is, and its id. */
const whereOf = (where: string) => {
	const [, , kind, id] = where.split("/")
	return { kind: kind === "projects" ? "project" : "bot", id: id ?? "" } as const
}

/** A member's link of the chat app to a bot or a project, if they have one. */
export class ChatAppOf extends Query.Service<ChatAppOf>()("kira/ChatApp", {
	args: { where: Schema.String },
	success: linkSchemas.success,
	error: linkSchemas.error,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const bots = yield* ChatAppClient
			const projects = yield* ProjectChatAppClient
			return ({ where }) => {
				const { kind, id } = whereOf(where)
				return HttpApiClientError.wrap(
					kind === "project"
						? projects.projectChatApp.project({ params: { id } })
						: bots.chatApps.bot({ params: { bot: id } }),
				)
			}
		}),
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
		sender: Id,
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
	form: { display: "flex", flexDirection: "column", gap: space.sm, maxInlineSize: "28rem" },
	steps: { margin: 0, paddingInlineStart: "1.25rem", overflowWrap: "anywhere" },
})

/** What is said of a link while its bot rests: the service drops what is written, so none of it comes later. */
const RESTS = {
	paused: (name: string) =>
		`${name} is paused, so what you write there isn't read, now or later. It reads you there again once it is resumed.`,
	limit: (name: string) =>
		`${name} is at its monthly limit, so what you write there isn't read, now or later. It reads you there again once the limit is raised, or next month.`,
}

/**
 * What the line says of a member's link: who it hears, when it last did, or what linking does.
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
			? " Each message there can start a coding session, and a session costs money: this workspace pays for it, as for any session started in kira."
			: ""
	if (state.link === null) {
		return `Link your own private conversation in your team's chat app: ${reaches}, never a teammate's.${costs} It needs an app of its own there, made in the chat app's settings: an app reports to one address, so one app can't serve two links. Only what you write to the app yourself is heard, never a group conversation.`
	}
	const last = state.conversations
		.map((each) => new Date(each.at))
		.filter((when) => !Number.isNaN(when.getTime()))
		.sort((a, b) => b.getTime() - a.getTime())
		.at(0)
	return [
		`Your private conversation with the app is linked, as ${state.link.sender}: ${reaches}. The app's token and signing secret are never shown again.`,
		state.rests === undefined ? null : RESTS[state.rests](name),
		last === undefined ? null : `Last message from the app: ${fullMoment(last.getTime())}.`,
	]
		.filter((part) => part !== null)
		.join(" ")
}

export const WRONG_TOKEN = "A token is 8 characters or more, with no spaces."
const WRONG_APP = "Pick the chat app your team uses."
export const WRONG_ID =
	"The app's ID, the workspace's ID and your user ID are letters, numbers, dots, dashes or underscores."

const ChatAppMessage = UiSchema.TaggedEnum({
	ClickedOpen: {},
	Closed: {},
	PickedApp: { value: Schema.String },
	Typed: {},
	Submitted: { fields: Schema.Redacted(Schema.Record(Schema.String, Schema.String)) },
	ClickedRemove: {},
	KeptLink: {},
	ConfirmedRemove: {},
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
	model: Schema.Struct({
		open: Schema.Boolean,
		app: Schema.String,
		asked: Asked,
		/** asking whether to take the link away */
		removing: Schema.Boolean,
	}),
	message: ChatAppMessage,
	// what is being typed is the form's alone, and a form that was open starts again closed
	restore: false,
	queries: {
		state: { query: ChatAppOf, args: ({ props }) => ({ where: props.where }) },
		apps: { query: ChatAppsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ open: false, app: "", asked: IDLE, removing: false }),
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
				const sender = (fields["app-sender"] ?? "").trim()
				if (!Schema.is(Id)(application) || !Schema.is(Id)(team) || !Schema.is(Id)(sender)) {
					return $.evolve({ asked: ended(WRONG_ID) })
				}
				return $.evolve({ asked: BUSY }).run(
					LinkChatApp.make({
						where: $.props.where,
						app,
						application,
						team,
						sender,
						token: Redacted.make(token),
						signing: Redacted.make(signing),
					}).pipe(Command.map(({ error }) => ChatAppMessage.Settled({ error }))),
				)
			},
			ClickedRemove: () =>
				isBusy($.model.asked) ? $.model : $.evolve({ removing: true, asked: IDLE }),
			KeptLink: () => $.evolve({ removing: false }),
			ConfirmedRemove: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY, removing: false }).run(
							UnlinkChatApp.make({ where: $.props.where }).pipe(
								Command.map(({ error }) => ChatAppMessage.Settled({ error })),
							),
						),
			// refused, its form stays as it was typed
			Settled: ({ error }) =>
				$.evolve({ asked: ended(error), open: error === null ? false : $.model.open }),
		}),
	view: (h, model) => {
		const state = Option.getOrNull(stillOpen(h.queries.state))
		// no agent service to keep a token, or no bot of theirs: nothing is offered
		if (state === null) {
			return h.div.attrs({ hidden: "" })
		}
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const apps = Option.match(stillOpen(h.queries.apps), {
			onNone: () => [],
			onSome: (given) => given.apps,
		})
		const chosen = model.app
		const noneListed = Option.isSome(stillOpen(h.queries.apps)) && apps.length === 0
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
				.attrs({ role: "status", ...sx(part.hint) })
				.children(linkWords(state, h.props.name, h.props.kind)),
			state.link !== null &&
				state.steps.length > 0 && [
					h.p
						.attrs(sx(part.hint))
						.children("No message has come in yet. In the chat app's own settings:"),
					h.ol
						.attrs(sx(part.hint, styles.steps))
						.children(state.steps.map((step, at) => h.li.key(String(at)).children(step))),
				],
			model.open && noneListed
				? // the read answered and the agent service lists no chat app: nothing can be linked, and it is said where one is made
					h.div
						.attrs(sx(styles.form))
						.children(
							h.p
								.attrs({ role: "status", ...sx(part.hint) })
								.children(
									"The agent service lists no chat app yet. A chat app is added on the agent service, in its catalogue as a channel: someone on your team adds one there, and it is offered here once it is.",
								),
							h.div
								.attrs(sx(styles.row))
								.children(
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", ChatAppMessage.Closed())
										.children("Close"),
								),
						)
				: model.open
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
								field("app-id", "App ID", false, "From the app's own settings page."),
								field("app-team", "Workspace ID", false),
								field(
									"app-sender",
									"Your user ID",
									false,
									"Your own, from your profile in the chat app. Only what this person writes is heard, and it runs under your sign-ins.",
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
							state.link === null && ask !== null
								? h.p.attrs(sx(part.hint)).children(ask)
								: state.link === null
									? Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ disabled: busy ? "" : undefined })
											.on("click", ChatAppMessage.ClickedOpen())
											.children("Link my chat")
									: model.removing
										? [
												h.p
													.attrs({ role: "status", ...sx(part.hint) })
													.children(
														`What you write in the chat app no longer reaches ${h.props.name}, and the token goes: to link again, you give it anew.`,
													),
												Button(h, { size: "sm", emphasis: "ghost", tone: "danger" })
													.on("click", ChatAppMessage.ConfirmedRemove())
													.children("Take it away"),
												Button(h, { size: "sm", emphasis: "ghost" })
													.on("click", ChatAppMessage.KeptLink())
													.children("Keep it"),
											]
										: Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({ disabled: busy ? "" : undefined })
												.on("click", ChatAppMessage.ClickedRemove())
												.children("Take my link away"),
							failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
						),
		)
	},
})
