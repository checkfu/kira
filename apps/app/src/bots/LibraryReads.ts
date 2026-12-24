import { Schema } from "effect"
import { UiHttpApi } from "effect/ui"
import { BotApi } from "@kira/wire/BotApi"
import { BotClient } from "../BotClient.ts"

// The reads of the Library (Library.ts), apart from it: the app gives them as it starts, and the
// page itself is fetched when it is opened.

/**
 * Ten conversations' files from `from`. Read again after each turn that ended: `turns` is how many
 * have, and is only there to ask again.
 */
export class BotLibraryOf extends UiHttpApi.QueryService<BotLibraryOf>()("kira/BotLibraryOf", {
	api: BotApi,
	client: BotClient,
	group: "chat",
	endpoint: "library",
	args: { id: Schema.String, from: Schema.Int, turns: Schema.Int },
	request: ({ id, from }) => ({ params: { id }, query: { from } }),
	staleTime: "1 minute",
}) {}

/** The files a bot keeps for the person between their conversations, read again as `moved` does. */
export class KeptFilesOf extends UiHttpApi.QueryService<KeptFilesOf>()("kira/KeptFilesOf", {
	api: BotApi,
	client: BotClient,
	group: "all",
	endpoint: "kept",
	args: { bot: Schema.String, moved: Schema.Int },
	request: ({ bot }) => ({ params: { bot } }),
	staleTime: "1 minute",
}) {}

/** The same over every bot of the person's, or one of them: `bot` null is all. */
export class BotsLibraryOf extends UiHttpApi.QueryService<BotsLibraryOf>()("kira/BotsLibraryOf", {
	api: BotApi,
	client: BotClient,
	group: "all",
	endpoint: "library",
	args: { bot: Schema.NullOr(Schema.String), from: Schema.Int },
	request: ({ bot, from }) => ({ query: { from, ...(bot === null ? {} : { bot }) } }),
	staleTime: "1 minute",
}) {}
