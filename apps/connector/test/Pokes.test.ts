import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { fakePictures, setUpWith } from "./fakeBridge.ts"

describe("being told the board has something new", () => {
	it.live("reads the sessions once more for all that was said during a read", () =>
		Effect.gen(function* () {
			const gate = yield* Deferred.make<void>()
			let held = false
			let reads = 0
			const pictures = fakePictures()
			const { bridge } = yield* setUpWith({
				pictures: {
					...pictures,
					// each read of the sessions clears the pictures of those gone
					clearBut: () =>
						Effect.suspend(() => {
							reads += 1
							return held ? Deferred.await(gate) : Effect.void
						}),
				},
			})
			const toMachine = yield* Queue.unbounded<string | Uint8Array>()
			yield* Effect.forkScoped(
				bridge.over({ incoming: Stream.fromQueue(toMachine), send: () => Effect.void }),
			)
			// the read a line begins with
			yield* Effect.sleep("100 millis")
			held = true
			reads = 0
			yield* Queue.offer(toMachine, '{"_tag":"poke"}')
			yield* Effect.sleep("50 millis")
			for (let more = 0; more < 10; more += 1) {
				yield* Queue.offer(toMachine, '{"_tag":"poke"}')
			}
			yield* Effect.sleep("50 millis")
			assert.strictEqual(reads, 1)
			yield* Deferred.succeed(gate, undefined)
			yield* Effect.sleep("200 millis")
			assert.strictEqual(reads, 2)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
