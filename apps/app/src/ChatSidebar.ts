import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CreateChannel } from "./Chat.ts"
import { Channels, failureText, liveProjectsOf, Projects, ProjectThreads } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { AppRoute, channelHref, projectHref } from "./routes.ts"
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
	error: { margin: 0, paddingInline: space.sm, fontSize: font.meta, color: color.danger },
})

const ChatSidebarMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	PressedKey: { key: Schema.String },
	TypedName: { name: Schema.String },
	SubmittedName: {},
	Created: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	Navigated: {},
})

export const ChatSidebar = Html.component({
	name: "ChatSidebar",
	props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({
		/** whether the row that makes a channel is open as a field */
		adding: Schema.Boolean,
		name: Schema.String,
		busy: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: ChatSidebarMessage,
	queries: {
		channels: { query: Channels, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		talked: { query: ProjectThreads, args: () => ({}) },
	},
})
	.make({
		init: () => ({ adding: false, name: "", busy: false, error: null }),
		update: ($, message) =>
			ChatSidebarMessage.match(message, {
				ClickedNew: () => $.evolve({ adding: true, error: null }),
				// Escape puts the row back
				PressedKey: ({ key }) =>
					key === "Escape" ? $.evolve({ adding: false, name: "", error: null }) : $.model,
				TypedName: ({ name }) => $.evolve({ name, error: null }),
				SubmittedName: () =>
					$.model.busy || $.model.name.trim() === ""
						? $.model
						: $.evolve({ busy: true, error: null }).run(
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
						? $.evolve({ busy: false, error })
						: $.evolve({ adding: false, busy: false, name: "", error: null }).run(
								Router.push(AppRoute, AppRoute.Channel({ params: { id } })).pipe(
									Command.as(ChatSidebarMessage.Navigated()),
								),
							),
				Navigated: () => $.model,
			}),
		view: (h, model) => {
			const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => [])
			const projects = liveProjectsOf(h.queries.projects)
			const talked = Option.getOrElse(AsyncResult.value(h.queries.talked), () => [])
			return h.div.attrs(sx(styles.root)).children(
				sidebarHeading(h, "Chat"),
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
										readonly: model.busy ? "" : undefined,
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
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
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
