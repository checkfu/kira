import { Effect, Fiber, Layer, Stream } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import {
	followHashes,
	idOfHash,
	scrollToHash,
} from "../src/ui/uicontext/components/app/HashTarget.ts"
import type { HashPage } from "../src/ui/uicontext/components/app/HashTarget.ts"

// A link to a #hash lands on its element once it renders: the page here stands in for the
// browser's, with elements added as a thread would load them.

const stage = (options: { reducedMotion?: boolean; reloaded?: boolean } = {}) => {
	/** each element's place down the page */
	const elements = new Map<string, number>()
	const scrolled: Array<{ id: string; behavior: ScrollBehavior | undefined }> = []
	let changes: Array<() => void> = []
	let inputs: Array<() => void> = []
	const page: HashPage = {
		find: (id) => {
			const place = elements.get(id)
			return place === undefined
				? null
				: {
						scrollIntoView: (o: ScrollIntoViewOptions) =>
							void scrolled.push({ id, behavior: o.behavior }),
						place: () => place,
					}
		},
		onChange: (f) => {
			changes.push(f)
			return () => void (changes = changes.filter((g) => g !== f))
		},
		onInput: (f) => {
			inputs.push(f)
			return () => void (inputs = inputs.filter((g) => g !== f))
		},
		reducedMotion: () => options.reducedMotion === true,
		opened: () => options.reloaded !== true,
	}
	return {
		page,
		scrolled,
		/** renders an element, as a loaded thread does, or moves it, as what loads above it does */
		render: (id: string, place = 0) => {
			elements.set(id, place)
			// stopping replaces the list, so this one is safe to walk
			for (const f of changes) {
				f()
			}
		},
		/** the reader scrolls, clicks or types */
		input: () => {
			// stopping replaces the list, so this one is safe to walk
			for (const f of inputs) {
				f()
			}
		},
		listening: () => changes.length + inputs.length,
	}
}

/** lets the router's change pass through the stream: a few turns of the scheduler */
const settle = Effect.repeat(Effect.yieldNow, { times: 20 })

const run = <A>(effect: Effect.Effect<A, never, never>) =>
	effect.pipe(Effect.provide(TestClock.layer()), Effect.runPromise)

describe("A #hash", () => {
	it("names its element; a bare # names none", () => {
		assert.strictEqual(idOfHash("#message-m1"), "message-m1")
		assert.strictEqual(idOfHash("#caf%C3%A9"), "café")
		assert.strictEqual(idOfHash("#%"), "%")
		assert.strictEqual(idOfHash("#"), null)
		assert.strictEqual(idOfHash(""), null)
	})
})

describe("Waiting for a #hash element", () => {
	it("scrolls at once to one already there, smoothly, and stops listening after a few seconds", () =>
		run(
			Effect.gen(function* () {
				const s = stage()
				s.render("message-m1")
				const landing = yield* Effect.forkChild(scrollToHash("#message-m1", s.page))
				yield* Effect.yieldNow
				assert.deepStrictEqual(s.scrolled, [{ id: "message-m1", behavior: "smooth" }])
				yield* TestClock.adjust("5 seconds")
				assert.strictEqual(yield* Fiber.join(landing), "scrolled")
				assert.strictEqual(s.listening(), 0)
			}),
		))

	it("scrolls to one that renders later, without motion when the reader asks for less", () =>
		run(
			Effect.gen(function* () {
				const s = stage({ reducedMotion: true })
				yield* Effect.forkChild(scrollToHash("#message-m1", s.page))
				yield* Effect.yieldNow
				s.render("message-other")
				assert.deepStrictEqual(s.scrolled, [])
				s.render("message-m1")
				assert.deepStrictEqual(s.scrolled, [{ id: "message-m1", behavior: "instant" }])
			}),
		))

	it("goes back to one that what loads above it moves, until the reader scrolls, clicks or types", () =>
		run(
			Effect.gen(function* () {
				const s = stage()
				const landing = yield* Effect.forkChild(scrollToHash("#costs", s.page))
				yield* Effect.yieldNow
				s.render("costs", 200)
				// something below it: it is where it was
				s.render("chat-app", 900)
				assert.deepStrictEqual(s.scrolled, [{ id: "costs", behavior: "smooth" }])
				s.render("costs", 640)
				assert.deepStrictEqual(s.scrolled, [
					{ id: "costs", behavior: "smooth" },
					{ id: "costs", behavior: "instant" },
				])
				s.input()
				assert.strictEqual(yield* Fiber.join(landing), "scrolled")
				s.render("costs", 800)
				assert.lengthOf(s.scrolled, 2)
				assert.strictEqual(s.listening(), 0)
			}),
		))

	it("gives up after a few seconds and leaves the page where it is", () =>
		run(
			Effect.gen(function* () {
				const s = stage()
				const waiting = yield* Effect.forkChild(scrollToHash("#message-gone", s.page))
				yield* Effect.yieldNow
				yield* TestClock.adjust("5 seconds")
				assert.strictEqual(yield* Fiber.join(waiting), "gave-up")
				s.render("message-gone")
				assert.deepStrictEqual(s.scrolled, [])
				assert.strictEqual(s.listening(), 0)
			}),
		))

	it("stops when the reader scrolls, clicks or types first", () =>
		run(
			Effect.gen(function* () {
				const s = stage()
				const waiting = yield* Effect.forkChild(scrollToHash("#message-m1", s.page))
				yield* Effect.yieldNow
				s.input()
				assert.strictEqual(yield* Fiber.join(waiting), "moved")
				s.render("message-m1")
				assert.deepStrictEqual(s.scrolled, [])
				assert.strictEqual(s.listening(), 0)
			}),
		))
})

describe("Following the router", () => {
	const router = Router.memory({ routes: AppRoute, url: "/chat" })

	it("waits on each push's #hash, and ends the last wait at the next push", () =>
		Effect.gen(function* () {
			const s = stage()
			s.render("message-first")
			const following = yield* Effect.forkChild(Stream.runDrain(followHashes(() => s.page)))
			yield* settle
			const r = yield* Router.Router
			yield* r.navigate("/chat/c1#message-m1")
			yield* settle
			assert.strictEqual(s.listening(), 2)
			// the reader follows another link before the first message came
			yield* r.navigate("/chat/c2#message-m2")
			yield* settle
			assert.strictEqual(s.listening(), 2)
			s.render("message-m1")
			assert.deepStrictEqual(s.scrolled, [])
			s.render("message-m2")
			assert.deepStrictEqual(
				s.scrolled.map((x) => x.id),
				["message-m2"],
			)
			// a push with no #hash waits on nothing, and ends the hold on the last one
			assert.strictEqual(s.listening(), 2)
			yield* r.navigate("/chat/c3")
			yield* settle
			assert.strictEqual(s.listening(), 0)
			yield* Fiber.interrupt(following)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(router, TestClock.layer())),
			Effect.runPromise,
		))

	it("lands on the #hash the page was opened at, without motion, and leaves a reload to the router", () =>
		Effect.gen(function* () {
			const [opened, reloaded] = [stage(), stage({ reloaded: true })]
			for (const s of [opened, reloaded]) {
				yield* Effect.forkChild(Stream.runDrain(followHashes(() => s.page)))
			}
			yield* settle
			opened.render("message-m1")
			reloaded.render("message-m1")
			assert.deepStrictEqual(opened.scrolled, [{ id: "message-m1", behavior: "instant" }])
			assert.deepStrictEqual(reloaded.scrolled, [])
			assert.strictEqual(reloaded.listening(), 0)
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.merge(
					Router.memory({ routes: AppRoute, url: "/chat/c1#message-m1" }),
					TestClock.layer(),
				),
			),
			Effect.runPromise,
		))
})
