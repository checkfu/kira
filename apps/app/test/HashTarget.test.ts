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

const stage = (options: { reducedMotion?: boolean } = {}) => {
	const elements = new Set<string>()
	const scrolled: Array<{ id: string; behavior: ScrollBehavior | undefined }> = []
	let changes: Array<() => void> = []
	let inputs: Array<() => void> = []
	const page: HashPage = {
		find: (id) =>
			elements.has(id)
				? {
						scrollIntoView: (o: ScrollIntoViewOptions) =>
							void scrolled.push({ id, behavior: o.behavior }),
					}
				: null,
		onChange: (f) => {
			changes.push(f)
			return () => void (changes = changes.filter((g) => g !== f))
		},
		onInput: (f) => {
			inputs.push(f)
			return () => void (inputs = inputs.filter((g) => g !== f))
		},
		reducedMotion: () => options.reducedMotion === true,
	}
	return {
		page,
		scrolled,
		/** renders an element, as a loaded thread does */
		render: (id: string) => {
			elements.add(id)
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
	it("scrolls at once to one already there, smoothly", () =>
		run(
			Effect.gen(function* () {
				const s = stage()
				s.render("message-m1")
				assert.strictEqual(yield* scrollToHash("#message-m1", s.page), "scrolled")
				assert.deepStrictEqual(s.scrolled, [{ id: "message-m1", behavior: "smooth" }])
				assert.strictEqual(s.listening(), 0)
			}),
		))

	it("scrolls to one that renders later, without motion when the reader asks for less, and stops listening", () =>
		run(
			Effect.gen(function* () {
				const s = stage({ reducedMotion: true })
				const waiting = yield* Effect.forkChild(scrollToHash("#message-m1", s.page))
				yield* Effect.yieldNow
				s.render("message-other")
				assert.deepStrictEqual(s.scrolled, [])
				s.render("message-m1")
				assert.strictEqual(yield* Fiber.join(waiting), "scrolled")
				assert.deepStrictEqual(s.scrolled, [{ id: "message-m1", behavior: "auto" }])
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

	it("waits on each push's #hash, ends the last wait at the next push, and leaves the first load alone", () =>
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
			// a push with no #hash waits on nothing
			yield* r.navigate("/chat/c3")
			yield* settle
			assert.strictEqual(s.listening(), 0)
			yield* Fiber.interrupt(following)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(router, TestClock.layer())),
			Effect.runPromise,
		))
})
