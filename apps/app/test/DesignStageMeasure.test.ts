import { Effect } from "effect"
import { Mount } from "effect/ui"
import { afterEach, expect, it, vi } from "vitest"
import { Track } from "../src/design/StageTrack.ts"

afterEach(() => {
	vi.unstubAllGlobals()
})

// A stage with one frame as wide as its text. The test delivers DOM changes and animation frames.
const canvas = Effect.gen(function* () {
	const fonts = new EventTarget()
	const rect = { left: 0, top: 0, width: 248, height: 36 }
	const frame = { getBoundingClientRect: vi.fn(() => rect) }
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
	let changed = (_records: ReadonlyArray<unknown>) => {}
	vi.stubGlobal(
		"MutationObserver",
		class extends Observer {
			constructor(onChange: typeof changed) {
				super()
				changed = onChange
			}
		},
	)
	vi.stubGlobal("ResizeObserver", Observer)
	vi.stubGlobal("window", Object.assign(new EventTarget(), { clearTimeout }))
	vi.stubGlobal("document", Object.assign(new EventTarget(), { fonts, body: stage }))
	vi.stubGlobal("requestAnimationFrame", (next: () => void) => pending.push(next))
	vi.stubGlobal("cancelAnimationFrame", () => {})
	const widths: Array<number> = []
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
	const paint = Effect.gen(function* () {
		pending.shift()?.()
		yield* Effect.yieldNow
	})
	stage.dispatchEvent(new Event("load"))
	yield* paint
	expect(widths).toEqual([248])
	return { fonts, frame, stage, changed, rect, pending, paint, widths }
})

it("reports the new frame width for fitting when the typeface arrives", async () => {
	const { fonts, pending } = await Effect.gen(function* () {
		const page = yield* canvas
		page.rect.width = 608
		page.fonts.dispatchEvent(new Event("loadingdone"))
		yield* page.paint
		expect(page.widths).toEqual([248, 608])
		return page
	}).pipe(Effect.scoped, Effect.runPromise)
	fonts.dispatchEvent(new Event("loadingdone"))
	expect(pending).toHaveLength(0)
})

it("skips frame reads for the marquee alone and measures a layer edit in the same draw", async () => {
	await Effect.gen(function* () {
		const { stage, frame, changed, rect, paint, widths } = yield* canvas
		const marquee = {
			parentElement: stage,
			closest: () => null,
			hasAttribute: (name: string) => name === "data-marquee",
		}
		const move = { type: "attributes", target: marquee, attributeName: "style" }
		changed([{ type: "childList", target: stage, addedNodes: [marquee], removedNodes: [] }])
		yield* paint
		changed([move])
		yield* paint
		changed([{ type: "childList", target: stage, addedNodes: [], removedNodes: [marquee] }])
		yield* paint
		expect(frame.getBoundingClientRect).toHaveBeenCalledTimes(1)

		rect.width = 400
		changed([move, { type: "attributes", target: frame, attributeName: "style" }])
		yield* paint
		expect(widths).toEqual([248, 400])
	}).pipe(Effect.scoped, Effect.runPromise)
})
