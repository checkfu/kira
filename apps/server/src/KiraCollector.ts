import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { seenOf } from "./Collected.ts"
import { workspace } from "./Workspace.ts"

/**
 * Kira's collector: a Tail Worker. A team's Worker names it among its own tail consumers, in its
 * own config, through a change like any other; Kira never alters that Worker. Cloudflare hands it
 * each finished call's trace, and it passes the calls that threw or ended badly to the workspace,
 * which groups them. It has no public address and answers every request Not Found: it takes
 * errors only from traces.
 */
export default class KiraCollector extends Cloudflare.Worker<KiraCollector>()(
	"KiraCollector",
	{
		main: import.meta.url,
		workersDev: false,
	},
	Effect.gen(function* () {
		const board = yield* workspace
		const host = yield* Cloudflare.Worker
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
				const seen = seenOf(traces, yield* Clock.currentTimeMillis)
				if (seen.length > 0) {
					yield* board().errorsSeen(seen)
				}
			}).pipe(Effect.ignoreCause)
		})
		return {
			fetch: Effect.succeed(HttpServerResponse.text("Not Found", { status: 404 })),
		}
	}),
) {}
