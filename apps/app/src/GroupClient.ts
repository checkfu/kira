import { GroupApi } from "@kira/wire/GroupApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what kira's server declares in `GroupApi`: the queries made from its
 * endpoints call through it, over the app's own HTTP client.
 */
export class GroupClient extends Context.Service<
	GroupClient,
	HttpApiClient.ForApi<typeof GroupApi>
>()("kira/GroupClient") {
	static readonly layer = Layer.effect(GroupClient, HttpApiClient.make(GroupApi))
}
