import { SecureRandom } from "effect/crypto"
import { Command, Query } from "effect/ui"
import { Context, Effect, Layer, Schema } from "effect"
import type { Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { call, feedAt } from "../CodeRun.ts"
import type { CodeFeedNews } from "../CodeRun.ts"
import { BotChatGet, BotChats, BotChatsMine } from "../Kira.ts"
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
			// a chat is not over while its page is open: its feed is followed as it goes
			follow: (id: string) => feedAt(client, `/api/bots/chats/${id}/feed`, "live"),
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

/** Gives one file to a chat, begun or not: where its bot finds it. */
const give = (http: HttpClient.HttpClient, chat: string, file: globalThis.File) =>
	Effect.flatMap(
		Effect.promise(() => file.arrayBuffer()),
		(bytes) =>
			call(
				http,
				HttpClientRequest.post(`/api/bots/chats/${chat}/files`).pipe(
					HttpClientRequest.setHeader("x-file-name", encodeURIComponent(file.name)),
					HttpClientRequest.bodyUint8Array(
						new Uint8Array(bytes),
						file.type === "" ? "application/octet-stream" : file.type,
					),
				),
				Schema.Struct({ path: Schema.String }),
			).pipe(Effect.map(({ path }) => path)),
	)

/** The first of these too big for a chat, said as the server would. */
const tooBig = (files: ReadonlyArray<globalThis.File>) => {
	const big = files.find((file) => file.size > FILE_BYTES_MOST)
	return big === undefined ? undefined : `${big.name} is too big: a chat takes files up to 20 MB.`
}

/**
 * Gives files to a chat that is about to begin: its id made here, each file sent ahead of it, so
 * the chat's first message can say where they are. Answers with the id to start the chat with
 * and the message to start it with. Pictures go as files too: a first message is words alone.
 */
export class HoldForNewChat extends Command.Service<HoldForNewChat>()("kira/HoldForNewChat", {
	args: { text: Schema.String, files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	success: Schema.Struct({ id: Schema.String, text: Schema.String }),
	/** the server's words for why not */
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.all([
				Effect.service(HttpClient.HttpClient),
				Effect.service(SecureRandom.SecureRandom),
			]),
			([http, random]) =>
				({ text, files }) =>
					Effect.gen(function* () {
						const big = tooBig(files)
						if (big !== undefined) {
							return yield* Effect.fail(big)
						}
						const id = `chat_${(yield* random.uuidV4()).replaceAll("-", "")}`
						const paths: Array<string> = []
						for (const file of files) {
							paths.push(yield* give(http, id, file))
						}
						// a chat is named for its first line: files alone still say what is asked
						return {
							id,
							text: withAttached(text.trim() === "" ? "Take a look at these." : text, paths),
						}
					}),
		),
	)
}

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
		/** stop the run in progress first, then send: the message goes once the stop was taken */
		interrupt: Schema.optional(Schema.Boolean),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: ({ id }) => [BotChats, BotChatsMine, BotChatGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, text, files = [], interrupt = false }) =>
					text === null
						? call(
								http,
								HttpClientRequest.post(`/api/bots/chats/${id}/interrupt`),
								Schema.Unknown,
							).pipe(Effect.asVoid)
						: Effect.gen(function* () {
								if (interrupt) {
									yield* call(
										http,
										HttpClientRequest.post(`/api/bots/chats/${id}/interrupt`),
										Schema.Unknown,
									)
								}
								const others = files.filter((file) => !file.type.startsWith("image/"))
								const big = tooBig(others)
								if (big !== undefined) {
									return yield* Effect.fail(big)
								}
								const pictures = yield* picturesOf(
									files.filter((file) => file.type.startsWith("image/")),
								)
								const paths: Array<string> = []
								for (const file of others) {
									paths.push(yield* give(http, id, file))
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
