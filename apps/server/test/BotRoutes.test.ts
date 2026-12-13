import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBotRoutes, PICTURE_BYTES_MOST, PICTURES_MOST } from "../src/BotRoutes.ts"
import type { Picture } from "../src/Checkfu.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const PATH = `/api/bots/chats/${CHAT}/messages`
/** A one-pixel PNG, in base64. */
const DOT =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"

/** Ada's bot Max with a chat whose run started, Ben a member too, and a host that keeps what it was sent. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 2),
		"https://door",
	)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "sesn_1", 5)
	const sent: Array<{ run: string; text: string; pictures: ReadonlyArray<Picture> }> = []
	const routes = makeBotRoutes(board, {
		follow: () => Stream.empty,
		message: (run, text, pictures = []) =>
			Effect.sync(() => void sent.push({ run, text, pictures })),
		interrupt: () => Effect.void,
		liveView: (run) =>
			Effect.succeed({ url: `https://live.example/${run}`, expiresAt: "2026-12-13T00:00:00Z" }),
	})
	/** The status a route answers a caller with, and what it said. */
	const answer = (who: string, path: string, body: unknown) =>
		Option.match(routes(path, "POST"), {
			onNone: () => Effect.succeed({ status: 0, body: "" }),
			onSome: (answered) =>
				Effect.flatMap(
					Effect.provideService(
						answered,
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}`, {
								method: "POST",
								headers: { [ACTOR_HEADER]: who },
								body: JSON.stringify(body),
							}),
						),
					),
					(response) =>
						Effect.promise(async () => ({
							status: response.status,
							body: await HttpServerResponse.toWeb(response).text(),
						})),
				),
		})
	const ask = (who: string, body: unknown) =>
		Option.match(routes(PATH, "POST"), {
			onNone: () => Effect.succeed(0),
			onSome: (answer) =>
				Effect.map(
					Effect.provideService(
						answer,
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${PATH}`, {
								method: "POST",
								headers: { [ACTOR_HEADER]: who },
								body: JSON.stringify(body),
							}),
						),
					),
					(response) => response.status,
				),
		})
	return { sent, ask, answer }
}

describe("a chat's messages", () => {
	it.effect("go to the bot's run with their pictures, its person's alone", () =>
		Effect.gen(function* () {
			const { sent, ask } = setUp()
			assert.strictEqual(yield* ask(ADA, { text: " What's this? " }), 204)
			assert.strictEqual(
				yield* ask(ADA, { text: "", pictures: [{ mediaType: "image/png", data: DOT }] }),
				204,
			)
			assert.deepStrictEqual(sent, [
				{ run: "sesn_1", text: "What's this?", pictures: [] },
				{ run: "sesn_1", text: "", pictures: [{ mediaType: "image/png", data: DOT }] },
			])
			// someone else's chat is not found
			assert.strictEqual(yield* ask(BEN, { text: "Hi" }), 404)
			assert.strictEqual(sent.length, 2)
		}),
	)

	it.effect(
		"are refused with nothing in them, too many or too big pictures, or ones of another kind",
		() =>
			Effect.gen(function* () {
				const { sent, ask } = setUp()
				const picture = { mediaType: "image/png", data: DOT }
				assert.strictEqual(yield* ask(ADA, { text: "  " }), 400)
				assert.strictEqual(
					yield* ask(ADA, {
						text: "",
						pictures: Array.from({ length: PICTURES_MOST + 1 }, () => picture),
					}),
					400,
				)
				assert.strictEqual(
					yield* ask(ADA, {
						text: "",
						pictures: [{ mediaType: "image/png", data: "A".repeat(PICTURE_BYTES_MOST + 4) }],
					}),
					413,
				)
				assert.strictEqual(
					yield* ask(ADA, { text: "", pictures: [{ mediaType: "application/pdf", data: DOT }] }),
					400,
				)
				assert.strictEqual(
					yield* ask(ADA, {
						text: "",
						pictures: [{ mediaType: "image/png", data: "not base64!" }],
					}),
					400,
				)
				assert.deepStrictEqual(sent, [])
			}),
	)

	it.effect("give a chat's person, alone, a link to the browser its bot drives", () =>
		Effect.gen(function* () {
			const { answer } = setUp()
			const live = `/api/bots/chats/${CHAT}/live`
			const ada = yield* answer(ADA, live, {})
			assert.strictEqual(ada.status, 200)
			assert.deepStrictEqual(JSON.parse(ada.body), {
				url: "https://live.example/sesn_1",
				expiresAt: "2026-12-13T00:00:00Z",
			})
			assert.strictEqual((yield* answer(BEN, live, {})).status, 404)
		}),
	)
})
