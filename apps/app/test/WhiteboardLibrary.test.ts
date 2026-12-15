import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { forLibrary } from "../src/whiteboard/ForLibrary.ts"
import { world } from "./world.ts"

// The library: what is picked is put aside for everyone, and a copy of it goes on any board.

const box = (id: string, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 60,
	fills: [{ id: "f", color: "#FFC9C9" }],
	...more,
})

const props = {
	id: "w",
	label: "Board",
	shapes: [box("a", { text: "Login" })],
	mark: 1,
	sending: false,
	peers: [],
	pins: [],
	shown: null,
	locked: false,
	prefix: "t",
}
const button = (name: string) => HtmlLocator.role("button", { name })

describe("the whiteboard library", () => {
	it("takes shapes with what is inside them, named by their words, and no picture", () => {
		const shapes = [
			box("g", { kind: "group", name: "Group" }),
			box("a", { parent: "g", text: " Login " }),
			box("b", { kind: "image", src: "/api/files/one" }),
		]
		const item = forLibrary(shapes, ["g"], "w")
		assert.strictEqual(item?.name, "Login")
		assert.deepStrictEqual(
			item?.shapes.map((shape) => [shape.id, shape.copiedFrom]),
			[
				["g", "w"],
				["a", "w"],
			],
		)
		assert.isNull(forLibrary(shapes, ["g", "b"], "w"))
		assert.isNull(forLibrary(shapes, [], "w"))
	})

	it("puts a copy in the middle of the view, and an item taken out can be put back", async () => {
		const { layer, board } = world(() => {})
		const ada = person("ada@example.com", 5)
		board.whiteboardItems.add(
			{
				id: "one",
				name: "Login",
				shapes: [{ id: "z", kind: "rect", name: "z", x: 0, y: 0, w: 100, h: 60, text: "Login" }],
			},
			ada,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props)
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
			yield* TestHost.settle
			yield* page.click(button("Board menu"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Library" }))
			yield* TestHost.settle
			// its picture is marked to turn over in the dark, as the board's ink does (base.css)
			const picture = Locator.attr("data-board-ink", "")
			yield* page.expect(Locator.inside(button("Put Login on the board"), picture)).toExist()
			const undo = Locator.inside(Locator.attr("aria-label", "Library"), button("Undo"))
			const put = button("Put Login on the board")
			yield* page.expect(put).toExist()
			yield* page.click(put)
			yield* TestHost.settle
			const canvas = page.root.model()?.canvas
			assert.strictEqual(canvas?.shapes.length, 2)
			assert.strictEqual(canvas?.selection.length, 1)
			const [made] = canvas?.shapes.filter((shape) => shape.id !== "a") ?? []
			assert.deepStrictEqual(
				[made?.kind, made?.text, made?.parent ?? null],
				["rect", "Login", null],
			)
			assert.notStrictEqual(made?.id, "z")
			const names = () => board.whiteboardItems.list().map((item) => item.name)
			yield* page.click(button("Rename Login"))
			yield* TestHost.settle
			const field = HtmlLocator.role("textbox", { name: "Name of Login" })
			yield* page.type(field, "Sign in")
			yield* page.fire(field, "keydown", { key: "Enter" })
			yield* TestHost.settle
			assert.deepStrictEqual(names(), ["Sign in"])
			yield* page.click(undo)
			yield* TestHost.settle
			assert.deepStrictEqual(names(), ["Login"])
			yield* page.click(button("Remove Login from the library"))
			yield* TestHost.settle
			yield* page.expect(put).toBeAbsent()
			assert.strictEqual(board.whiteboardItems.list().length, 0)
			yield* page.click(undo)
			yield* TestHost.settle
			yield* page.expect(put).toExist()
			yield* page.click(button("Close library"))
			yield* page.expect(Locator.attr("aria-label", "Library items")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is filled from the menu of what is picked", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, props)
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
			const at = { x: 450, y: 300, target: "a", shift: false, alt: false, mod: false }
			yield* page.mounted(Track, {
				_tag: "PressedPointer",
				...at,
				button: 0,
				clicks: 1,
				handle: null,
				label: false,
			})
			yield* page.mounted(Track, { _tag: "ReleasedPointer", ...at })
			yield* TestHost.settle
			yield* page.fire(Locator.attr("data-board-canvas", ""), "contextmenu", {
				clientX: 40,
				clientY: 40,
				button: 2,
			})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Add to library/u }))
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.whiteboardItems.list().map((item) => [item.name, item.shapes.length]),
				[["Login", 1]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
