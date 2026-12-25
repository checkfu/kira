import { Effect, Exit, Fiber, Layer } from "effect"
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "vitest"
import { sendToBot } from "../src/bots/ChatSend.ts"

// KIR-835: a picture sent to a bot goes in the message for the bot to see and is kept as a file too,
// so the conversation can show it again.

let posted: Array<{ readonly path: string; readonly body: string }> = []
const http = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.sync(() => {
			const url = new URL(request.url, "http://kira")
			posted.push({
				path: url.pathname,
				body:
					url.pathname.endsWith("/messages") && request.body._tag === "Uint8Array"
						? new TextDecoder().decode(request.body.body)
						: "",
			})
			return HttpClientResponse.fromWeb(
				request,
				url.pathname.endsWith("/files")
					? Response.json({ path: "/mnt/session/uploads/a/shot.png", size: 4 })
					: new Response(null, { status: 204 }),
			)
		}),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira"))),
)

describe("a message to a bot with a picture", () => {
	it("goes with the picture and keeps it as a file beside its words", async () => {
		const picture = new File([new Uint8Array([1, 2, 3, 4])], "shot.png", { type: "image/png" })
		await Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient
			yield* sendToBot(client)({ id: "chat_1", text: "What is wrong?", files: [picture] })
		}).pipe(Effect.provide(http), Effect.runPromise)
		assert.deepStrictEqual(
			posted.map((each) => each.path),
			["/api/bots/chats/chat_1/files", "/api/bots/chats/chat_1/messages"],
		)
		const sent = JSON.parse(posted[1]?.body ?? "{}")
		// for the bot to see, in the message
		assert.strictEqual(sent.pictures.length, 1)
		assert.strictEqual(sent.pictures[0].mediaType, "image/png")
		// and kept, so the conversation can show it: the message names the file beside its words
		assert.deepStrictEqual(sent.attached, [
			{ name: "shot.png", size: 4, path: "/mnt/session/uploads/a/shot.png" },
		])
		assert.strictEqual(sent.text, "What is wrong?")
	})

	it("alone, with no words, is still sent with its picture and the file it is kept as", async () => {
		posted = []
		const picture = new File([new Uint8Array([1, 2, 3, 4])], "shot.png", { type: "image/png" })
		await Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient
			yield* sendToBot(client)({ id: "chat_1", text: "", files: [picture] })
		}).pipe(Effect.provide(http), Effect.runPromise)
		const sent = JSON.parse(posted[1]?.body ?? "{}")
		assert.deepStrictEqual([sent.text, sent.pictures.length, sent.attached.length], ["", 1, 1])
	})
})

// The board took a message and its answer was lost: the page said it was not sent, and pressed
// again it was a second one.
describe("a message to a bot with no answer", () => {
	const losing = (misses: number) => {
		const bodies: Array<{ readonly text: string; readonly said?: string }> = []
		const client = HttpClient.make((request) =>
			Effect.suspend(() => {
				if (request.body._tag === "Uint8Array") {
					bodies.push(JSON.parse(new TextDecoder().decode(request.body.body)))
				}
				return bodies.length <= misses
					? Effect.fail(
							new HttpClientError.HttpClientError({
								reason: new HttpClientError.TransportError({ request }),
							}),
						)
					: Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })))
			}),
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		return { bodies, client }
	}
	const sending = (client: HttpClient.HttpClient, text: string) =>
		Effect.gen(function* () {
			const sent = yield* Effect.forkChild(
				Effect.exit(sendToBot(client)({ id: "chat_1", text, said: "a1b2.0" })),
			)
			yield* TestClock.adjust("30 seconds")
			return yield* Fiber.join(sent)
		}).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise)

	it("goes again by itself, the same one", async () => {
		const { bodies, client } = losing(2)
		assert.isTrue(Exit.isSuccess(await sending(client, "Go on")))
		assert.deepStrictEqual(
			bodies.map(({ text, said }) => [text, said]),
			Array.from({ length: 3 }, () => ["Go on", "a1b2.0"]),
		)
	})

	it("is said not to have gone after a few seconds, and a yes at once", async () => {
		const long = losing(100)
		assert.isTrue(Exit.isFailure(await sending(long.client, "Go on")))
		assert.lengthOf(long.bodies, 5)
		const yes = losing(100)
		assert.isTrue(Exit.isFailure(await sending(yes.client, "Yes.")))
		assert.lengthOf(yes.bodies, 1)
	})
})
