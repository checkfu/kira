import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { tried } from "../tools/bots-try.ts"
import { startStandin } from "../tools/host-standin.ts"

describe("a story tried on an agent service", () => {
	it.live("has the model's calls answered by a door made here, and is judged by a second", () =>
		Effect.gen(function* () {
			const server = yield* Effect.acquireRelease(
				Effect.promise(() => startStandin(0)),
				(made) => Effect.sync(() => made.close()),
			)
			const address = server.address()
			assert(typeof address === "object" && address !== null)
			const came = yield* tried(
				{
					says: ['door: act {"command":"IssueFile","input":{"title":"Login fails"}}', "Thanks."],
					issues: 1,
					outcome: "The bot filed the login bug.",
				},
				{ url: `http://localhost:${address.port}`, key: "made-up", model: null },
			)
			const answered = came.lines.find((line) => line.startsWith("ANSWERED")) ?? ""
			assert.include(answered, "KIR-2")
			assert.include(came.lines.at(-2) ?? "", "You said: Thanks.")
			// the stand-in says neither yes nor no
			assert.strictEqual(came.verdict, "unclear")
			assert.strictEqual(came.micros, 1800)
		}).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
	)
})
