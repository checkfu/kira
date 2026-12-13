import { Command } from "effect/ui"
import { Context, Effect, Layer, Schema } from "effect"
import type { Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { call, feedAt } from "../CodeRun.ts"
import type { CodeFeedNews } from "../CodeRun.ts"
import { BotChatGet, BotChats } from "../Kira.ts"
import { picturesOf } from "./Pictures.ts"

// A chat with a bot that lives in Kira, as its page follows it: what the bot says and does,
// streamed from the server, and what its person sends it. The same shape as a coding session's.

/** Follows a chat: stored events first, then live ones. */
export class ChatFeed extends Context.Service<
	ChatFeed,
	{ readonly follow: (id: string) => Stream.Stream<CodeFeedNews> }
>()("kira/ChatFeed") {
	static readonly layer = Layer.effect(
		ChatFeed,
		Effect.map(Effect.service(HttpClient.HttpClient), (client) => ({
			follow: (id: string) => feedAt(client, `/api/bots/chats/${id}/feed`),
		})),
	)
}

/** Sends a message to a chat's bot, with any pictures picked, or (with no text) stops its turn. */
export class SendToBot extends Command.Service<SendToBot>()("kira/SendToBot", {
	args: {
		id: Schema.String,
		text: Schema.NullOr(Schema.String),
		files: Schema.optional(Schema.Array(Schema.instanceOf(globalThis.File))),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: ({ id }) => [BotChats, BotChatGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, text, files = [] }) =>
					text === null
						? call(
								http,
								HttpClientRequest.post(`/api/bots/chats/${id}/interrupt`),
								Schema.Unknown,
							).pipe(Effect.asVoid)
						: Effect.flatMap(picturesOf(files), (pictures) =>
								call(
									http,
									HttpClientRequest.post(`/api/bots/chats/${id}/messages`).pipe(
										HttpClientRequest.bodyJsonUnsafe({ text, pictures }),
									),
									Schema.Unknown,
								),
							).pipe(Effect.asVoid),
		),
	)
}

/**
 * A link to watch and use the browser a chat's bot drives, for a while. It lets whoever holds it
 * use that browser: shown in the page, never kept.
 */
export class WatchBrowser extends Command.Service<WatchBrowser>()("kira/WatchBrowser", {
	args: { id: Schema.String },
	success: Schema.Struct({ url: Schema.String, expiresAt: Schema.String }),
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(
						http,
						HttpClientRequest.post(`/api/bots/chats/${id}/live`),
						Schema.Struct({ url: Schema.String, expiresAt: Schema.String }),
					),
		),
	)
}
