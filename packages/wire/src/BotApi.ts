import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { FileRead, FilesFound, FolderRead } from "@kira/board/MachineWords"
import { CodeRefused, SavedFileQuery, SavedFolderQuery, SavedSearchQuery } from "./CodeApi.ts"

/**
 * What the app asks Kira's server about bots, declared once: the server answers from this and the
 * app calls through it (UIX-11). A call moves here when its screen does; the paths, methods and
 * bodies are the ones the app has always used. A bot's calls are refused as Code's are
 * (`CodeRefused`): the same words, the same statuses.
 */

/** What a chat's id looks like: one that does not is not a bot's path. */
export const BotChatId = Schema.String.check(Schema.isPattern(/^chat_[0-9a-z]{8,64}$/u))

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

/** Everything the app asks Kira's server about bots that is declared here so far. */
export class BotApi extends HttpApi.make("kira-bots").add(BotSavedGroup) {}
