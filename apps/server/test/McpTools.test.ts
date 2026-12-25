import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Redacted from "effect/Redacted"
import { TestClock } from "effect/testing"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import { askTools, listTools } from "../src/McpTools.ts"

// A server that needs no key is asked for its tools by kira, the way an MCP client asks: hello, then the
// list. What it answers is only names, read as data; one that won't say is none.

const SERVER = "https://docs.example.com/mcp"

const serving = (options: {
	readonly stream?: boolean
	readonly list?: (signal: AbortSignal) => Response
	readonly pages?: ReadonlyArray<ReadonlyArray<string>>
	readonly refuse?: boolean
}) => {
	const seen: Array<{
		readonly method: string
		readonly session: string | null
		readonly signedIn: string | null
	}> = []
	const web = HttpClient.make((request, _url, signal) =>
		Effect.sync(() => {
			const body = JSON.parse(
				request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "{}",
			)
			seen.push({
				method: body.method,
				session: request.headers["mcp-session-id"] ?? null,
				signedIn: request.headers["x-api-key"] ?? null,
			})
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
			if (options.list !== undefined) {
				return HttpClientResponse.fromWeb(request, options.list(signal))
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

describe("asking a server for its tools, with the key it was given", () => {
	it.effect("sends it in its header with every call, and with none where none is given", () =>
		Effect.gen(function* () {
			const { web, seen } = serving({ pages: [["search"]] })
			const listed = yield* listTools(web, SERVER, {
				header: "X-Api-Key",
				value: Redacted.make("key-of-ada"),
			})
			assert.deepStrictEqual(
				listed === undefined || listed === "key" || "refused" in listed
					? listed
					: listed.map(({ name }) => name),
				["search"],
			)
			assert.deepStrictEqual([...new Set(seen.map((each) => each.signedIn))], ["key-of-ada"])
			assert.strictEqual(seen.length, 3)
			seen.length = 0
			yield* listTools(web, SERVER)
			assert.deepStrictEqual([...new Set(seen.map((each) => each.signedIn))], [null])
		}),
	)
})

describe("asking a server for its tools, with no key", () => {
	it.effect("takes only the requested reply and releases an open event stream", () =>
		Effect.gen(function* () {
			const signals: Array<AbortSignal> = []
			const { web } = serving({
				list: (signal) => {
					signals.push(signal)
					const bytes = new TextEncoder().encode(
						[
							": comment",
							'data: {"jsonrpc":"2.0","method":"notifications/message"}',
							"",
							'data: {"jsonrpc":"2.0","id":8,"result":{"tools":[{"name":"other"}]}}',
							"",
							'data: {"jsonrpc":"2.0","id":2,',
							'data: "result":{"tools":[{"name":"wanted","description":"café"}]}}',
							"",
							"",
						].join("\r\n"),
					)
					const split = bytes.indexOf(195) + 1
					return new Response(
						new ReadableStream({
							start(controller) {
								controller.enqueue(bytes.slice(0, split))
								controller.enqueue(bytes.slice(split))
							},
						}),
						{ headers: { "content-type": "text/event-stream" } },
					)
				},
			})
			const tools = yield* listTools(web, SERVER)
			assert.deepStrictEqual(tools, [
				{ name: "wanted", description: "café", readOnly: false, inputSchema: {} },
			])
			assert.isTrue(signals[0]?.aborted)
		}),
	)
	it.effect("times out and releases an open stream without a matching reply", () =>
		Effect.gen(function* () {
			const signals: Array<AbortSignal> = []
			const { web } = serving({
				list: (signal) => {
					signals.push(signal)
					return new Response(new ReadableStream())
				},
			})
			const reading = yield* Effect.forkChild(askTools(web, SERVER))
			yield* TestClock.adjust("11 seconds")
			assert.isUndefined(yield* Fiber.join(reading))
			assert.isTrue(signals[0]?.aborted)
		}),
	)

	it.effect("ignores wrong ids, matching errors and oversized answers", () =>
		Effect.gen(function* () {
			const valid = '{"jsonrpc":"2.0","id":2,"result":{"tools":[]}}'
			for (const text of [
				valid.replace('"id":2', '"id":8'),
				'data: {"jsonrpc":"2.0","id":2,"error":{"code":-1,"message":"no"}}\n\ndata: ' +
					valid +
					"\n\n",
				" ".repeat(256 * 1024) + valid,
				`:${"é".repeat(128 * 1024)}\n\ndata: ${valid}\n\n`,
				"not json",
			]) {
				assert.isUndefined(yield* askTools(serving({ list: () => new Response(text) }).web, SERVER))
			}
		}),
	)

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
