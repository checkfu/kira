import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"

// Zen mode leaves the board, its tools and its menu; view mode leaves nothing to change it with.

const shape: Shape = {
	id: "a",
	kind: "rect",
	name: "a",
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 100,
	fills: [{ id: "f", color: "#FFC9C9" }],
}
const held = { shift: false, alt: false, mod: false }
const at = { x: 10, y: 10, ...held }
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const tools = HtmlLocator.role("toolbar", { name: "Tools" })
const steps = Locator.attr("aria-label", "Steps")

const opened = (locked = false) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Board, {
			id: "w",
			label: "Board",
			shapes: [shape],
			mark: 1,
			sending: false,
			peers: [],
			pins: [],
			shown: null,
			locked,
			prefix: "t",
		})
		yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
		// the view is the board as it is: a press at a point lands on what is there
		yield* page.mounted(Track, { _tag: "ChangedFollow", x: 450, y: 300, w: 900, h: 600 })
		return page
	})

describe("a board's modes", () => {
	it("zen puts away all but the tools and the menu", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* opened()
			yield* page.expect(steps).toExist()
			yield* page.press("Ω", { alt: true, code: "KeyZ" })
			yield* page.expect(steps).toBeAbsent()
			yield* page.expect(button("Zoom in")).toBeAbsent()
			yield* page.expect(button(/^Keyboard shortcuts/u)).toBeAbsent()
			yield* page.expect(tools).toExist()
			yield* page.expect(button("Board menu")).toExist()
			yield* page.click(button("Exit zen mode"))
			yield* page.expect(steps).toExist()
			yield* page.expect(button("Zoom in")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("zen asks the frame to step aside, and Escape always ends it, after what is picked", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* opened()
			const alone = Locator.attr("data-frame-alone", "")
			yield* page.expect(alone).toBeAbsent()
			yield* page.mounted(Track, {
				_tag: "PressedPointer",
				by: "mouse",
				...at,
				button: 0,
				clicks: 1,
			})
			yield* page.mounted(Track, { _tag: "ReleasedPointer", ...at })
			assert.deepStrictEqual(page.root.model()?.canvas.selection, ["a"])
			yield* page.press("Ω", { alt: true, code: "KeyZ" })
			yield* page.expect(alone).toExist()
			yield* page.press("Escape")
			yield* page.expectIgnored()
			yield* page.expect(alone).toExist()
			yield* page.mounted(Track, { _tag: "PressedKey", key: "Escape", repeat: false, ...held })
			yield* page.press("Escape")
			yield* page.expect(alone).toBeAbsent()
			yield* page.expect(steps).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("view changes nothing, and a drag moves around", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* opened()
			yield* page.press("®", { alt: true, code: "KeyR" })
			yield* page.expect(tools).toBeAbsent()
			yield* page.mounted(Track, {
				_tag: "PressedPointer",
				by: "mouse",
				...at,
				button: 0,
				clicks: 1,
			})
			yield* page.mounted(Track, { _tag: "MovedPointer", by: "mouse", ...at, x: 60 })
			yield* page.mounted(Track, { _tag: "ReleasedPointer", ...at, x: 60 })
			yield* page.mounted(Track, { _tag: "PressedKey", key: "Delete", repeat: false, ...held })
			const canvas = page.root.model()?.canvas
			assert.deepStrictEqual(
				canvas?.shapes.map((each) => [each.id, each.x]),
				[["a", 0]],
			)
			assert.deepStrictEqual(canvas?.selection, [])
			yield* page.press("®", { alt: true, code: "KeyR" })
			yield* page.expect(tools).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("an archived board is only ever looked at, so it has no view mode to leave", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* opened(true)
			yield* page.press("®", { alt: true, code: "KeyR" })
			yield* page.expect(button("Exit view mode")).toBeAbsent()
			yield* page.expect(tools).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
