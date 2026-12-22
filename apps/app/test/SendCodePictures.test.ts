import { Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { assert, describe, it } from "vitest"
import { sendCode } from "../src/CodeSending.ts"

// KIR-835: a picture sent to a session goes in the message for its agent to see, and is given to the
// session as a file too, named beside the words, so the conversation can show it again.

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
				url.pathname.endsWith("/uploads")
					? Response.json({ name: "shot.png", path: "/mnt/session/uploads/a/shot.png", size: 4 })
					: new Response(null, { status: 204 }),
			)
		}),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira"))),
)

describe("a message to a session with a picture", () => {
	it("goes with the picture and the file it is kept as, named beside its words", async () => {
		posted = []
		const picture = new File([new Uint8Array([1, 2, 3, 4])], "shot.png", { type: "image/png" })
		const note = await Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient
			return yield* sendCode(client)({ id: "code_1", text: "What is wrong?", files: [picture] })
		}).pipe(Effect.provide(http), Effect.runPromise)
		assert.isNull(note)
		assert.deepStrictEqual(
			posted.map((each) => each.path),
			["/api/code/sessions/code_1/uploads", "/api/code/sessions/code_1/messages"],
		)
		const sent = JSON.parse(posted[1]?.body ?? "{}")
		assert.strictEqual(sent.pictures.length, 1)
		assert.deepStrictEqual(sent.attached, [
			{ name: "shot.png", size: 4, path: "/mnt/session/uploads/a/shot.png" },
		])
	})

	it("sends Local pictures with or without a caption without any hosted upload", async () => {
		posted = []
		const file = new File([new Uint8Array([1, 2, 3])], "one.png", { type: "image/png" })
		await Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient
			for (const text of ["", "Details"]) {
				yield* sendCode(client)({ id: "code_1", text, files: [file], local: true })
			}
		}).pipe(Effect.provide(http), Effect.runPromise)
		assert.deepStrictEqual(
			posted.map(({ path, body }) => ({ path, body: JSON.parse(body) })),
			["", "Details"].map((text) => ({
				path: "/api/code/sessions/code_1/messages",
				body: { text, pictures: [{ mediaType: "image/png", data: "AQID" }] },
			})),
		)
	})
	it("with no picture, goes as words alone, and stops with no text", async () => {
		posted = []
		await Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient
			yield* sendCode(client)({ id: "code_1", text: "Go" })
			yield* sendCode(client)({ id: "code_1", text: null })
		}).pipe(Effect.provide(http), Effect.runPromise)
		assert.deepStrictEqual(
			posted.map((each) => each.path),
			["/api/code/sessions/code_1/messages", "/api/code/sessions/code_1/interrupt"],
		)
		assert.deepStrictEqual(JSON.parse(posted[0]?.body ?? "{}"), { text: "Go" })
	})
})
