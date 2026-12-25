import { ChatAppApi } from "@kira/wire/ChatAppApi"
import { Effect, Schema } from "effect"
import { HttpApiClientError } from "effect/http-api"
import { AsyncResult } from "effect/reactivity"
import { Query, UiHttpApi } from "effect/ui"
import { ChatAppClient, ProjectChatAppClient } from "../ChatAppClient.ts"

const linkSchemas = UiHttpApi.schemas({ api: ChatAppApi, group: "chatApps", endpoint: "bot" })

/** The base path of a link is a bot's or a project's: the one it is, and its id. */
const whereOf = (where: string) => {
	const [, , kind, id] = where.split("/")
	return { kind: kind === "projects" ? "project" : "bot", id: id ?? "" } as const
}

/** A member's link of the chat app to a bot or a project, if they have one. */
export class ChatAppOf extends Query.Service<ChatAppOf>()("kira/ChatApp", {
	args: { where: Schema.String },
	success: linkSchemas.success,
	error: linkSchemas.error,
	staleTime: "1 minute",
	// how it stands is about to change: said as it does, on the page that is open
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && result.value.untold === true ? "5 seconds" : undefined,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const bots = yield* ChatAppClient
			const projects = yield* ProjectChatAppClient
			return ({ where }) => {
				const { kind, id } = whereOf(where)
				return HttpApiClientError.wrap(
					kind === "project"
						? projects.projectChatApp.project({ params: { id } })
						: bots.chatApps.bot({ params: { bot: id } }),
				)
			}
		}),
	)
}
