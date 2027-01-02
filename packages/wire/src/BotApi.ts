import { Schema, SchemaTransformation } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { FileRead, FilesFound, FolderRead } from "@kira/board/MachineWords"
import { BotLibrary } from "@kira/board/BotLibrary"
import { AskOnMachine } from "@kira/board/CodeFeed"
import { KeptFiles } from "@kira/board/KeptFiles"
import { MadeBy } from "@kira/board/Pictures"
import { FormShown } from "@kira/board/ServerForms"
import {
	CodeRefused,
	listOf,
	SavedFileQuery,
	SavedFolderQuery,
	SavedSearchQuery,
	WaitingListed,
} from "./CodeApi.ts"

/**
 * What the app asks kira's server about bots, declared once: the server answers from this and the
 * app calls through it (UIX-11). A call moves here when its screen does; the paths, methods and
 * bodies are the ones the app has always used. A bot's calls are refused as Code's are
 * (`CodeRefused`): the same words, the same statuses.
 */

/** What a chat's id looks like: one that does not is not a bot's path. */
const BotChatId = Schema.String.check(Schema.isPattern(/^chat_[0-9a-z]{8,64}$/u))

/** A file the chat's bot left for its person: its id on the host, its name and its size. */
export const BotFile = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	size: Schema.Int,
	/** on a picture a model made */
	made: Schema.optional(MadeBy),
})
export type BotFile = typeof BotFile.Type

/** The files the chat's bot left for its person, sent as `{ files }` and read as the list. */
const BotFilesListed = Schema.Struct({ files: listOf(BotFile) }).pipe(
	Schema.decodeTo(
		Schema.Array(BotFile),
		SchemaTransformation.transform({
			decode: ({ files }) => files,
			encode: (files: ReadonlyArray<BotFile>) => ({ files }),
		}),
	),
)

/** What a person may correct in a held call before it is sent. */
export const Editable = Schema.Struct({
	/** its text, by the name the tool has for each */
	fields: listOf(Schema.Struct({ name: Schema.String, value: Schema.String })),
	/** what else it would send, which stays as it is; "" when that is nothing */
	rest: Schema.String,
})
export type Editable = typeof Editable.Type

/** A tool call a chat's run stopped to ask a yes for, on the host. */
export const HeldCall = Schema.Struct({
	id: Schema.String,
	tool: Schema.String,
	input: Schema.String,
	server: Schema.optional(Schema.String),
	/** the form a connected server asks to have filled in, where that is what waits */
	form: Schema.optional(FormShown),
	/** where it would be done, for a bot on its person's own computer; none on the agent service */
	on: Schema.optional(AskOnMachine),
	/** whether its person may answer it in a call with the bot, by voice */
	aloud: Schema.optional(Schema.Boolean),
	/** the words its person may correct; none where the call, or the agent service, takes no change */
	editable: Schema.optional(Editable),
})
export type HeldCall = typeof HeldCall.Type

/** What the host holds a chat's run on, for its person. */
export const HeldCalls = Schema.Struct({
	asks: listOf(HeldCall),
	run: Schema.optional(Schema.String),
	/** it holds a call that kira answers by itself, and nothing for its person */
	answering: Schema.optional(Schema.Boolean),
	/** it holds nothing: the run stopped at the host's own limit, and goes on once its person writes */
	atLimit: Schema.optional(Schema.Boolean),
})

const BotChatGroup = HttpApiGroup.make("chat").add(
	/** What waits for a chat's bot: its person's to read, oldest first. */
	HttpApiEndpoint.get("waiting", "/api/bots/chats/:id/waiting", {
		params: { id: BotChatId },
		success: WaitingListed,
		error: CodeRefused,
	}),
	/** What the host holds the chat's run on, for its person. */
	HttpApiEndpoint.get("asks", "/api/bots/chats/:id/asks", {
		params: { id: BotChatId },
		success: HeldCalls,
		error: CodeRefused,
	}),
	/** The files the chat's bot left for its person: what it saved under its outputs. */
	HttpApiEndpoint.get("files", "/api/bots/chats/:id/files", {
		params: { id: BotChatId },
		success: BotFilesListed,
		error: CodeRefused,
	}),
	/** Every file the chat's bot saved for this person, ten conversations at a time from `from`. */
	HttpApiEndpoint.get("library", "/api/bots/chats/:id/library", {
		params: { id: BotChatId },
		query: { from: Schema.optional(Schema.FiniteFromString) },
		success: BotLibrary,
		error: CodeRefused,
	}),
)

const BotsAllGroup = HttpApiGroup.make("all").add(
	/** What every bot of this person's saved for them, or one of theirs, ten conversations at a time. */
	HttpApiEndpoint.get("library", "/api/bots/library", {
		query: {
			bot: Schema.optional(Schema.String),
			from: Schema.optional(Schema.FiniteFromString),
		},
		success: BotLibrary,
		error: CodeRefused,
	}),
	/** The files a bot keeps for this person between their conversations with it. */
	HttpApiEndpoint.get("kept", "/api/bots/:bot/kept", {
		params: { bot: Schema.String },
		success: KeptFiles,
		error: CodeRefused,
	}),
)

const BotSavedGroup = HttpApiGroup.make("saved").add(
	/** A folder of what the chat's computer last saved, a page at a time: its person's alone. */
	HttpApiEndpoint.get("folder", "/api/bots/chats/:id/saved", {
		params: { id: BotChatId },
		query: SavedFolderQuery,
		success: FolderRead,
		error: CodeRefused,
	}),
	/** One of those files, to read. */
	HttpApiEndpoint.get("file", "/api/bots/chats/:id/saved/content", {
		params: { id: BotChatId },
		query: SavedFileQuery,
		success: FileRead,
		error: CodeRefused,
	}),
	/** The lines of them that hold some text. */
	HttpApiEndpoint.get("search", "/api/bots/chats/:id/saved/search", {
		params: { id: BotChatId },
		query: SavedSearchQuery,
		success: FilesFound,
		error: CodeRefused,
	}),
)

/** Everything the app asks kira's server about bots that is declared here so far. */
export class BotApi extends HttpApi.make("kira-bots")
	.add(BotSavedGroup)
	.add(BotChatGroup)
	.add(BotsAllGroup) {}
