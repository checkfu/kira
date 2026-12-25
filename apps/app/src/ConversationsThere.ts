import { MachineConversations } from "@kira/board/MachineConversations"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Query } from "effect/ui"
import { readFrom, Unread } from "./CodeRun.ts"

/**
 * The conversations the reader had with an agent on a machine of theirs, in the folder it keeps for a
 * project: read from it now, which starts the agent there to ask it.
 */
export class ConversationsThere extends Query.Service<ConversationsThere>()(
	"kira/ConversationsThere",
	{
		args: { machine: Schema.String, project: Schema.String, agent: Schema.String },
		success: MachineConversations,
		/** the server's words for why not */
		error: Unread,
		staleTime: "30 seconds",
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ machine, project, agent }) =>
					readFrom(
						http,
						HttpClientRequest.get(`/api/code/machines/${machine}/conversations`).pipe(
							HttpClientRequest.setUrlParam("project", project),
							HttpClientRequest.setUrlParam("agent", agent),
						),
						MachineConversations,
					),
		),
	)
}
