import { Query } from "effect/ui"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

/** Where agents connect: the door's MCP endpoint, or null where the app can't tell (local dev). */
export class GetDoor extends Query.Service<GetDoor>()("kira/GetDoor", {
	success: Schema.Struct({ url: Schema.NullOr(Schema.String) }),
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			return () =>
				http.get("/api/door").pipe(
					Effect.flatMap(
						HttpClientResponse.schemaBodyJson(Schema.Struct({ url: Schema.NullOr(Schema.String) })),
					),
					Effect.orElseSucceed(() => ({ url: null })),
				)
		}),
	)
}
