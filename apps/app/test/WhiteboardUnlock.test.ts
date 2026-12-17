import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"

// A locked shape says so when it is pressed, and can be unlocked there; a board scrolled away from
// everything on it has a way back.

const box = (id: string, x: number, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 100,
	w: 100,
	h: 100,
	fills: [{ id: "f", color: "#FFC9C9" }],
	...more,
})
const props = (shapes: ReadonlyArray<Shape>, locked = false) => ({
	id: "w",
	label: "Board",
	shapes,
	mark: 1,
	sending: false,
	peers: [],
	pins: [],
	shown: null,
	locked,
	prefix: "t",
})
const button = (name: string) => HtmlLocator.role("button", { name })

const opened = (shapes: ReadonlyArray<Shape>, locked = false) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Board, props(shapes, locked))
		yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
		// the view is the board as it is: a press at a point lands on what is there
		yield* page.mounted(Track, { _tag: "ChangedFollow", x: 450, y: 300, w: 900, h: 600 })
		return page
	})

const held = { shift: false, alt: false, mod: false }
const press = (x: number, y: number) =>
	({ _tag: "PressedPointer", by: "mouse", x, y, button: 0, clicks: 1, ...held }) as const
const letGo = (x: number, y: number) => ({ _tag: "ReleasedPointer", x, y, ...held }) as const
// on a, on b (in the locked group g), and on nothing
const onA = [50, 150] as const
const onB = [350, 150] as const
const nowhere = [700, 500] as const

describe("a locked shape", () => {
	const shapes = [
		box("a", 0, { locked: true }),
		{ ...box("g", 300), kind: "group" as const, fills: [], locked: true },
		box("b", 300, { parent: "g" }),
	]

	it("offers to unlock it when pressed, and only it", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* opened(shapes)
			yield* page.expect(button("Unlock a")).toBeAbsent()
			yield* page.mounted(Track, press(...onA))
			yield* page.mounted(Track, letGo(...onA))
			yield* page.expect(button("Unlock a")).toExist()
			// a press elsewhere takes the offer away
			yield* page.mounted(Track, press(...nowhere))
			yield* page.mounted(Track, letGo(...nowhere))
			yield* page.expect(button("Unlock a")).toBeAbsent()
			// of a locked group, it is the group (before a pick moves the view)
			yield* page.mounted(Track, press(...onB))
			yield* page.mounted(Track, letGo(...onB))
			yield* page.expect(button("Unlock g")).toExist()
			yield* page.mounted(Track, press(...onA))
			yield* page.mounted(Track, letGo(...onA))
			yield* page.click(button("Unlock a"))
			yield* page.expect(button("Unlock a")).toBeAbsent()
			// the saved board came back from the write: keep the camera at the view's middle again
			yield* page.mounted(Track, { _tag: "ChangedFollow", x: 450, y: 300 })
			const canvas = page.root.model()?.canvas
			assert.deepStrictEqual(
				canvas?.shapes.map((each) => each.locked ?? false),
				[false, true, false],
			)
			assert.deepStrictEqual(canvas?.selection, ["a"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers nothing on an archived board", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* opened(shapes, true)
			yield* page.mounted(Track, press(...onA))
			yield* page.mounted(Track, letGo(...onA))
			yield* page.expect(button("Unlock a")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a board scrolled away from what is on it", () => {
	it("has a way back, and only then", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const back = button("Scroll back to content")
			const page = yield* opened([box("a", 0)])
			yield* page.expect(back).toBeAbsent()
			yield* page.mounted(Track, {
				_tag: "ScrolledWheel",
				x: 100,
				y: 100,
				dx: 5000,
				dy: 0,
				zoom: false,
			})
			yield* page.click(back)
			yield* page.expect(back).toBeAbsent()
			const bare = yield* opened([])
			yield* bare.expect(back).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
