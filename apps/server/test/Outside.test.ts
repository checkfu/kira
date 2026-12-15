import { assert, describe, it } from "@effect/vitest"
import { githubKey } from "@kira/board/GitHubKey"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { afterEach, vi } from "vitest"
import { bytesAt } from "../src/FromWeb.ts"
import { githubApi } from "../src/GitHubApi.ts"
import { trackerApi } from "../src/TrackerApi.ts"

// What goes with a request to a host that is not ours, and when one is sent again.

afterEach(() => {
	vi.unstubAllGlobals()
})

/** A host that gives each request the next answer, the last for every one after it. */
const host = (...answers: ReadonlyArray<() => Promise<Response>>) => {
	const sent: Array<{ headers: ReadonlyArray<string>; redirect: string | undefined }> = []
	vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
		const answer = answers[Math.min(sent.length, answers.length - 1)]
		sent.push({
			headers: [...new Request(input, init).headers.keys()],
			redirect: init?.redirect,
		})
		return answer?.() ?? Promise.reject(new TypeError("no answer"))
	})
	return sent
}
const lost = () => Promise.reject(new TypeError("connection lost"))
const found = () => Promise.resolve(Response.json({ full_name: "acme/app", private: false }))
const broken = () => Promise.resolve(new Response("{}", { status: 502 }))
const nobody = () =>
	Promise.resolve(
		Response.json({ data: { users: { nodes: [], pageInfo: { hasNextPage: false } } } }),
	)

const github = () => githubApi(githubKey(["acme/app"], ""))?.teams ?? Effect.die("no source")
const tracker = () =>
	trackerApi(new URL("https://tracker.example.com/graphql"))("fake-key")?.people ??
	Effect.die("no source")

/** Asks inside a span of ours: one request, with no word of that span, that follows no redirect. */
const sentBare = <A, E>(ask: Effect.Effect<A, E>, answer: () => Promise<Response>) =>
	Effect.gen(function* () {
		const sent = host(answer)
		yield* Effect.withSpan(ask, "a call")
		assert.strictEqual(sent.length, 1)
		assert.strictEqual(sent[0]?.redirect, "manual")
		assert.notInclude(sent[0]?.headers ?? [], "traceparent")
		assert.notInclude(sent[0]?.headers ?? [], "b3")
	})

describe("a request to a host that is not ours", () => {
	it.effect("carries none of our trace, and follows no redirect", () =>
		Effect.gen(function* () {
			yield* sentBare(bytesAt("https://pics.example.com/cat.png"), found)
			yield* sentBare(github(), found)
			yield* sentBare(tracker(), nobody)
		}),
	)

	it.effect("a read of the code host that got no answer is sent again, twice at most", () =>
		Effect.gen(function* () {
			const once = host(lost, found)
			const reading = yield* Effect.forkChild(github())
			yield* TestClock.adjust("5 seconds")
			assert.strictEqual((yield* Fiber.join(reading)).length, 1)
			assert.strictEqual(once.length, 2)

			const never = host(lost)
			const failing = yield* Effect.forkChild(Effect.flip(github()))
			yield* TestClock.adjust("5 seconds")
			assert.strictEqual((yield* Fiber.join(failing)).why, "GitHub couldn't be read.")
			assert.strictEqual(never.length, 3)
		}),
	)

	it.effect("an answer is kept, whatever it is, and a question that is a POST is sent once", () =>
		Effect.gen(function* () {
			const answered = host(broken)
			yield* Effect.flip(github())
			assert.strictEqual(answered.length, 1)

			const posted = host(lost)
			yield* Effect.flip(tracker())
			assert.strictEqual(posted.length, 1)
		}),
	)
})
