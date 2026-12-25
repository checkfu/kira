import { BotSecretApi } from "@kira/wire/BotSecretApi"
import { ProjectApi } from "@kira/wire/ProjectApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's client for what kira's server declares about a project's repository access and secrets
 * (`ProjectApi`): the queries made from its endpoints call through it, over the app's own HTTP client.
 */
export class ProjectClient extends Context.Service<
	ProjectClient,
	HttpApiClient.ForApi<typeof ProjectApi>
>()("kira/ProjectClient") {
	static readonly layer = Layer.effect(ProjectClient, HttpApiClient.make(ProjectApi))
}

/** The same, for a bot's own secrets (`BotSecretApi`). */
export class BotSecretClient extends Context.Service<
	BotSecretClient,
	HttpApiClient.ForApi<typeof BotSecretApi>
>()("kira/BotSecretClient") {
	static readonly layer = Layer.effect(BotSecretClient, HttpApiClient.make(BotSecretApi))
}
