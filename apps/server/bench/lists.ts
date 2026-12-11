/**
 * Times what the screens ask a stage for: counts, pages of the board, a search.
 *
 *   bun apps/server/bench/lists.ts http://localhost:1338
 *
 * Read-only. Run it from the repo root after seed.ts.
 */
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { Clock, Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { args, isLocal } from "./local.ts"

const timed = <A, E, R>(label: string, effect: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const started = yield* Clock.currentTimeMillis
		const value = yield* effect
		yield* Effect.log(`${label}: ${(yield* Clock.currentTimeMillis) - started} ms`)
		return value
	})

const lists = Effect.gen(function* () {
	const [origin = ""] = args
	if (!isLocal(origin)) {
		return yield* Effect.die("Give a local address, such as http://localhost:1338")
	}
	const api = yield* WorkspaceApi.clientHttp(`${origin}/api`)
	// Once unmeasured: the first call builds the tables' handles.
	yield* api.IssueCounts({})
	const counts = yield* timed("counts", api.IssueCounts({}))
	const total = Object.values(counts.byStatus).reduce((sum: number, n) => sum + (n ?? 0), 0)
	yield* Effect.log(`${total} issues`)
	const first = yield* timed("board, page 1", api.IssueSearch({ order: "board" }, { take: 100 }))
	if (first.cursor !== null) {
		yield* timed(
			"board, page 2",
			api.IssueSearch({ order: "board" }, { take: 100, after: first.cursor }),
		)
	}
	yield* timed("newest, page 1", api.IssueSearch({}, { take: 100 }))
	yield* timed("search by words", api.IssueSearch({ text: "bench 1231" }, { take: 20 }))
	yield* timed("search by key", api.IssueSearch({ text: "KIR-125" }, { take: 20 }))
	yield* timed("projects with progress", api.IssueProjectSearch({}, { take: 50 }))
})

await lists.pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer), Effect.runPromise)
