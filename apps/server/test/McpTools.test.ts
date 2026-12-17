import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import { askTools, listTools } from "../src/McpTools.ts"

// A server that needs no key is asked for its tools by kira, the way an MCP client asks: hello, then the
// list. What it answers is only names, read as data; one that won't say is none.

const SERVER = "https://docs.example.com/mcp"

const serving = (options: {
	readonly stream?: boolean
	readonly pages?: ReadonlyArray<ReadonlyArray<string>>
	readonly refuse?: boolean
}) => {
	const seen: Array<{ readonly method: string; readonly session: string | null }> = []
	const web = HttpClient.make((request) =>
		Effect.sync(() => {
			const body = JSON.parse(
				request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "{}",
			)
			seen.push({ method: body.method, session: request.headers["mcp-session-id"] ?? null })
			const reply = (status: number, said: unknown, headers: Record<string, string> = {}) => {
				const text = JSON.stringify(said)
				return HttpClientResponse.fromWeb(
					request,
					new Response(options.stream === true ? `event: message\ndata: ${text}\n\n` : text, {
						status,
						headers,
					}),
				)
			}
			if (options.refuse === true) {
				return reply(401, { error: "key" })
			}
			if (body.method === "initialize") {
				return reply(200, { jsonrpc: "2.0", id: 1, result: {} }, { "mcp-session-id": "s1" })
			}
			if (body.method === "notifications/initialized") {
				return HttpClientResponse.fromWeb(request, new Response(null, { status: 202 }))
			}
			const page = body.params?.cursor === undefined ? 0 : Number(body.params.cursor)
			const names = options.pages?.[page] ?? []
			return reply(200, {
				jsonrpc: "2.0",
				id: body.id,
				result: {
					tools: names.map((name) => ({ name, description: "ignored" })),
					...(page + 1 < (options.pages?.length ?? 0) ? { nextCursor: String(page + 1) } : {}),
				},
			})
		}),
	)
	return { web, seen }
}

describe("asking a server for its tools, with no key", () => {
	it.effect(
		"says hello, then lists the names it gives, across pages, as plain JSON or a stream",
		() =>
			Effect.gen(function* () {
				for (const stream of [false, true]) {
					const { web, seen } = serving({ stream, pages: [["search", "fetch"], ["list"]] })
					assert.deepStrictEqual(yield* askTools(web, SERVER), ["search", "fetch", "list"])
					// the session the server gave is the one every later call carries
					assert.deepStrictEqual(
						seen.map((each) => [each.method, each.session]),
						[
							["initialize", null],
							["notifications/initialized", "s1"],
							["tools/list", "s1"],
							["tools/list", "s1"],
						],
					)
				}
			}),
	)

	it.effect("says a server asked for a key apart from one that could not be reached", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* listTools(serving({ refuse: true }).web, SERVER), "key")
			// asked for names alone, it is none for both
			assert.isUndefined(yield* askTools(serving({ refuse: true }).web, SERVER))
			// an address that is not a public https one is not asked, and not taken for wanting a key
			assert.isUndefined(
				yield* listTools(serving({ pages: [["a"]] }).web, "http://docs.example.com/mcp"),
			)
		}),
	)

	it.effect(
		"is none for a server that wants a key, and for an address that is not a public https one",
		() =>
			Effect.gen(function* () {
				const { web, seen } = serving({ refuse: true })
				assert.isUndefined(yield* askTools(web, SERVER))
				const open = serving({ pages: [["a"]] })
				for (const address of [
					"http://docs.example.com/mcp",
					"https://localhost/mcp",
					"https://10.0.0.5/mcp",
					"https://user:pass@docs.example.com/mcp",
				]) {
					assert.isUndefined(yield* askTools(open.web, address))
				}
				// none of those was asked
				assert.deepStrictEqual(open.seen, [])
				assert.strictEqual(seen.length, 1)
			}),
	)
})
