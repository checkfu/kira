import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { matchesOf, NOTHING_SOUGHT, steppedTo } from "../src/whiteboard/Finding.ts"
import { world } from "./world.ts"
import { worked } from "./worked.ts"

// Words are found on a board wherever they are written, and the view goes to each.

const shape = (id: string, x: number, y: number, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "text",
	name: id,
	parent: null,
	x,
	y,
	w: 100,
	h: 40,
	...more,
})
const shapes = [
	shape("note", 4000, 900, { kind: "sticky", text: "Ship the\nlogin page" }),
	shape("frame", 0, 2000, { kind: "frame", name: "Login flow", w: 400, h: 400 }),
	shape("box", 0, 0, { kind: "rect" }),
	shape("words", 10, 10, { parent: "box", text: "Login" }),
	shape("gone", 500, 0, { text: "login", hidden: true }),
	// a name nobody sees on a whiteboard is not found
	shape("login", 900, 0, { kind: "ellipse" }),
]

describe("finding words on a board", () => {
	it("finds a Greek prefix ending in sigma inside a longer word", () => {
		assert.deepStrictEqual(matchesOf([shape("note", 0, 0, { text: "ΚΟΣΜΟΣ" })], "ΚΟΣ"), ["note"])
	})

	it("looks in text, labels, notes and frame names, in reading order", () => {
		assert.deepStrictEqual(matchesOf(shapes, "login"), ["words", "note", "frame"])
		assert.deepStrictEqual(matchesOf(shapes, " the  LOGIN "), ["note"])
		assert.deepStrictEqual(matchesOf(shapes, "  "), [])
		// round at either end, and from a match that has gone
		const last = { ...NOTHING_SOUGHT, at: 2 }
		assert.strictEqual(steppedTo(last, 3, 1).at, 0)
		assert.strictEqual(steppedTo(NOTHING_SOUGHT, 3, -1).at, 2)
		assert.strictEqual(steppedTo(last, 2, 1).at, 0)
		assert.strictEqual(steppedTo(last, 0, 1).at, 2)
	})

	it("moves the view to a match out of sight, near enough to read", () => {
		const board = worked(shapes, "select", [], {}, { showNear: true })
		board.send({ _tag: "ChangedShow", show: "words:1" })
		assert.deepStrictEqual(board.camera(), { x: 0, y: 0, zoom: 1 })
		board.send({ _tag: "ChangedShow", show: "note:2" })
		assert.deepStrictEqual(board.camera(), { x: 3550, y: 520, zoom: 1 })
		for (let turn = 0; turn < 3; turn++) {
			board.send({ _tag: "ScrolledWheel", x: 0, y: 0, dx: 0, dy: 5000, zoom: true })
		}
		assert.isBelow(board.camera().zoom, 0.5)
		board.send({ _tag: "ChangedShow", show: "words:3" })
		assert.strictEqual(board.camera().zoom, 1)
	})

	it("opens by Mod+F, counts, and steps with Enter", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, {
				id: "w",
				label: "Board",
				shapes,
				mark: 1,
				sending: false,
				peers: [],
				pins: [],
				shown: null,
				// looked at, not changed: it can still be searched
				locked: true,
				prefix: "t",
			})
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
			const field = HtmlLocator.role("textbox", { name: "Find on this board" })
			const here = Locator.attr("data-mark", "here")
			const found = Locator.attr("data-mark", "found")
			yield* page.expect(field).toBeAbsent()
			// typed in a field beside the board, a comment's: the key is the browser's
			yield* page.press("f", { meta: true, editable: true })
			yield* page.expectIgnored()
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			yield* page.press("f", { meta: true })
			// in a field of the board's own it picks what is there, to type over
			const asked = page.root.model()?.finding.ask ?? 0
			const board = Locator.attr("data-canvas-keys", "")
			yield* page.keydown(board, "f", { meta: true, editable: true })
			assert.strictEqual(page.root.model()?.finding.ask, asked + 1)
			yield* page.type(field, "login")
			yield* page.expect(Locator.text("1 of 3")).toExist()
			yield* page.expect(here).toHaveCount(1)
			yield* page.expect(found).toHaveCount(2)
			yield* page.fire(field, "keydown", { key: "Enter" })
			yield* page.expect(Locator.text("2 of 3")).toExist()
			yield* page.fire(field, "keydown", { key: "Enter", shift: true })
			yield* page.fire(field, "keydown", { key: "Enter", shift: true })
			yield* page.expect(Locator.text("3 of 3")).toExist()
			yield* page.type(field, "nothing like it")
			yield* page.expect(Locator.text("No matches")).toExist()
			yield* page.fire(field, "keydown", { key: "Escape" })
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(found).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
