import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { channelName, CreateChannel } from "./Chat.ts"
import { Channels, failureText, liveProjectsOf, Projects } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { AppRoute, channelHref, projectHref } from "./routes.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	density,
	font,
	space,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"

// Chat's sidebar: the channels by name, each with how much is new to the reader, a field to make
// one, and the projects, whose own talk is their thread.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	heading: {
		margin: 0,
		display: "flex",
		alignItems: "center",
		minBlockSize: density.header,
		paddingInline: space.sm,
		fontSize: font.sm,
		fontWeight: weight.semibold,
		color: color.fg,
	},
	group: {
		margin: 0,
		marginBlockStart: space.md,
		paddingInline: space.sm,
		minBlockSize: density.navRow,
		display: "flex",
		alignItems: "center",
		fontSize: font.meta,
		fontWeight: weight.medium,
		color: color.muted,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minBlockSize: density.navRow,
		paddingInline: space.sm,
		borderRadius: corner.control,
		color: color.muted,
		fontSize: font.sm,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	current: { backgroundColor: color.hover, color: color.fg },
	unread: { color: color.fg, fontWeight: weight.semibold },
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
	none: { margin: 0, paddingInline: space.sm, fontSize: font.meta, color: color.muted },
})

const ChatSidebarMessage = UiSchema.TaggedEnum({
	TypedName: { name: Schema.String },
	SubmittedName: {},
	Created: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	Navigated: {},
})

export const ChatSidebar = Html.component({
	name: "ChatSidebar",
	props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({
		name: Schema.String,
		busy: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: ChatSidebarMessage,
	queries: {
		channels: { query: Channels, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
})
	.make({
		init: () => ({ name: "", busy: false, error: null }),
		update: ($, message) =>
			ChatSidebarMessage.match(message, {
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
						: $.evolve({ busy: false, name: "", error: null }).run(
								Router.push(AppRoute, AppRoute.Channel({ params: { id } })).pipe(
									Command.as(ChatSidebarMessage.Navigated()),
								),
							),
				Navigated: () => $.model,
			}),
		view: (h, model) => {
			const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => [])
			const projects = liveProjectsOf(h.queries.projects)
			return h.div.attrs(sx(styles.root)).children(
				h.h2.attrs(sx(styles.heading)).children("Chat"),
				h.nav.attrs({ "aria-label": "Channels", ...sx(styles.root) }).children(
					channels.map((channel) =>
						h.a
							.key(channel.id)
							.attrs({
								href: channelHref(channel.id),
								"aria-current": h.props.current === channel.id ? "page" : undefined,
								...sx(
									styles.row,
									h.props.current === channel.id && styles.current,
									channel.unread > 0 && styles.unread,
								),
							})
							.children(
								h.span.attrs(sx(styles.name)).children(channelName(channel.title)),
								channel.unread > 0 &&
									h.span
										.attrs({ "aria-label": `${channel.unread} new`, ...sx(styles.count) })
										.children(String(channel.unread)),
							),
					),
					AsyncResult.isSuccess(h.queries.channels) &&
						channels.length === 0 &&
						h.p.attrs(sx(styles.none)).children("No channels yet."),
				),
				h.form
					.attrs(sx(styles.form))
					.on("submit", () => ChatSidebarMessage.SubmittedName())
					.children(
						Input(h)
							.attrs({
								type: "text",
								name: "channel-name",
								"aria-label": "New channel",
								placeholder: "New channel…",
								autocomplete: "off",
								maxlength: "80",
								readonly: model.busy ? "" : undefined,
							})
							.value(model.name)
							.on("input", ({ value }) => ChatSidebarMessage.TypedName({ name: value })),
					),
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
				// a project's own talk is its thread, on its page
				projects.length > 0 && h.h3.attrs(sx(styles.group)).children("Projects"),
				h.nav.attrs({ "aria-label": "Project threads", ...sx(styles.root) }).children(
					projects.map((project) =>
						h.a
							.key(project.id)
							.attrs({ href: `${projectHref(project.id)}#thread`, ...sx(styles.row) })
							.children(h.span.attrs(sx(styles.name)).children(project.title)),
					),
				),
			)
		},
	})
	.pipe(Component.provide(CreateChannel.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))))
