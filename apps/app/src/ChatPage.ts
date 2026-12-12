import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { channelName, EditChannel, SeeThread } from "./Chat.ts"
import { Channels, failureText } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { chatHref } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A channel: its name and topic, then what was said in it, with the composer. The messages are
// the same thread panel a task has, on the channel as its home. Opening it, and staying on it,
// marks it seen.

const styles = stylex.create({
	column: { paddingBlock: space.xl, display: "flex", flexDirection: "column", gap: space.lg },
	topic: { margin: 0, fontSize: font.sm, color: color.muted },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
})

/** How often an open channel says it has been seen, while something in it is new. */
const SEEN_EVERY = "3 seconds"

const ChatPageMessage = UiSchema.TaggedEnum({
	Watched: {},
	Seen: {},
	ClickedArchive: { archived: Schema.Boolean },
	Edited: { error: Schema.NullOr(Schema.String) },
})

export const ChatPage = Html.component({
	name: "ChatPage",
	props: Schema.Struct({ id: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: ChatPageMessage,
	queries: {
		channels: { query: Channels, args: () => ({ archived: true }) },
	},
})
	.make({
		init: () => ({ error: null }),
		subscriptions: () => [
			Subscription.make("seen", "channel", () =>
				Stream.tick(SEEN_EVERY).pipe(Stream.map(() => ChatPageMessage.Watched())),
			),
		],
		update: ($, message) => {
			const channel = Option.getOrUndefined(AsyncResult.value($.queries.channels))?.find(
				(each) => each.id === $.props.id,
			)
			return ChatPageMessage.match(message, {
				// only while something here is new to the reader
				Watched: () =>
					channel !== undefined && channel.unread > 0
						? $.set($.model).run(
								SeeThread.make({ type: "channel", id: channel.id }).pipe(
									Command.as(ChatPageMessage.Seen()),
								),
							)
						: $.model,
				Seen: () => $.model,
				ClickedArchive: ({ archived }) =>
					channel === undefined
						? $.model
						: $.evolve({ error: null }).run(
								EditChannel.make({
									id: channel.id,
									field: "archived",
									was: channel.archived,
									to: archived,
								}).pipe(
									Command.match({
										onSuccess: () => ChatPageMessage.Edited({ error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatPageMessage.Edited({ error: failureText(failure) }),
									}),
								),
							),
				Edited: ({ error }) => $.evolve({ error }),
			})
		},
		head: () => [Head.title("Chat")],
		view: (h, model) => {
			const loaded = AsyncResult.isSuccess(h.queries.channels)
			const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => [])
			const channel = channels.find((each) => each.id === h.props.id)
			if (h.props.id === null || channel === undefined) {
				return Page(
					h,
					{ trail: [{ label: "Chat" }] },
					PageColumn(
						h,
						{ width: "narrow", style: styles.column },
						loaded &&
							EmptyState(h, {
								title: h.props.id === null ? "Pick a channel" : "No channel like that",
								hint:
									channels.some((each) => !each.archived) || h.props.id !== null
										? "Channels are in the sidebar. Everyone in this workspace, people and agents, can read every channel."
										: "Name a channel in the sidebar to start one. Everyone in this workspace, people and agents, can read every channel.",
								density: "comfortable",
							}),
					),
				)
			}
			return Page(
				h,
				{
					trail: [{ label: "Chat", href: chatHref() }, { label: channelName(channel.title) }],
					actions: Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", ChatPageMessage.ClickedArchive({ archived: !channel.archived }))
						.children(channel.archived ? "Restore" : "Archive"),
				},
				PageColumn(
					h,
					{ width: "reading", style: styles.column },
					channel.description !== "" && h.p.attrs(sx(styles.topic)).children(channel.description),
					channel.archived &&
						h.p
							.attrs(sx(styles.note))
							.children("This channel is archived. Restore it to post in it again."),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					ThreadPanel(h, {
						key: `channel:${channel.id}`,
						props: { homeType: "channel", home: channel.id, archived: channel.archived },
					}),
				),
			)
		},
	})
	.pipe(
		Component.provide(EditChannel.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
		Component.provide(SeeThread.layer),
	)
