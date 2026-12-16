import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { NO_HOST } from "@kira/board/CodeSessions"
import { noHostAnswer } from "../src/NoHostRoutes.ts"

// A workspace with no agent service answers a call that needs one with the reason, not a 404 that a
// page reads as a server still being updated.

describe("a call of Code where there is no agent service", () => {
	it.effect("is refused as there being none, with what to set, and is no 404", () =>
		Effect.gen(function* () {
			const answer = noHostAnswer("/api/code/projects/project_1/cloud")
			if (answer === undefined) {
				return assert.fail("a call of Code was left to routes that are not there")
			}
			assert.strictEqual(answer.status, 503)
			const body = yield* Effect.promise(() => HttpServerResponse.toWeb(answer).json())
			assert.deepStrictEqual(body, { _tag: "CodeNoHost", error: NO_HOST })
		}),
	)

	it("leaves every other address to the routes that have it", () => {
		assert.strictEqual(noHostAnswer("/api/issues"), undefined)
		assert.strictEqual(noHostAnswer("/api/codex"), undefined)
	})
})
