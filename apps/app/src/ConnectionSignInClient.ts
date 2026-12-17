import { ConnectionSignInApi } from "@kira/wire/ConnectionSignInApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what kira's server declares about a connection's sign-in
 * (`ConnectionSignInApi`): the query made from its endpoint calls through it, over the app's own
 * HTTP client.
 */
export class ConnectionSignInClient extends Context.Service<
	ConnectionSignInClient,
	HttpApiClient.ForApi<typeof ConnectionSignInApi>
>()("kira/ConnectionSignInClient") {
	static readonly layer = Layer.effect(
		ConnectionSignInClient,
		HttpApiClient.make(ConnectionSignInApi),
	)
}
