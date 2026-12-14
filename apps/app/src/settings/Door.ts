import { Query } from "effect/ui"
import { Effect, Schedule, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

/** What a screen says where the door's address could not be read. */
export const DOOR_UNREAD = "Couldn't read this workspace's address. Reload the page to try again."

/**
 * Where bots connect: the door's MCP endpoint, or null where the app can't tell (local dev).
 *
 * A read that failed is a failure, not "can't tell": answered as null it was kept for the hour
 * and three screens gave a deployed workspace the local-development words in place of its
 * address. It is tried three times first, since one dropped request is the usual cause.
 */
export class GetDoor extends Query.Service<GetDoor>()("kira/GetDoor", {
	success: Schema.Struct({ url: Schema.NullOr(Schema.String) }),
	error: Schema.Literal("unread"),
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
					Effect.retry({ times: 2, schedule: Schedule.exponential("300 millis") }),
					Effect.mapError(() => "unread" as const),
				)
		}),
	)
}
