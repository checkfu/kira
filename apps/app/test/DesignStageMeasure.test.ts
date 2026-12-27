import { Effect } from "effect"
import { Mount } from "effect/ui"
import { afterEach, expect, it, vi } from "vitest"
import { Track } from "../src/design/StageTrack.ts"

afterEach(() => {
	vi.unstubAllGlobals()
})

// One top frame, as wide as its text. Only the typeface changes after the first draw.
it("reports the new frame width for fitting when the typeface arrives", async () => {
	let width = 248
	const fonts = new EventTarget()
	const frame = { getBoundingClientRect: () => ({ left: 0, top: 0, width, height: 36 }) }
	const stage = Object.assign(new EventTarget(), {
		ownerDocument: { fonts },
		getAttribute: () => null,
		querySelectorAll: () => [frame],
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }),
	})
	const pending: Array<() => void> = []
	class Observer {
		observe() {}
		disconnect() {}
	}
	vi.stubGlobal("MutationObserver", Observer)
	vi.stubGlobal("ResizeObserver", Observer)
	vi.stubGlobal("window", Object.assign(new EventTarget(), { clearTimeout }))
	vi.stubGlobal("document", Object.assign(new EventTarget(), { fonts, body: stage }))
	vi.stubGlobal("requestAnimationFrame", (next: () => void) => pending.push(next))
	vi.stubGlobal("cancelAnimationFrame", () => {})
	const widths: Array<number> = []
	await Effect.gen(function* () {
		yield* Effect.forkScoped(
			Mount.run(Track, {
				node: document.body,
				args: {},
				send: (message) =>
					Effect.sync(() => {
						if (message._tag === "Viewed" && message.all !== null) {
							widths.push(message.all.width)
						}
					}),
			}),
		)
		yield* Effect.yieldNow
		stage.dispatchEvent(new Event("load"))
		pending.shift()?.()
		yield* Effect.yieldNow
		expect(widths).toEqual([248])
		width = 608
		fonts.dispatchEvent(new Event("loadingdone"))
		pending.shift()?.()
		yield* Effect.yieldNow
		expect(widths).toEqual([248, 608])
	}).pipe(Effect.scoped, Effect.runPromise)
	fonts.dispatchEvent(new Event("loadingdone"))
	expect(pending).toHaveLength(0)
})
