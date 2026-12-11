import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { proveSlice } from "./Standing.ts"
import { story, Tasks, TasksApi } from "./Tasks.slice.ts"

it.effect(
	"Tasks keeps its rules on its slice",
	() =>
		Effect.gen(function* () {
			const { report, shortfalls } = yield* proveSlice(Tasks, {
				api: TasksApi,
				story,
				source: new URL("./Tasks.slice.ts", import.meta.url),
				lock: new URL("./Tasks.lock.json", import.meta.url),
				standing: new URL("./Tasks.standing.json", import.meta.url),
				// importing a task is one more way to take a number: every pair of commands still fits
				budget: 400_000,
			})
			expect(shortfalls).toEqual([])
			expect(report.undone).toEqual([])
			expect(report.explored.disagreements).toEqual([])
		}).pipe(Effect.provide(NodeServices.layer)),
	600_000,
)
