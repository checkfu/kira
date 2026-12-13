import { Command, Query } from "effect/ui"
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

/** A file a chat's bot left for its person. */
export const BotFile = Schema.Struct({ id: Schema.String, name: Schema.String, size: Schema.Int })
export type BotFile = typeof BotFile.Type

/** Where a file a chat's bot made is downloaded from. */
export const botFileHref = (chat: string, file: string) => `/api/bots/chats/${chat}/files/${file}`

/**
 * The files a chat's bot left for its person. Read again after each turn that ended: `turns`
 * is how many have, and is only there to ask again.
 */
export class BotChatFiles extends Query.Service<BotChatFiles>()("kira/BotChatFiles", {
	args: { id: Schema.String, turns: Schema.Int },
	success: Schema.Array(BotFile),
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
						HttpClientRequest.get(`/api/bots/chats/${id}/files`),
						Schema.Struct({ files: Schema.Array(BotFile) }),
					).pipe(Effect.map(({ files }) => files)),
		),
	)
}

/** A file's size in a word: bytes, KB or MB. */
export const sizeWord = (bytes: number) =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1024 * 1024
			? `${Math.round(bytes / 1024)} KB`
			: `${(bytes / (1024 * 1024)).toFixed(1)} MB`

/** The biggest file a chat takes: the server checks it again. */
const FILE_BYTES_MOST = 20 * 1024 * 1024

/** A message's words, then where the bot finds each file sent with it. */
export const withAttached = (text: string, paths: ReadonlyArray<string>) =>
	paths.length === 0
		? text
		: `${text}${text.trim() === "" ? "" : "\n\n"}Attached:\n${paths.map((path) => `- ${path}`).join("\n")}`

/**
 * Sends a message to a chat's bot, or (with no text) stops its turn. Pictures picked go in the
 * message, for the bot to see; any other file is given to the bot to read first, and the message
 * says where it is.
 */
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
						: Effect.gen(function* () {
								const others = files.filter((file) => !file.type.startsWith("image/"))
								const big = others.find((file) => file.size > FILE_BYTES_MOST)
								if (big !== undefined) {
									return yield* Effect.fail(
										`${big.name} is too big: a chat takes files up to 20 MB.`,
									)
								}
								const pictures = yield* picturesOf(
									files.filter((file) => file.type.startsWith("image/")),
								)
								const paths: Array<string> = []
								for (const file of others) {
									const bytes = new Uint8Array(yield* Effect.promise(() => file.arrayBuffer()))
									const placed = yield* call(
										http,
										HttpClientRequest.post(`/api/bots/chats/${id}/files`).pipe(
											HttpClientRequest.setHeader("x-file-name", encodeURIComponent(file.name)),
											HttpClientRequest.bodyUint8Array(
												bytes,
												file.type === "" ? "application/octet-stream" : file.type,
											),
										),
										Schema.Struct({ path: Schema.String }),
									)
									paths.push(placed.path)
								}
								yield* call(
									http,
									HttpClientRequest.post(`/api/bots/chats/${id}/messages`).pipe(
										HttpClientRequest.bodyJsonUnsafe({ text: withAttached(text, paths), pictures }),
									),
									Schema.Unknown,
								)
							}),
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
