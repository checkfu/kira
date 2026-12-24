import { assert, describe, it } from "vitest"
import { Clock, Effect, Fiber, Layer, Queue, Stream } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { Query } from "effect/ui"
import { afterAsk, CodeFeedOf, feedHeard, feedSaid } from "../src/CodeRun.ts"
import { feedOpened } from "../src/FeedOpening.ts"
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
			Stream.runForEach(feedSaid(client, "/feed", read, 0), (said) =>
				Effect.sync(() => void news.push(...said.news.map(({ _tag }) => _tag))),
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
				"heard" | "ended" | "broke" | "gone",
				Asking | { readonly _tag: "Read" },
				"Broken" | "Mended" | "Gone" | null,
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
			// a run the agents' host does not have is never asked for again
			["live", STEADY, "gone", { _tag: "Read" }, "Gone"],
			["live", backing(4000), "gone", { _tag: "Read" }, "Gone"],
			["whole", { _tag: "Opening" }, "gone", { _tag: "Read" }, "Gone"],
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

	// SEEN after the agent service was emptied: the page said kira keeps trying, for ever
	it("stops asking for a run the agent service says it does not have", async () => {
		const { asks, news } = await following([line({ _tag: "Broke", status: 410 })], "live", 5)
		assert.deepStrictEqual(asks, [0])
		assert.deepStrictEqual(news, ["Gone"])
	})

	it("backs off the same when kira's own server cannot give the feed", async () => {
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
		assert.deepStrictEqual(first, { events: [], preview: null, lost: true, gone: false })
	})

	it("says one that is over was read, though it held nothing", async () => {
		assert.deepStrictEqual(await given([""], "whole", 2), [
			{ events: [], preview: null, lost: false, gone: false },
		])
	})

	it("keeps what was heard live when the session ends and the rest can't be read yet", async () => {
		const { asks, client } = answering([said(1) + said(2), 503, said(3)])
		const told = await Effect.gen(function* () {
			const live = yield* CodeFeedOf.get({ id: "code_one", read: "live" }).pipe(Effect.forkChild)
			yield* TestClock.adjust("10 millis")
			assert.deepStrictEqual(seqs(yield* Fiber.join(live)), [1, 2])
			// its run ended: the page asks for the rest, and the host is away
			const seen: Array<FeedHeard> = []
			const page = yield* CodeFeedOf.changes({ id: "code_one", read: "whole" }).pipe(
				Stream.runForEach((result) =>
					Effect.sync(() => {
						if (result._tag === "Success") {
							seen.push(result.value)
						}
					}),
				),
				Effect.forkChild,
			)
			yield* TestClock.adjust("5 seconds")
			yield* Fiber.interrupt(page)
			return seen
		}).pipe(
			Effect.provide(
				Layer.mergeAll(
					CodeFeedOf.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client))),
					Query.layer(),
				).pipe(Layer.provideMerge(TestClock.layer())),
			),
			Effect.runPromise,
		)
		assert.isAbove(asks.length, 2)
		for (const heard of told) {
			assert.deepStrictEqual(seqs(heard)?.slice(0, 2), [1, 2])
		}
		assert.deepStrictEqual(seqs(told.at(-1)), [1, 2, 3])
	})

	it("is told each event as it comes, with the feed still open", async () => {
		const held: Array<ReadableStreamDefaultController<Uint8Array>> = []
		const body = new ReadableStream<Uint8Array>({ start: (it) => void held.push(it) })
		const client = HttpClient.make((request) =>
			Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body))),
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		await Effect.gen(function* () {
			const heard = yield* Queue.unbounded<FeedHeard>()
			const page = yield* Effect.forkChild(
				Stream.runForEach(feedHeard(client, "/feed", "live"), (each) => Queue.offer(heard, each)),
			)
			yield* TestClock.adjust("2 seconds")
			held[0]?.enqueue(new TextEncoder().encode(said(1)))
			assert.deepStrictEqual(seqs(yield* Queue.take(heard)), [1])
			held[0]?.enqueue(new TextEncoder().encode(said(2)))
			assert.deepStrictEqual(seqs(yield* Queue.take(heard)), [1, 2])
			yield* Fiber.interrupt(page)
		}).pipe(Effect.provide(TestClock.layer()), Effect.runPromise)
	})

	// KIR-833: a conversation opened with many events is drawn once, whole, not built up as they arrive
	it("opens on all that was stored in one telling, however many stretches it came in", async () => {
		const held: Array<ReadableStreamDefaultController<Uint8Array>> = []
		const body = new ReadableStream<Uint8Array>({ start: (it) => void held.push(it) })
		const client = HttpClient.make((request) =>
			Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body))),
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		await Effect.gen(function* () {
			const heard = yield* Queue.unbounded<FeedHeard>()
			const page = yield* Effect.forkChild(
				Stream.runForEach(feedOpened(feedHeard(client, "/feed", "live")), (each) =>
					Queue.offer(heard, each),
				),
			)
			yield* TestClock.adjust("2 seconds")
			// thirty events, a stretch every 100ms: a page that drew each would build up for three seconds
			for (let stretch = 0; stretch < 6; stretch += 1) {
				const events = Array.from({ length: 5 }, (_, at) => said(stretch * 5 + at + 1)).join("")
				held[0]?.enqueue(new TextEncoder().encode(events))
				// the stretch crosses the network, which is not the test clock's to hurry
				yield* Effect.promise(
					() =>
						new Promise<void>((done) => {
							setTimeout(done, 20)
						}),
				)
				yield* TestClock.adjust("100 millis")
			}
			yield* TestClock.adjust("300 millis")
			const first = yield* Queue.take(heard)
			assert.strictEqual(first.events.length, 30)
			// nothing was told before it, and what comes after is told as it comes
			assert.strictEqual(yield* Queue.size(heard), 0)
			held[0]?.enqueue(new TextEncoder().encode(said(31)))
			assert.strictEqual((yield* Queue.take(heard)).events.length, 31)
			yield* Fiber.interrupt(page)
		}).pipe(Effect.provide(TestClock.layer()), Effect.runPromise)
	})

	it("shows the reply so far until the event that is it", async () => {
		const preview = line({ _tag: "Preview", id: "e2", text: "h" })
		const before = await given([said(1) + preview, ""], "live", 3)
		assert.deepStrictEqual(before.at(-1)?.preview, { id: "e2", text: "h" })
		const after = await given([said(1) + preview, said(2), ""], "live", 5)
		assert.isNull(after.at(-1)?.preview)
	})
})
