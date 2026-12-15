import { assert, describe, it } from "vitest"
import { Clock, Effect, Fiber, Stream } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { afterAsk, feedAt, feedHeard } from "../src/CodeRun.ts"
import type { Asking, CodeFeedNews, FeedHeard } from "../src/CodeRun.ts"

const event = (seq: number) => ({
	seq,
	id: `e${seq}`,
	type: "agent.message",
	at: "2026-01-01T00:00:00Z",
	text: "hi",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})
const line = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
const BROKE = line({ _tag: "Broke", status: 404 })

/** A server that answers each ask of a feed with the next body here, and the last one for ever. */
const answering = (bodies: ReadonlyArray<string | number>) => {
	const asks: Array<number> = []
	const client = HttpClient.make((request) =>
		Effect.map(Clock.currentTimeMillis, (at) => {
			const body = bodies[Math.min(asks.length, bodies.length - 1)] ?? ""
			asks.push(at)
			return HttpClientResponse.fromWeb(
				request,
				typeof body === "number"
					? new Response("", { status: body })
					: new Response(body, { headers: { "content-type": "text/event-stream" } }),
			)
		}),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
	return { asks, client }
}

/** What following a feed says and when it asks, over this long. */
const following = (
	bodies: ReadonlyArray<string | number>,
	read: "live" | "whole",
	minutes: number,
) =>
	Effect.gen(function* () {
		const { asks, client } = answering(bodies)
		const news: Array<CodeFeedNews["_tag"]> = []
		const fiber = yield* Effect.forkChild(
			Stream.runForEach(feedAt(client, "/feed", read), (said) =>
				Effect.sync(() => void news.push(said._tag)),
			),
		)
		// a second at a time, so each wait is met as it falls due
		for (let second = 0; second < minutes * 60; second += 1) {
			yield* TestClock.adjust("1 second")
		}
		yield* Fiber.interrupt(fiber)
		return { asks, news }
	}).pipe(Effect.provide(TestClock.layer()), Effect.runPromise)

const backing = (wait: number): Asking => ({ _tag: "Backing", wait })

describe("following a feed", () => {
	const STEADY: Asking = { _tag: "Steady" }

	it("asks again by how the last ask went: one row for each", () => {
		const rows: ReadonlyArray<
			readonly [
				"live" | "whole",
				Asking,
				"heard" | "ended" | "broke",
				Asking | { readonly _tag: "Read" },
				"Broken" | "Mended" | null,
			]
		> = [
			// a feed that says something, or ends as the server ends them, is asked a second later
			["live", { _tag: "Opening" }, "heard", STEADY, null],
			["live", { _tag: "Opening" }, "ended", STEADY, null],
			["live", STEADY, "heard", STEADY, null],
			["live", STEADY, "ended", STEADY, null],
			// one that breaks is said once, and asked half as often each time, up to a minute
			["live", { _tag: "Opening" }, "broke", backing(1000), "Broken"],
			["live", STEADY, "broke", backing(1000), "Broken"],
			["live", backing(1000), "broke", backing(2000), null],
			["live", backing(32_000), "broke", backing(60_000), null],
			["live", backing(60_000), "broke", backing(60_000), null],
			// and is said to be back when it speaks or ends as it should
			["live", backing(8000), "heard", STEADY, "Mended"],
			["live", backing(8000), "ended", STEADY, "Mended"],
			// a session that is over is read once, whole: its end is the end
			["whole", { _tag: "Opening" }, "heard", STEADY, null],
			["whole", { _tag: "Opening" }, "ended", { _tag: "Read" }, null],
			["whole", STEADY, "ended", { _tag: "Read" }, null],
			["whole", STEADY, "broke", backing(1000), "Broken"],
			["whole", backing(4000), "broke", backing(8000), null],
			["whole", backing(4000), "ended", { _tag: "Read" }, "Mended"],
		]
		for (const [read, from, asked, next, says] of rows) {
			assert.deepStrictEqual(
				afterAsk(read, from, asked),
				{ next, says },
				`${read} ${JSON.stringify(from)} ${asked}`,
			)
		}
	})

	// SEEN on a stage whose host answered 404: the page asked about once a second for ever.
	it("asks a feed that keeps breaking less and less often, and says so once", async () => {
		const { asks, news } = await following([BROKE], "live", 5)
		assert.deepStrictEqual(
			asks,
			[0, 1, 3, 7, 15, 31, 63, 123, 183, 243].map((second) => second * 1000),
		)
		assert.deepStrictEqual(news, ["Broken"])
	})

	it("backs off the same when Kira's own server cannot give the feed", async () => {
		const { asks, news } = await following([502], "live", 1)
		assert.deepStrictEqual(asks, [0, 1000, 3000, 7000, 15_000, 31_000])
		assert.deepStrictEqual(news, ["Broken"])
	})

	it("says the feed is back when it speaks again, and asks each second as before", async () => {
		const { asks, news } = await following(
			[BROKE, BROKE, line({ _tag: "Event", event: event(1) }), ""],
			"live",
			0.1,
		)
		assert.deepStrictEqual(asks, [0, 1000, 3000, 4000, 5000, 6000])
		assert.deepStrictEqual(news, ["Broken", "Mended", "Event"])
	})

	it("reads a session that is over once, and does not ask again", async () => {
		const { asks, news } = await following([line({ _tag: "Event", event: event(1) })], "whole", 2)
		assert.deepStrictEqual(asks, [0])
		assert.deepStrictEqual(news, ["Event"])
	})
})

describe("what a page has heard of a feed", () => {
	const said = (seq: number) => line({ _tag: "Event", event: event(seq) })
	/** Each value a page is given over this many seconds of following. */
	const given = (bodies: ReadonlyArray<string | number>, read: "live" | "whole", seconds: number) =>
		Effect.gen(function* () {
			const { client } = answering(bodies)
			const values: Array<FeedHeard> = []
			const fiber = yield* Effect.forkChild(
				Stream.runForEach(feedHeard(client, "/feed", read), (heard) =>
					Effect.sync(() => void values.push(heard)),
				),
			)
			for (let second = 0; second < seconds; second += 1) {
				yield* TestClock.adjust("1 second")
			}
			yield* Fiber.interrupt(fiber)
			return values
		}).pipe(Effect.provide(TestClock.layer()), Effect.runPromise)
	const seqs = (heard: FeedHeard | undefined) => heard?.events.map((each) => each.seq)

	it("gives a thousand stored events in a few steps, not one each", async () => {
		const stored = Array.from({ length: 1000 }, (_, at) => said(at + 1)).join("")
		const values = await given([stored, ""], "live", 20)
		assert.strictEqual(values.at(-1)?.events.length, 1000)
		assert.isBelow(values.length, 10)
	})

	it("holds each event once, in order, over a break and what is said again after it", async () => {
		const values = await given([said(1) + said(2) + BROKE, said(2) + said(3), ""], "live", 3)
		assert.deepStrictEqual(seqs(values.at(-1)), [1, 2, 3])
		assert.isFalse(values.at(-1)?.lost)
		// what came before the break is kept through it, and the page can say it is broken
		assert.deepStrictEqual(seqs(values.find((each) => each.lost)), [1, 2])
	})

	it("says a feed is broken that broke on its first ask", async () => {
		const [first] = await given([503], "live", 1)
		assert.deepStrictEqual(first, { events: [], preview: null, lost: true })
	})

	it("gives one that is over once, at its end: never a part of it", async () => {
		const values = await given([said(1) + said(2)], "whole", 2)
		assert.deepStrictEqual(values.map(seqs), [[1, 2]])
	})

	it("shows the reply so far until the event that is it", async () => {
		const preview = line({ _tag: "Preview", id: "e2", text: "h" })
		const before = await given([said(1) + preview, ""], "live", 3)
		assert.deepStrictEqual(before.at(-1)?.preview, { id: "e2", text: "h" })
		const after = await given([said(1) + preview, said(2), ""], "live", 5)
		assert.isNull(after.at(-1)?.preview)
	})
})
