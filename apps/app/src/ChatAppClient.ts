import { ChatAppApi, ProjectChatAppApi } from "@kira/wire/ChatAppApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/**
 * The app's clients for what kira's server declares about a member's link of the chat app, to a bot
 * (`ChatAppApi`) and to a project (`ProjectChatAppApi`): the queries made from their endpoints call
 * through them, over the app's own HTTP client.
 */
export class ChatAppClient extends Context.Service<
	ChatAppClient,
	HttpApiClient.ForApi<typeof ChatAppApi>
>()("kira/ChatAppClient") {
	static readonly layer = Layer.effect(ChatAppClient, HttpApiClient.make(ChatAppApi))
}

export class ProjectChatAppClient extends Context.Service<
	ProjectChatAppClient,
	HttpApiClient.ForApi<typeof ProjectChatAppApi>
>()("kira/ProjectChatAppClient") {
	static readonly layer = Layer.effect(ProjectChatAppClient, HttpApiClient.make(ProjectChatAppApi))
}
