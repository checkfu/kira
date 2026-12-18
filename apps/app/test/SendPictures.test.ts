import { Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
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
