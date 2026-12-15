import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { COMPATIBILITY_DATE } from "./CompatibilityDate.ts"
import { makeVersionSieve, seenOf, versionsOf } from "./Collected.ts"
import { recovering } from "./Recover.ts"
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
		compatibility: { date: COMPATIBILITY_DATE },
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
				// each hand-over on its own, and said when it fails: versions that could not be handed
				// over must not keep the errors from being, and a collector gone quiet must be findable
				if (versions.length > 0) {
					yield* server
						.deploysSeen(versions)
						.pipe(
							recovering("collector: versions seen could not be handed to the server", undefined),
						)
				}
				const seen = seenOf(traces, now)
				if (seen.length > 0) {
					yield* server
						.errorsSeen(seen)
						.pipe(recovering("collector: errors seen could not be handed to the server", undefined))
				}
			}).pipe(recovering("collector: a batch of traces could not be read", undefined))
		})
		return {
			fetch: Effect.succeed(HttpServerResponse.text("Not Found", { status: 404 })),
		}
	}),
) {}
