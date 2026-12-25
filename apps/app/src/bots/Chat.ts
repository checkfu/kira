import type { MadeBy } from "@kira/board/Pictures"
import { SentFiles } from "@kira/board/SentWith"
import { SecureRandom } from "effect/crypto"
import { Query, UiHttpApi } from "effect/ui"
import { Effect, Schema } from "effect"
import { HttpClient } from "effect/http"
import { BotApi } from "@kira/wire/BotApi"
import { AppCommand } from "../AppCommand.ts"
import { BotClient } from "../BotClient.ts"
import { FeedHeard, feedHeard } from "../CodeRun.ts"
import { costWords } from "../CostWords.ts"
import { feedOpened } from "../FeedOpening.ts"
import { BotChatGet, BotChats, BotChatsMine } from "../Kira.ts"
import { sentAs, wordsFor } from "../SentFiles.ts"
import { give, sendToBot, tooBig } from "./ChatSend.ts"

// A chat with a bot that lives in kira, as its page follows it: what the bot says and does,
// streamed from the server, and what its person sends it. The same shape as a coding session's.

/**
 * What a chat's page has heard of its feed, followed for as long as the page is open: a chat is not
 * over while it is. Kept out of history: it is read again, never brought back old.
 */
export class ChatFeedOf extends Query.StreamService<ChatFeedOf>()("kira/ChatFeedOf", {
	args: {
		id: Schema.String,
		/** with what the bot thinks as it comes */
		thoughts: Schema.optional(Schema.Boolean),
	},
	success: FeedHeard,
	// a feed has no end to wait for: only an open page follows it
	server: false,
	// it stays open this long after its page is left, so going back and forth reads it once
	idleTimeToLive: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(client) =>
				({ id, thoughts }) =>
					// a conversation opens on all it holds, drawn once: not built up stretch by stretch, the view
					// scrolling after it
					feedOpened(
						feedHeard(
							client,
							`/api/bots/chats/${id}/feed${thoughts === true ? "?thoughts=1" : ""}`,
							"live",
						),
					),
		),
	)
}

/** A file a chat's bot left for its person. */
export type { BotFile } from "@kira/wire/BotApi"

/** Where a file a chat's bot made is downloaded from. */
export const botFileHref = (chat: string, file: string) => `/api/bots/chats/${chat}/files/${file}`

/**
 * The files a chat's bot left for its person. Read again after each turn that ended: `turns`
 * is how many have, and is only there to ask again.
 */
export class BotChatFiles extends UiHttpApi.QueryService<BotChatFiles>()("kira/BotChatFiles", {
	api: BotApi,
	client: BotClient,
	group: "chat",
	endpoint: "files",
	args: { id: Schema.String, turns: Schema.Int },
	request: ({ id }) => ({ params: { id } }),
	staleTime: "1 minute",
}) {}

/** What is said beside a file a model made: which model, and what it cost. */
export const madeWords = ({ by, micros }: MadeBy): string =>
	`Made by a model, ${by}, for ${costWords({ _tag: "Known", micros })}`

/** A file's size in a word: bytes, KB or MB. */
export const sizeWord = (bytes: number) =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1024 * 1024
			? `${Math.round(bytes / 1024)} KB`
			: `${(bytes / (1024 * 1024)).toFixed(1)} MB`

/**
 * Gives files to a chat that is about to begin: its id made here, each file sent ahead of it, so
 * the chat's first message can go with them. Answers with the id to start the chat with
 * and the message and files to start it with. Pictures go as files too: a first message is words alone.
 */
export class HoldForNewChat extends AppCommand.Service<HoldForNewChat>()("kira/HoldForNewChat", {
	args: { text: Schema.String, files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	success: Schema.Struct({ id: Schema.String, text: Schema.String, attached: SentFiles }),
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
						const given = yield* Effect.forEach(files, (file) => give(http, id, file))
						// a chat is named for its first line: files alone still say what is asked
						return { id, ...sentAs(wordsFor(text, files.length), given) }
					}),
		),
	)
}

/**
 * Sends a message to a chat's bot, or (with no text) stops its turn. Pictures picked go in the
 * message, for the bot to see; every file, pictures too, is given to the bot to read and kept, and
 * goes beside the message's words, where its person sees it again.
 */
export class SendToBot extends AppCommand.Service<SendToBot>()("kira/SendToBot", {
	args: {
		id: Schema.String,
		text: Schema.NullOr(Schema.String),
		files: Schema.optional(Schema.Array(Schema.instanceOf(globalThis.File))),
		/** stop the run in progress first, then send: the message goes once the stop was taken */
		interrupt: Schema.optional(Schema.Boolean),
		/**
		 * while the bot works: steer its turn, or wait for it to end. `spoken`, in a call: steers it,
		 * and never answers what the bot waits on, as a typed "yes" may
		 */
		how: Schema.optional(Schema.Literals(["steer", "queue", "spoken"])),
		/** the composer's name for it (`Sent.id`): sent again after no answer, it is the same message */
		said: Schema.optional(Schema.String),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: ({ id }) => [BotChats, BotChatsMine, BotChatGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(Effect.map(Effect.service(HttpClient.HttpClient), sendToBot))
}
