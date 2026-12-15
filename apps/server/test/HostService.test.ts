import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { routeOf } from "../src/Checkfu.ts"
import { Host } from "../src/Services.ts"

// KIR-616: the agents' host as a service, a partial one in a test, and a span of each call named by its route.
describe("the agents' host as a service", () => {
	it.effect(
		"is given in part to a test, which reads its members as the plain Effects they are",
		() =>
			Effect.gen(function* () {
				const host = yield* Host
				assert.deepStrictEqual(yield* host.models, ["first"])
				// a member the test did not give fails loudly when it is used
				const flipped = yield* Effect.exit(host.vaults)
				assert.strictEqual(flipped._tag, "Failure")
			}).pipe(Effect.provide(Layer.mock(Host)({ models: Effect.succeed(["first"]) }))),
	)

	it("names a call's span by its route: ids are :id, so one route is one name", () => {
		assert.strictEqual(
			routeOf("http://host/v1/sessions/sesn_01abcDEF123/events"),
			"/v1/sessions/:id/events",
		)
		assert.strictEqual(
			routeOf("http://host/v1/vaults/vlt_0123456789/credentials/cred_abcdefgh"),
			"/v1/vaults/:id/credentials/:id",
		)
		assert.strictEqual(routeOf("http://host/v1/models?harness=pi"), "/v1/models")
		assert.strictEqual(routeOf("/v1/webhooks"), "/v1/webhooks")
	})
})
