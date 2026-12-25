import { makeBoard } from "@kira/board/Board"
import { actorOf } from "@kira/board/Bots"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Redacted from "effect/Redacted"
import { makePictureMaking } from "../src/PictureMaking.ts"
import { makeSealing } from "../src/Sealing.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// What is asked of the image service for a picture, and what comes of each answer it can give.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const KEY = "sk-made-up-0123456789"
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])

const answerOf = (bytes: Uint8Array, usage?: Record<string, unknown>) =>
	Response.json({ data: [{ b64_json: Base64.encode(bytes) }], ...(usage && { usage }) })

const setUp = Effect.fnUntraced(function* (says: () => Response, keeps = true) {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "run_1", 5)
	board.hosted.edit(MAX, { pictures: true }, person(ADA, 5))
	const sealing = makeSealing(board, Redacted.make("ab".repeat(32)))
	if (sealing === undefined) {
		return yield* Effect.die("nothing to seal the key with")
	}
	yield* sealing.keep("picture_key", JSON.stringify({ value: KEY, by: "Ada", at: 6 }))
	const kept = new Map<string, Uint8Array>()
	const sent: Array<{
		readonly url: string
		readonly key: string | null
		readonly redirect: string | undefined
		readonly body: unknown
	}> = []
	const making = makePictureMaking(
		board,
		sealing,
		(key, bytes) =>
			Effect.sync(() => {
				if (keeps) {
					kept.set(key, bytes)
				}
				return keeps
			}),
		(work) =>
			Effect.provideService(work, FetchHttpClient.Fetch, (async (
				input: URL | string | Request,
				init?: RequestInit,
			) => {
				const request = new Request(input, init)
				sent.push({
					url: request.url,
					key: request.headers.get("authorization"),
					redirect: init?.redirect,
					body: await request.json(),
				})
				return says()
			}) satisfies typeof fetch),
		Effect.void,
	)
	const { id } = board.pictures.ask(
		"k",
		{ name: "Harbour.png", prompt: "A harbour", shape: "wide", quality: "low" },
		actorOf(ADA, MAX, "mcp", 7),
	)
	return { board, making, kept, sent, id }
})

describe("making a picture", () => {
	it.effect("asks once with the workspace's key, keeps what comes and counts its price", () =>
		Effect.gen(function* () {
			const { board, making, kept, sent, id } = yield* setUp(() =>
				answerOf(PNG, {
					input_tokens: 12,
					output_tokens: 1000,
					input_tokens_details: { text_tokens: 12, image_tokens: 0 },
				}),
			)
			const said = yield* making.said(id)
			assert.include(said, `Made "Harbour.png" for $0.03`)
			// asked again, it says the same and pays nothing more
			assert.strictEqual(yield* making.said(id), said)
			assert.deepStrictEqual(sent, [
				{
					url: "https://api.openai.com/v1/images/generations",
					key: `Bearer ${KEY}`,
					redirect: "manual",
					body: {
						model: board.pictures.get(id)?.model,
						prompt: "A harbour",
						n: 1,
						size: "1536x1024",
						quality: "low",
						output_format: "png",
					},
				},
			])
			assert.strictEqual(board.pictures.get(id)?.micros, 12 * 5 + 1000 * 30)
			const { blob } = board.pictures.bytesOf(CHAT, id) ?? { blob: "" }
			assert.deepStrictEqual(kept.get(blob), PNG)
		}),
	)

	it.effect("spends nothing where the service refuses, and says why without the key", () =>
		Effect.gen(function* () {
			for (const [status, words] of [
				[400, "said: Not that."],
				[401, "refused the workspace's key"],
				[429, "takes no more for now"],
			] as const) {
				const { board, making, id } = yield* setUp(() =>
					Response.json({ error: { message: "Not that." } }, { status }),
				)
				const said = yield* making.said(id)
				assert.include(said, words)
				assert.notInclude(said, KEY)
				assert.include(board.pictures.get(id), { state: "refused", micros: 0 })
			}
		}),
	)

	it.effect("counts the most it can cost where what came of it is not known", () =>
		Effect.gen(function* () {
			for (const [says, keeps] of [
				[() => new Response("", { status: 503 }), true],
				// sent elsewhere, it goes nowhere: the key is for the service alone
				[
					() =>
						new Response(null, { status: 307, headers: { location: "https://elsewhere.test/" } }),
					true,
				],
				[() => new Response("cut off"), true],
				[() => answerOf(new Uint8Array([1, 2, 3])), true],
				[() => answerOf(PNG), false],
			] as const) {
				const { board, making, sent, id } = yield* setUp(says, keeps)
				const most = board.pictures.get(id)?.micros
				yield* making.said(id)
				yield* making.tend
				assert.include(board.pictures.get(id), { state: "unsure", micros: most })
				assert.deepStrictEqual(board.pictures.of(CHAT), [])
				assert.strictEqual(sent.length, 1)
			}
		}),
	)
})
