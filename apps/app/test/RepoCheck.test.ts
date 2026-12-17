import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { afterEach, assert, describe, it, vi } from "vitest"
import { seenOf } from "../src/RepoCheck.ts"

// SEEN on live after the check shipped: the browser refused the call at its preflight
// (HeaderDisallowedByPreflightResponse), because Effect's HTTP client had added its tracing headers,
// the check read that as "could not ask", and every typo'd repository was made anyway.
describe("asking GitHub whether a repository can be seen", () => {
	afterEach(() => vi.unstubAllGlobals())

	/** What reached the wire: the address and the names of the headers, with a span active as in the app. */
	const asked = (status: number) => {
		const wire: Array<{ readonly url: string; readonly headers: ReadonlyArray<string> }> = []
		vi.stubGlobal("fetch", (given: string | URL | Request, init?: RequestInit) => {
			const request = typeof given === "string" || given instanceof URL ? undefined : given
			const headers = new Headers(request?.headers ?? init?.headers)
			wire.push({
				url: typeof given === "string" ? given : "url" in given ? given.url : given.href,
				headers: [...headers.keys()],
			})
			return Promise.resolve(new Response("{}", { status }))
		})
		return {
			wire,
			seen: (repo: string) =>
				Effect.runPromise(
					seenOf(repo).pipe(
						Effect.withSpan("a-command-of-the-app"),
						Effect.provide(Layer.mergeAll(FetchHttpClient.layer)),
					),
				),
		}
	}

	it("sends no tracing header, which a browser would preflight and GitHub would refuse", async () => {
		const given = asked(200)
		assert.strictEqual(await given.seen("https://github.com/acme/web"), "Seen")
		assert.deepStrictEqual(
			given.wire.map((each) => each.url),
			["https://api.github.com/repos/acme/web"],
		)
		const names = given.wire.flatMap((each) => each.headers)
		for (const name of names) {
			assert.notMatch(name, /^(traceparent|b3|x-b3-.*|tracestate)$/u)
		}
	})

	it("says a repository GitHub answers 404 for is not seen, and any other answer is unknown", async () => {
		assert.strictEqual(await asked(404).seen("https://github.com/acme/nope"), "NotSeen")
		assert.strictEqual(await asked(403).seen("https://github.com/acme/web"), "Unknown")
		assert.strictEqual(await asked(200).seen("https://example.com/acme/web"), "Unknown")
	})
})
