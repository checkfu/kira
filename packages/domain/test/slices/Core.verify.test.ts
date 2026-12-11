import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { proveSlice } from "./Standing.ts"
import { story, Core, CoreApi } from "./Core.slice.ts"

it.effect(
	"Core keeps its rules on its slice",
	() =>
		Effect.gen(function* () {
			const { report, shortfalls } = yield* proveSlice(Core, {
				api: CoreApi,
				story,
				source: new URL("./Core.slice.ts", import.meta.url),
				lock: new URL("./Core.lock.json", import.meta.url),
				standing: new URL("./Core.standing.json", import.meta.url),
			})
			expect(shortfalls).toEqual([])
			expect(report.undone).toEqual([])
			expect(report.explored.disagreements).toEqual([])
		}).pipe(Effect.provide(NodeServices.layer)),
	600_000,
)
