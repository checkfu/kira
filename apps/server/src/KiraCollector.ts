import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { makeVersionSieve, seenOf, versionsOf } from "./Collected.ts"
import { KiraServer } from "./Server.ts"

/**
 * Kira's collector: a Tail Worker. A team's Worker names it among its own tail consumers, in its
 * own config, through a change like any other; Kira never alters that Worker. Cloudflare hands it
 * each finished call's trace, and it passes the calls that threw or ended badly to the server,
 * whose workspace groups them. It binds no Durable Object of its own. It has no public address and answers every request Not Found: it takes
 * errors only from traces.
 */
export default class KiraCollector extends Cloudflare.Worker<KiraCollector>()(
	"KiraCollector",
	{
		main: import.meta.url,
		workersDev: false,
	},
	Effect.gen(function* () {
		// the server, over a service binding: the workspace lives there, and only there
		const server = yield* Cloudflare.Workers.bindWorker(KiraServer)
		const host = yield* Cloudflare.Worker
		// what this isolate already handed over of versions, so a sighting is sent once in a while
		const sieve = makeVersionSieve()
		yield* host.listen((event: unknown) => {
			if (
				typeof event !== "object" ||
				event === null ||
				!("type" in event) ||
				event.type !== "tail"
			) {
				return undefined
			}
			const traces = "input" in event ? event.input : []
			return Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				const versions = sieve(versionsOf(traces, now), now)
				if (versions.length > 0) {
					yield* server.deploysSeen(versions)
				}
				const seen = seenOf(traces, now)
				if (seen.length > 0) {
					yield* server.errorsSeen(seen)
				}
			}).pipe(Effect.ignoreCause)
		})
		return {
			fetch: Effect.succeed(HttpServerResponse.text("Not Found", { status: 404 })),
		}
	}),
) {}
