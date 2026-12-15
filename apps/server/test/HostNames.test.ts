import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { makeCheckfu } from "../src/Checkfu.ts"

// The agent service does one thing once under a name of 128 characters at most, and refuses a
// longer one. A watch's run is named by the watch and what set it off, which is longer.

const MOST = 128

/** A service that keeps the names it took, and refuses one too long as it does. */
const host = () => {
	const names: Array<string> = []
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const name = request.headers["idempotency-key"] ?? ""
			const taken = name.length >= 1 && name.length <= MOST
			if (taken) {
				names.push(name)
			}
			return HttpClientResponse.fromWeb(request, Response.json({}, { status: taken ? 200 : 400 }))
		}),
	)
	return { names, client }
}

const id = (kind: string, digit: string) => `${kind}_${digit.repeat(32)}`
const runOf = (issue: string, at: number) =>
	`kira-run-watch-${id("watch", "a")}-${id("watch", "a")}:line:issue:${issue}:status:${at}`

describe("the name a thing is sent to the agent service under", () => {
	it.effect("is never longer than the service takes, and is the same for the same thing", () =>
		Effect.gen(function* () {
			const { names, client } = host()
			const checkfu = yield* makeCheckfu(
				{ url: "https://agents.test", key: Redacted.make("test") },
				Layer.succeed(HttpClient.HttpClient, client),
			)
			const say = (name: string) => checkfu.message("sesn_1", "Look at this", [], name)
			const first = runOf(id("issue", "1"), 1_797_000_000_000)
			const second = runOf(id("issue", "1"), 1_797_000_000_001)
			assert.isAbove(first.length, MOST)
			yield* say(first)
			yield* say(first)
			yield* say(second)
			yield* say("kira-waiting-1")
			assert.strictEqual(names.length, 4)
			assert.strictEqual(names[0], names[1])
			assert.notStrictEqual(names[0], names[2])
			assert.strictEqual(names[3], "kira-waiting-1")
		}),
	)
})
