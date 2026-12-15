import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { boardFile } from "../src/ui/uicontext/components/canvas/BoardFile.ts"
import { readBoard } from "../src/ui/uicontext/components/canvas/BoardPaste.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { inkOutline } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board, MeasureWidth } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"
import { keys, worked } from "./worked.ts"

// Drawing with a stylus: its pressure is the width of the line, and once one is used fingers move
// around the board.

const press = { button: 0, clicks: 1, target: null, handle: null, label: false, ...keys }

/** A stroke across the board, pressed this hard at each point; null is a mouse. */
const drawn = (pressures: ReadonlyArray<number | null>, tool: "pen" | "highlighter" = "pen") => {
	const board = worked([], tool, [])
	pressures.forEach((each, at) => {
		const here = { x: 100 + at * 20, y: 100, ...(each !== null && { pressure: each }) }
		board.send(
			at === 0
				? { _tag: "PressedPointer", ...here, ...press, ...(each !== null && { pen: true }) }
				: { _tag: "MovedPointer", ...here, target: null, pressed: true, ...keys },
		)
	})
	board.send({ _tag: "ReleasedPointer", x: 100, y: 100, target: null, ...keys })
	return board.first()
}

describe("a stylus on a whiteboard", () => {
	it("is kept with how hard it pressed, a mouse's line without", () => {
		assert.deepStrictEqual(drawn([0.2, 0.504, 0.9]).pressures, [0.2, 0.5, 0.9])
		assert.isUndefined(drawn([null, null, null]).pressures)
		// a highlighter is one width
		assert.isUndefined(drawn([0.2, 0.5], "highlighter").pressures)
	})

	it("keeps one pressure for each point when points too near are left out", () => {
		const board = worked([], "pen", [])
		board.send({ _tag: "PressedPointer", x: 0, y: 0, pressure: 0.1, pen: true, ...press })
		for (const [x, pressure] of [
			[10, 0.2],
			[10.5, 0.3],
			[11, 0.4],
			[30, 0.5],
		] as const) {
			board.send({ _tag: "MovedPointer", x, y: 0, pressure, target: null, pressed: true, ...keys })
		}
		const gesture = board.gesture()
		assert.deepStrictEqual(gesture._tag === "Drawing" ? [gesture.points, gesture.pressures] : [], [
			[
				[0, 0],
				[10, 0],
				[30, 0],
			],
			[0.1, 0.2, 0.5],
		])
	})

	it("draws wider where it pressed harder", () => {
		const points = Array.from({ length: 12 }, (_, at) => [at * 5, 0] as const)
		// one side of the line, up to its round end, is places, x then y: the line runs along 0, so the
		// furthest y is half its width
		const reach = (pressure: number) => {
			const [side = ""] = inkOutline(
				points,
				10,
				points.map(() => pressure),
			).split("A")
			const places = side.match(/-?\d+(?:\.\d+)?/gu) ?? []
			return Math.max(
				...places.filter((_, at) => at % 2 === 1).map((each) => Math.abs(Number(each))),
			)
		}
		assert.isAbove(reach(0.9), reach(0.4) * 1.5)
		// a list that lost some is not used
		assert.strictEqual(inkOutline(points, 10, [0.9]), inkOutline(points, 10))
	})

	it("keeps its pressure in a saved file", () => {
		const stroke = drawn([0.2, 0.5, 0.9])
		const read = readBoard(boardFile([stroke], new Map()))
		assert.deepStrictEqual(read?.shapes[0]?.pressures, [0.2, 0.5, 0.9])
	})

	it("in pen mode leaves the fingers to move around, with a tool that draws", () => {
		const gesture = (
			tool: "pen" | "rect" | "select",
			by: { readonly touch?: true; readonly pen?: true },
		) => {
			const board = worked([], tool, [], {}, { penMode: true })
			board.send({ _tag: "PressedPointer", x: 0, y: 0, ...press, ...by })
			return board.gesture()._tag
		}
		assert.strictEqual(gesture("pen", { touch: true }), "Panning")
		assert.strictEqual(gesture("rect", { touch: true }), "Panning")
		assert.strictEqual(gesture("pen", { pen: true }), "Drawing")
		assert.strictEqual(gesture("pen", {}), "Drawing")
		// a finger still picks
		assert.strictEqual(gesture("select", { touch: true }), "Marquee")
	})

	it("turns pen mode on when first used, with a button to turn it off", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const shapes: ReadonlyArray<Shape> = []
			const page = yield* HtmlPlay.make(Board, {
				id: "w",
				label: "Board",
				shapes,
				mark: 1,
				sending: false,
				peers: [],
				pins: [],
				shown: null,
				locked: false,
				prefix: "t",
			})
			yield* TestHost.settle
			const mode = HtmlLocator.role("button", { name: "Draw with the pen, move with fingers" })
			yield* page.mounted(Track, { _tag: "PressedPointer", x: 0, y: 0, ...press })
			yield* page.expect(mode).toBeAbsent()
			yield* page.mounted(Track, { _tag: "PressedPointer", x: 0, y: 0, pen: true, ...press })
			yield* TestHost.settle
			yield* page.expect(mode).toHaveAttribute("aria-pressed", "true")
			yield* page.click(mode)
			yield* page.expect(mode).toHaveAttribute("aria-pressed", "false")
			// turned off, the pen does not turn it on again
			yield* page.mounted(Track, { _tag: "PressedPointer", x: 0, y: 0, pen: true, ...press })
			yield* TestHost.settle
			yield* page.expect(mode).toHaveAttribute("aria-pressed", "false")
			// on a phone its button takes a tool's place, so what is after it stays on the screen: the
			// tool is in More
			yield* page.mounted(MeasureWidth, { _tag: "MeasuredWidth", narrow: true })
			yield* page.expect(mode).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /^Rectangle/u })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /^Arrow/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More tools" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Arrow" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: /^Arrow/u }))
				.toHaveAttribute("aria-pressed", "true")
			yield* page.expect(HtmlLocator.role("button", { name: /^Rectangle/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
