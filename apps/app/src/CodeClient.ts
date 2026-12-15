import { CodeApi } from "@kira/wire/CodeApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what Kira's server declares about Code (`CodeApi`): the queries and Commands
 * made from its endpoints call through it, over the app's own HTTP client.
 */
export class CodeClient extends Context.Service<CodeClient, HttpApiClient.ForApi<typeof CodeApi>>()(
	"kira/CodeClient",
) {
	static readonly layer = Layer.effect(CodeClient, HttpApiClient.make(CodeApi))
}
