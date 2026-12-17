import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"
import { ModelKeysApi } from "@kira/wire/ModelKeysApi"

/**
 * The app's client for what kira's server declares about a workspace's model keys
 * (`ModelKeysApi`): the query made from the settings page and its answers, declared once. The
 * keys themselves are never here: a value is typed once and sent on to the agent service.
 */
export class ModelKeysClient extends Context.Service<
	ModelKeysClient,
	HttpApiClient.ForApi<typeof ModelKeysApi>
>()("kira/ModelKeysClient") {
	static readonly layer = Layer.effect(ModelKeysClient, HttpApiClient.make(ModelKeysApi))
}
