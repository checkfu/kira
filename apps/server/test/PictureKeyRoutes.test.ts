import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { PICTURE_MODEL } from "@kira/board/Pictures"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { makePictureKeyRoutes } from "../src/PictureKeyRoutes.ts"
import { makeSealing } from "../src/Sealing.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// The key that pays for pictures: tried before it is kept, sealed where it rests, and in no answer.

const ADA = "ada@example.com"
const EVE = "eve@example.com"
const KEY = "sk-made-up-0123456789"
const PATH = "/api/pictures/key"

/** `says`: the status the image service answers a tried key with, or that it can't be reached. */
const setUp = (says: () => number | "down" = () => 200, deployment = "ab".repeat(32)) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const tried: Array<{
		readonly url: string
		readonly key: string | null
		readonly redirect: string | undefined
	}> = []
	const routes = builtOf(makePictureKeyRoutes(board, makeSealing(board, Redacted.make(deployment))))
	const ask = (method: "GET" | "PUT" | "DELETE", value?: string, who: string | null = ADA) =>
		Effect.gen(function* () {
			const answer = yield* answeredBy(
				routes,
				new Request(`http://kira${PATH}`, {
					method,
					headers: {
						"content-type": "application/json",
						...(who === null ? {} : { [ACTOR_HEADER]: who }),
					},
					...(value === undefined ? {} : { body: JSON.stringify({ value }) }),
				}),
			)
			const response = HttpServerResponse.toWeb(Option.getOrThrow(answer))
			return { status: response.status, said: yield* Effect.promise(() => response.text()) }
		}).pipe(
			Effect.provideService(FetchHttpClient.Fetch, (async (
				input: URL | string | Request,
				init?: RequestInit,
			) => {
				const asked = new Request(input, init)
				tried.push({
					url: asked.url,
					key: asked.headers.get("authorization"),
					redirect: init?.redirect,
				})
				const status = says()
				if (status === "down") {
					throw new TypeError("fetch failed")
				}
				return new Response("{}", { status })
			}) satisfies typeof fetch),
		)
	return { board, ask, tried }
}

describe("the key that pays for pictures", () => {
	it.effect("is tried, then kept sealed, and no answer holds it", () =>
		Effect.gen(function* () {
			const { board, ask, tried } = setUp()
			assert.deepStrictEqual(JSON.parse((yield* ask("GET")).said), { canKeep: true, key: null })
			assert.isBelow((yield* ask("PUT", KEY)).status, 300)
			assert.deepStrictEqual(tried, [
				{
					url: `https://api.openai.com/v1/models/${PICTURE_MODEL}`,
					key: `Bearer ${KEY}`,
					redirect: "manual",
				},
			])
			const read = yield* ask("GET")
			assert.strictEqual(JSON.parse(read.said).key.by, "Ada")
			assert.notInclude(read.said, KEY)
			assert.isString(board.sealed.read("picture_key"))
			assert.notInclude(board.sealed.read("picture_key") ?? "", KEY)
			assert.isBelow((yield* ask("DELETE")).status, 300)
			assert.isUndefined(board.sealed.read("picture_key"))
			assert.isNull(JSON.parse((yield* ask("GET")).said).key)
		}),
	)

	it.effect("leaves the one before where a new one is refused, or can't be tried", () =>
		Effect.gen(function* () {
			let says: number | "down" = 200
			const { board, ask } = setUp(() => says)
			yield* ask("PUT", KEY)
			const before = board.sealed.read("picture_key")
			for (const [status, answered] of [
				[302, 502],
				[400, 502],
				[401, 400],
				[403, 400],
				[404, 400],
				[503, 502],
				["down", 502],
			] as const) {
				says = status
				const refused = yield* ask("PUT", `${KEY}-next`)
				assert.strictEqual(refused.status, answered)
				assert.notInclude(refused.said, KEY)
				assert.strictEqual(board.sealed.read("picture_key"), before)
			}
		}),
	)

	it.effect("is nobody's to read or give but a member's", () =>
		Effect.gen(function* () {
			const { board, ask, tried } = setUp()
			for (const who of [null, EVE]) {
				assert.isAtLeast((yield* ask("GET", undefined, who)).status, 400)
				assert.isAtLeast((yield* ask("PUT", KEY, who)).status, 400)
				assert.isAtLeast((yield* ask("DELETE", undefined, who)).status, 400)
			}
			assert.deepStrictEqual(tried, [])
			assert.isUndefined(board.sealed.read("picture_key"))
		}),
	)
})
