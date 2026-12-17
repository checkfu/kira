import { CatalogApi } from "@kira/wire/CatalogApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what kira's server declares in `CatalogApi`: the queries made from its
 * endpoints call through it, over the app's own HTTP client.
 */
export class CatalogClient extends Context.Service<
	CatalogClient,
	HttpApiClient.ForApi<typeof CatalogApi>
>()("kira/CatalogClient") {
	static readonly layer = Layer.effect(CatalogClient, HttpApiClient.make(CatalogApi))
}
