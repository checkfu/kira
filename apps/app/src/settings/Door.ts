import { Query } from "effect/ui"
import { Effect, Schedule, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { doorLabels } from "./locale/en/door.ts"

/** What any screen says of the door's address, and of not having it: `sayDoor(h, "settings.door.unread")`. */
export const { t: sayDoor } = wordsOf(doorLabels)

/** Where outside senders reach kira: the door's address, and the address automations are sent email at. */
const DoorTold = Schema.Struct({
	url: Schema.NullOr(Schema.String),
	/** absent when this workspace takes no email */
	mail: Schema.optionalKey(Schema.String),
	/** whether this kira is a run on this machine (its worker is served from localhost): absent on an older worker */
	local: Schema.optionalKey(Schema.Boolean),
})

/**
 * Where bots connect: the door's MCP endpoint, or null where the app can't tell (local dev).
 *
 * A read that failed is a failure, not "can't tell": answered as null it was kept for the hour
 * and three screens gave a deployed workspace the local-development words in place of its
 * address. It is tried three times first, since one dropped request is the usual cause.
 */
export class GetDoor extends Query.Service<GetDoor>()("kira/GetDoor", {
	success: DoorTold,
	error: Schema.Literal("unread"),
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			return () =>
				http.get("/api/door").pipe(
					Effect.flatMap(HttpClientResponse.schemaBodyJson(DoorTold)),
					Effect.retry({ times: 2, schedule: Schedule.exponential("300 millis") }),
					Effect.mapError(() => "unread" as const),
				)
		}),
	)
}
