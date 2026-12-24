import { StartBranches } from "@kira/board/MachineArranging"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Query } from "effect/ui"
import { call } from "./CodeRun.ts"

/** The branches a session of a project can start from on one of the reader's own machines, read from it now. */
export class MachineBranches extends Query.Service<MachineBranches>()("kira/MachineBranches", {
	args: { machine: Schema.String, project: Schema.String },
	success: StartBranches,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ machine, project }) =>
					call(
						http,
						HttpClientRequest.get(`/api/code/machines/${machine}/branches`).pipe(
							HttpClientRequest.setUrlParam("project", project),
						),
						StartBranches,
					),
		),
	)
}
