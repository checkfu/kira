import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as UrlParams from "effect/http/UrlParams"
import { TestClock } from "effect/testing"
import { makeCheckfu } from "../src/Checkfu.ts"
import { backWords, putBackNote, undoneWords } from "../src/FilesBackNote.ts"
import { TOLD, toldWith } from "../src/ToldWith.ts"

// A session's agent is told, in a system note, that its person put its files back. A model passes
// over a note at that level, so the next message of its person's carries a line of kira's too, once.

const AT = "2026-12-16T09:33:39.663Z"
const ASKED = "Check: with one shell command write later.txt holding epsilon, then stop."

const host = (
	events: ReadonlyArray<{ readonly type: string; readonly text: string }>,
	posted: Array<string>,
	reading: "answers" | "never" = "answers",
) =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request: HttpClientRequest.HttpClientRequest) => {
			const types = UrlParams.getAll(request.urlParams, "types[]")
			const respond = (response: Response) =>
				Effect.succeed(HttpClientResponse.fromWeb(request, response))
			if (request.method !== "GET") {
				posted.push(
					request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
				)
				return respond(Response.json({}))
			}
			if (reading === "never" && types.includes("system.message")) {
				return Effect.never
			}
			// newest first, as it is asked for
			const data = types.includes("system.message")
				? events.map((event, index) => ({
						id: `evt_${index}`,
						seq: 100 - index,
						type: event.type,
						created_at: "2026-12-16T09:33:40.000Z",
						content: [{ type: "text", text: event.text }],
					}))
				: []
			return respond(Response.json({ data, next_page: null }))
		}),
	)

const sent = (events: Parameters<typeof host>[0], reading?: "answers" | "never") =>
	Effect.gen(function* () {
		const posted: Array<string> = []
		const checkfu = yield* makeCheckfu(
			{ url: "http://host.test", key: Redacted.make("k") },
			host(events, posted, reading),
		)
		yield* checkfu.message("sesn_1", "Check: run ls once")
		const body = yield* Schema.decodeEffect(
			Schema.fromJsonString(
				Schema.Struct({
					events: Schema.Array(
						Schema.Struct({ content: Schema.Array(Schema.Struct({ text: Schema.String })) }),
					),
				}),
			),
		)(posted[0] ?? "{}")
		return body.events[0]?.content.map((block) => block.text) ?? []
	})

describe("the note of putting files back", () => {
	it("is read back from what the host keeps of it, whatever the first words hold", () => {
		for (const asked of [
			ASKED,
			'He said "stop"\nthen more',
			"x".repeat(400),
			String.raw`back\slash`,
		]) {
			const read = putBackNote(backWords(asked, AT))
			assert.strictEqual(read?._tag, "PutBack")
			assert.isTrue(
				read?._tag === "PutBack" &&
					read.asked.length > 0 &&
					asked.trim().split("\n")[0]?.startsWith(read.asked.replace(/…$/, "")) === true,
			)
		}
		assert.deepStrictEqual(putBackNote(undoneWords(AT)), { _tag: "Undone" })
		assert.isNull(putBackNote("This session was forked from an earlier one."))
	})

	it("says to the agent, as kira's, what was put back and to read a file again", () => {
		const words = toldWith([{ _tag: "FilesPutBack", asked: ASKED }], 8000) ?? ""
		assert.isTrue(words.startsWith(TOLD))
		assert.include(words, ASKED)
		assert.match(words, /read .* again/i)
	})
})

describe("a message after putting files back", () => {
	const put = { type: "system.message", text: backWords(ASKED, AT) }
	const undone = { type: "system.message", text: undoneWords(AT) }
	const forked = { type: "system.message", text: "This session was forked from an earlier one." }
	const said = { type: "user.message", text: "Check: run ls" }

	it.effect("carries a line of kira's before the person's words, once", () =>
		Effect.gen(function* () {
			const blocks = yield* sent([put])
			assert.strictEqual(blocks.length, 2)
			assert.isTrue(blocks[0]?.startsWith(TOLD) === true)
			assert.include(blocks[0] ?? "", ASKED)
			assert.strictEqual(blocks[1], "Check: run ls once")
			// a message after theirs has none: it was told already
			assert.deepStrictEqual(yield* sent([said, put]), ["Check: run ls once"])
		}),
	)

	it.effect("goes without it when the files were put back again to how they were", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* sent([undone, put]), ["Check: run ls once"])
		}),
	)

	it.effect("finds the note under others written since", () =>
		Effect.gen(function* () {
			const blocks = yield* sent([forked, put])
			assert.strictEqual(blocks.length, 2)
			assert.include(blocks[0] ?? "", ASKED)
		}),
	)

	it.effect("is sent all the same when what the host keeps can't be read", () =>
		Effect.gen(function* () {
			const sending = yield* Effect.forkChild(sent([put], "never"))
			yield* TestClock.adjust("10 seconds")
			assert.deepStrictEqual(yield* Fiber.join(sending), ["Check: run ls once"])
		}),
	)
})
