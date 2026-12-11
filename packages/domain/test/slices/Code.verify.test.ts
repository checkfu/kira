import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { proveSlice } from "./Standing.ts"
import { story, Code, CodeApi } from "./Code.slice.ts"

it.effect(
	"Code keeps its rules on its slice",
	() =>
		Effect.gen(function* () {
			const { report, shortfalls } = yield* proveSlice(Code, {
				api: CodeApi,
				story,
				source: new URL("./Code.slice.ts", import.meta.url),
				lock: new URL("./Code.lock.json", import.meta.url),
				standing: new URL("./Code.standing.json", import.meta.url),
			})
			expect(shortfalls).toEqual([])
			expect(report.undone).toEqual([])
			expect(report.explored.disagreements).toEqual([])
		}).pipe(Effect.provide(NodeServices.layer)),
	600_000,
)
