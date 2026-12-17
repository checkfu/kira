import { BotApi } from "@kira/wire/BotApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what kira's server declares about bots (`BotApi`): the queries and Commands
 * made from its endpoints call through it, over the app's own HTTP client.
 */
export class BotClient extends Context.Service<BotClient, HttpApiClient.ForApi<typeof BotApi>>()(
	"kira/BotClient",
) {
	static readonly layer = Layer.effect(BotClient, HttpApiClient.make(BotApi))
}
