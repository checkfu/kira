import * as stylex from "@stylexjs/stylex"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CreateChannel } from "./Chat.ts"
import type { MessageFound } from "@kira/board/Messages"
import type { Found } from "@kira/board/Api"
import {
	Channels,
	Everything,
	failureText,
	liveProjectsOf,
	People,
	peopleOf,
	Projects,
	ProjectThreads,
	readFailed,
	ThreadsMine,
} from "./Kira.ts"
import type { Person } from "./Issue.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { excerpt } from "./Search.ts"
import type { Failure } from "./kira/Client.ts"
import {
	AppRoute,
	channelAtHref,
	channelHref,
	messageAnchor,
	projectHref,
	threadsHref,
} from "./routes.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { sidebar, sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// Chat's sidebar: the channels by name, each with how much is new to the reader, a field to make
// one, and the projects, whose own talk is their thread.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	// a channel's "#", where another row has its icon
	mark: { inlineSize: 15, flexShrink: 0, textAlign: "center", color: color.faint },
	unread: { color: color.fg, fontWeight: weight.semibold },
	muted: { color: color.faint },
	// a count after a link's name sits at the row's end
	after: { marginInlineStart: "auto" },
	name: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	count: {
		flexShrink: 0,
		minInlineSize: 18,
		paddingInline: 5,
		borderRadius: 9,
		textAlign: "center",
		fontSize: font.meta,
		fontWeight: weight.semibold,
		color: color.fg,
		backgroundColor: color.selected,
	},
	form: { paddingInline: space.sm, paddingBlock: space.xs },
	search: { paddingInline: space.sm, paddingBlockEnd: space.xs },
	note: {
		margin: 0,
		paddingInline: space.md,
		paddingBlock: space.sm,
		fontSize: font.sm,
		color: color.muted,
	},
	// a message found: its words around what was asked, then where it was said
	hit: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		paddingInline: space.md,
		paddingBlock: space.sm,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		fontSize: font.sm,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	hitWords: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		display: "-webkit-box",
		WebkitLineClamp: 2,
		WebkitBoxOrient: "vertical",
	},
	hitWhere: { fontSize: font.meta, color: color.muted },
	error: { margin: 0, paddingInline: space.sm, fontSize: font.meta, color: color.danger },
})

/** How many letters before a message is looked for: fewer finds nearly everything. */
const FIND_FROM = 2
/** How many messages a search shows. */
const FOUND = 20

/** Where a message found was said, if it is chat: a channel or a project's thread, opened at the message. */
const chatPlace = (message: MessageFound) =>
	message.homeType === "channel"
		? {
				href: channelAtHref(message.home, message.id),
				where: `# ${message.homeTitle}`,
			}
		: message.homeType === "project"
			? {
					href: `${projectHref(message.home)}#${messageAnchor(message.id)}`,
					where: message.homeTitle,
				}
			: undefined

/** The messages found in chat, each a link to where it was said; or why there are none. */
const foundView = <M>(
	h: Html.H<M>,
	found: AsyncResult.AsyncResult<Found, unknown>,
	query: string,
	people: ReadonlyArray<Person>,
) => {
	if (readFailed(found)) {
		return NotLoaded(h, { key: "not-loaded", props: { what: "the messages" } })
	}
	if (query.trim().length < FIND_FROM || AsyncResult.isInitial(found)) {
		return h.p.attrs(sx(styles.note)).children("Searching…")
	}
	const hits =
		Option.getOrElse(AsyncResult.value(found), () => undefined)?.messages.flatMap((message) => {
			const place = chatPlace(message)
			return place === undefined ? [] : [{ message, ...place }]
		}) ?? []
	return hits.length === 0
		? h.p.attrs({ role: "status", ...sx(styles.note) }).children("No messages with those words")
		: h.nav.attrs({ "aria-label": "Messages found", ...sx(styles.root) }).children(
				hits.map(({ message, href, where }) =>
					h.a
						.key(message.id)
						.attrs({ href, ...sx(styles.hit) })
						.children(
							h.span.attrs(sx(styles.hitWords)).children(excerpt(message.body, query, people)),
							h.span.attrs(sx(styles.hitWhere)).children(where),
						),
				),
			)
}

const ChatSidebarMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	PressedKey: { key: Schema.String },
	TypedName: { name: Schema.String },
	SubmittedName: {},
	Created: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	Navigated: {},
	/** words typed to find a message by */
	TypedQuery: { query: Schema.String },
})

export const ChatSidebar = Html.component({
	name: "ChatSidebar",
	props: Schema.Struct({
		current: Schema.NullOr(Schema.String),
		/** The person's threads page is open. */
		onThreads: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** whether the row that makes a channel is open as a field */
		adding: Schema.Boolean,
		name: Schema.String,
		/** making the channel: on its way, or why it was not made */
		asked: Asked,
		/** the words a message is looked for by; while there are any, what was found shows in place of the channels */
		query: Schema.String,
	}),
	message: ChatSidebarMessage,
	queries: {
		channels: { query: Channels, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		talked: { query: ProjectThreads, args: () => ({}) },
		// asked of the server as the person types, one read when the typing pauses
		found: {
			query: Everything,
			args: ({ model }) =>
				model.query.trim().length < FIND_FROM
					? undefined
					: { text: model.query.trim(), take: FOUND },
			debounce: "150 millis",
		},
		threads: { query: ThreadsMine, args: () => ({}) },
		// who a message found mentions, by name
		people: { query: People, args: () => ({}) },
	},
})
	.make({
		init: () => ({ adding: false, name: "", asked: IDLE, query: "" }),
		update: ($, message) =>
			ChatSidebarMessage.match(message, {
				ClickedNew: () => $.evolve({ adding: true, asked: withoutFailure }),
				// Escape puts the row back
				PressedKey: ({ key }) =>
					key === "Escape" ? $.evolve({ adding: false, name: "", asked: withoutFailure }) : $.model,
				TypedName: ({ name }) => $.evolve({ name, asked: withoutFailure }),
				SubmittedName: () =>
					isBusy($.model.asked) || $.model.name.trim() === ""
						? $.model
						: $.evolve({ asked: BUSY }).run(
								CreateChannel.make({ title: $.model.name }).pipe(
									Command.match({
										onSuccess: (channel) =>
											ChatSidebarMessage.Created({ id: channel.id, error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatSidebarMessage.Created({ id: null, error: failureText(failure) }),
									}),
								),
							),
				// a new channel opens at once
				Created: ({ id, error }) =>
					id === null
						? $.evolve({ asked: ended(error) })
						: $.evolve({ adding: false, asked: IDLE, name: "" }).run(
								Router.push(AppRoute, AppRoute.Channel({ params: { id } })).pipe(
									Command.as(ChatSidebarMessage.Navigated()),
								),
							),
				Navigated: () => $.model,
				TypedQuery: ({ query }) => $.evolve({ query }),
			}),
		view: (h, model) => {
			const failed = failureOf(model.asked)
			const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => [])
			const projects = liveProjectsOf(h.queries.projects)
			const talked = Option.getOrElse(AsyncResult.value(h.queries.talked), () => [])
			// threads with replies new to the person; a muted channel's wait until they look
			const fresh = Option.getOrElse(AsyncResult.value(h.queries.threads), () => []).filter(
				(thread) => thread.unread > 0 && !thread.muted,
			).length
			const finding = model.query.trim() !== ""
			const field = Input(h)
				.attrs({
					type: "search",
					name: "chat-search",
					"aria-label": "Search messages",
					placeholder: "Search messages…",
					autocomplete: "off",
					maxlength: "200",
				})
				.value(model.query)
				.on("input", ({ value }) => ChatSidebarMessage.TypedQuery({ query: value }))
				.on("keydown", ({ key }) =>
					key === "Escape" ? ChatSidebarMessage.TypedQuery({ query: "" }) : undefined,
				)
			const search = h.div.key("search").attrs(sx(styles.search)).children(field)
			if (finding) {
				return h.div
					.attrs(sx(styles.root))
					.children(
						sidebarHeading(h, "Chat"),
						search,
						foundView(h, h.queries.found, model.query, peopleOf(h.queries.people)),
					)
			}
			return h.div.attrs(sx(styles.root)).children(
				sidebarHeading(h, "Chat"),
				search,
				sidebarLink(
					h,
					{ href: threadsHref(), current: h.props.onThreads, icon: "thread", label: "Threads" },
					fresh > 0 &&
						h.span
							.attrs({
								"aria-label": `${fresh} with new replies`,
								...sx(styles.count, styles.after),
							})
							.children(String(fresh)),
				),
				model.adding
					? h.form
							.attrs(sx(styles.form))
							.on("submit", () => ChatSidebarMessage.SubmittedName())
							.children(
								Input(h)
									.attrs({
										type: "text",
										name: "channel-name",
										"aria-label": "New channel's name",
										placeholder: "Name, then Enter",
										autocomplete: "off",
										autofocus: "",
										maxlength: "80",
										readonly: isBusy(model.asked) ? "" : undefined,
									})
									.value(model.name)
									.on("input", ({ value }) => ChatSidebarMessage.TypedName({ name: value }))
									.on("keydown", ({ key }) => ChatSidebarMessage.PressedKey({ key })),
							)
					: h.button
							.attrs({ type: "button", ...sx(sidebar.link) })
							.on("click", ChatSidebarMessage.ClickedNew())
							.children(FrameIcon(h, "plus"), "New channel"),
				h.nav.attrs({ "aria-label": "Channels", ...sx(styles.root) }).children(
					channels.map((channel) =>
						h.a
							.key(channel.id)
							.attrs({
								href: channelHref(channel.id),
								"aria-current": h.props.current === channel.id ? "page" : undefined,
								...sx(
									sidebar.link,
									h.props.current === channel.id && sidebar.current,
									channel.unread > 0 && !channel.muted && styles.unread,
									channel.muted && styles.muted,
								),
								title: channel.muted ? "Muted: it tells you only of a mention" : undefined,
							})
							.children(
								h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children("#"),
								h.span.attrs(sx(styles.name)).children(channel.title),
								// a muted channel shows no count: it waits until you look
								!channel.muted &&
									channel.unread > 0 &&
									h.span
										.attrs({ "aria-label": `${channel.unread} new`, ...sx(styles.count) })
										.children(String(channel.unread)),
							),
					),
				),
				failed !== null && h.p.attrs({ role: "alert", ...sx(styles.error) }).children(failed),
				// a project's own talk is its thread, on its page: only the ones with talk in them,
				// latest first; the rest are a click away, on the projects page
				talked.length > 0 &&
					h.nav.attrs({ "aria-label": "Project threads", ...sx(sidebar.group) }).children(
						h.h3.attrs(sx(sidebar.groupName)).children("Projects"),
						talked.map((project) =>
							sidebarLink(h, {
								href: `${projectHref(project.id)}#thread`,
								current: false,
								icon: "target",
								label: project.title,
							}).key(project.id),
						),
						projects.length > talked.length &&
							sidebarLink(h, {
								href: AppRoute.print(AppRoute.Projects()),
								current: false,
								icon: "more",
								label: "More projects",
							}).key("more"),
					),
			)
		},
	})
	.pipe(Component.provide(CreateChannel.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))))
