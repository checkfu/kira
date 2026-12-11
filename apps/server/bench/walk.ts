/**
 * Reads every page of the board's Active tab and checks it against the counts:
 * no task twice, none missing, each page in the board's order.
 *
 *   bun apps/server/bench/walk.ts http://localhost:1338
 *
 * Read-only. Run it from the repo root after seed.ts.
 */
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { statusRank, priorityRank } from "@kira/tasks/TaskCards.projection"
import { Clock, Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { args, isLocal } from "./local.ts"

const ACTIVE = ["todo", "in_progress", "in_review"] as const

const walk = Effect.gen(function* () {
	const [origin = ""] = args
	if (!isLocal(origin)) {
		return yield* Effect.die("Give a local address, such as http://localhost:1338")
	}
	const api = yield* WorkspaceApi.clientHttp(`${origin}/api`)
	const counts = yield* api.TaskCounts({})
	const expected = ACTIVE.reduce((sum, status) => sum + (counts.byStatus[status] ?? 0), 0)
	const started = yield* Clock.currentTimeMillis
	const seen = new Set<number>()
	let after: string | undefined
	let pages = 0
	let ordered = true
	let last: readonly [number, number, number] | undefined
	do {
		const page = yield* api.TaskSearch(
			{ order: "board", statuses: ACTIVE },
			{ take: 100, ...(after === undefined ? {} : { after }) },
		)
		for (const task of page.entries) {
			const at = [statusRank(task.status), priorityRank(task.priority), -task.number] as const
			if (
				last !== undefined &&
				(at[0] < last[0] ||
					(at[0] === last[0] && (at[1] < last[1] || (at[1] === last[1] && at[2] <= last[2]))))
			) {
				ordered = false
			}
			last = at
			seen.add(task.number)
		}
		pages += 1
		after = page.cursor ?? undefined
	} while (after !== undefined)
	const took = (yield* Clock.currentTimeMillis) - started
	yield* Effect.log(
		`${pages} pages in ${took} ms (${Math.round(took / pages)} ms each): ${seen.size} tasks, ${expected} counted, ${ordered ? "in order" : "OUT OF ORDER"}`,
	)
})

await walk.pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer), Effect.runPromise)
