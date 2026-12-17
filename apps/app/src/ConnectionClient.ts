import { ConnectionApi } from "@kira/wire/ConnectionApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what kira's server declares about a connection's key (`ConnectionApi`): the
 * queries made from its endpoints call through it, over the app's own HTTP client.
 */
export class ConnectionClient extends Context.Service<
	ConnectionClient,
	HttpApiClient.ForApi<typeof ConnectionApi>
>()("kira/ConnectionClient") {
	static readonly layer = Layer.effect(ConnectionClient, HttpApiClient.make(ConnectionApi))
}
