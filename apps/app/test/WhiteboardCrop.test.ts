import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { boardFile } from "../src/ui/uicontext/components/canvas/BoardFile.ts"
import { readBoard } from "../src/ui/uicontext/components/canvas/BoardPaste.ts"
import { croppedBy, wholeOf } from "../src/ui/uicontext/components/canvas/Crop.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"
import { keys, worked } from "./worked.ts"

// Cropping a picture: what shows is a part of it, and the whole of it is kept.

const DATA = "data:image/png;base64,AAAA"
const picture: Shape = {
	id: "p",
	kind: "image",
	name: "Photo",
	parent: null,
	x: 100,
	y: 100,
	w: 200,
	h: 100,
	src: DATA,
}
const at = { button: 0, clicks: 1, label: false, ...keys }

/** A picture opened for cropping by Enter, and dragged from one place to another. */
const opened = (shape: Shape = picture) => {
	const board = worked([shape], "select", ["p"])
	board.press("Enter")
	const drag = (
		handle: string | null,
		from: readonly [number, number],
		to: readonly [number, number],
	) => {
		board.send({ _tag: "PressedPointer", x: from[0], y: from[1], target: "p", handle, ...at })
		board.send({
			_tag: "MovedPointer",
			x: to[0],
			y: to[1],
			target: "p",
			pressed: true,
			...keys,
		})
		board.send({ _tag: "ReleasedPointer", x: to[0], y: to[1], target: "p", ...keys })
		const { x, y, w, h, crop } = board.first()
		return { box: [x, y, w, h], crop: crop === undefined ? null : [crop.x, crop.y, crop.w, crop.h] }
	}
	return { ...board, drag }
}

describe("cropping a picture", () => {
	it("takes in a side, gives it back, and stops at the picture's edge", () => {
		const board = opened()
		assert.strictEqual(board.gesture()._tag, "Cropping")
		assert.deepStrictEqual(board.drag("e", [300, 150], [250, 150]), {
			box: [100, 100, 150, 100],
			crop: [0, 0, 0.75, 1],
		})
		assert.deepStrictEqual(board.drag("nw", [100, 100], [150, 125]), {
			box: [150, 125, 100, 75],
			crop: [0.25, 0.25, 0.5, 0.75],
		})
		// the picture has not moved: what is left of it is where it was
		assert.deepStrictEqual(wholeOf(board.first()), { x: 100, y: 100, w: 200, h: 100 })
		assert.deepStrictEqual(board.drag("nw", [150, 125], [-900, -900]), {
			box: [100, 100, 150, 100],
			crop: [0, 0, 0.75, 1],
		})
		// never to nothing
		assert.deepStrictEqual(board.drag("e", [250, 150], [-900, 150]).box, [100, 100, 10, 100])
	})

	it("moves the picture under what shows, no further than its edges", () => {
		const board = opened({ ...picture, w: 100, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } })
		assert.deepStrictEqual(board.drag(null, [150, 150], [130, 150]), {
			box: [100, 100, 100, 100],
			crop: [0.35, 0, 0.5, 1],
		})
		assert.deepStrictEqual(board.drag(null, [150, 150], [900, 900]).crop, [0, 0, 0.5, 1])
	})

	it("holds the rest still when the picture is turned", () => {
		// a quarter turn: its right side is at the bottom
		const turned = { ...picture, rotation: 90 }
		const cut = croppedBy(turned, {
			what: "e",
			start: { x: 200, y: 250 },
			current: { x: 200, y: 200 },
		})
		assert.deepStrictEqual([cut.w, cut.h], [150, 100])
		// its top, on screen, is where it was: 50 over the middle of the box it had
		assert.strictEqual(cut.y + cut.h / 2 - cut.w / 2, 50)
	})

	it("ends by Escape, Enter or a press elsewhere, and by double-click begins", () => {
		const board = opened()
		board.press("Escape")
		assert.strictEqual(board.gesture()._tag, "Idle")
		board.doubled([150, 150], "p")
		assert.strictEqual(board.gesture()._tag, "Cropping")
		board.click([700, 700])
		assert.strictEqual(board.gesture()._tag, "Idle")
		assert.deepStrictEqual(board.selection(), [])
		const locked = worked([{ ...picture, locked: true }], "select", ["p"])
		locked.press("Enter")
		assert.strictEqual(locked.gesture()._tag, "Idle")
	})

	it("is one step to undo, and sizing keeps the part", () => {
		const board = opened()
		board.drag("e", [300, 150], [250, 150])
		board.undo()
		assert.isUndefined(board.first().crop)
		const cropped = worked([{ ...picture, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } }], "select", ["p"])
		cropped.pull("se", [300, 200], [500, 300])
		assert.deepStrictEqual(cropped.first().crop, { x: 0.5, y: 0, w: 0.5, h: 1 })
		assert.strictEqual(cropped.first().w, 400)
	})

	it("is kept in a saved file and drawn in a saved picture", () => {
		const cropped = { ...picture, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } }
		assert.deepStrictEqual(
			readBoard(boardFile([cropped], new Map()))?.shapes[0]?.crop,
			cropped.crop,
		)
		const svg = sceneToSvg([cropped], { sketch: false, background: null, padding: 0 })?.svg ?? ""
		assert.include(svg, '<svg width="200" height="100" overflow="hidden">')
		assert.include(svg, 'x="-200" y="0" width="400" height="100"')
	})

	it("is read from another board's file, in the picture's own pixels", () => {
		const element = {
			id: "e",
			type: "image",
			x: 0,
			y: 0,
			width: 100,
			height: 50,
			fileId: "f",
			crop: { x: 200, y: 0, width: 400, height: 300, naturalWidth: 800, naturalHeight: 600 },
		}
		const read = readBoard(
			JSON.stringify({ version: 2, elements: [element], files: { f: { dataURL: DATA } } }),
		)
		assert.deepStrictEqual(read?.shapes[0]?.crop, { x: 0.25, y: 0, w: 0.5, h: 0.5 })
		assert.strictEqual(read?.left, 0)
	})

	it("is offered in the panel for one picture, and shows the rest of it around", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, {
				id: "w",
				label: "Board",
				shapes: [picture],
				mark: 1,
				sending: false,
				peers: [],
				pins: [],
				shown: null,
				locked: false,
				prefix: "t",
			})
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
			yield* TestHost.settle
			const crop = HtmlLocator.role("button", { name: "Crop" })
			const around = Locator.attr("data-crop-around", "")
			yield* page.expect(crop).toBeAbsent()
			yield* page.mounted(Track, {
				_tag: "PressedKey",
				key: "a",
				repeat: false,
				...keys,
				mod: true,
			})
			yield* TestHost.settle
			yield* page.expect(around).toBeAbsent()
			yield* page.click(crop)
			yield* TestHost.settle
			yield* page.expect(around).toExist()
			yield* page.mounted(Track, { _tag: "PressedKey", key: "Escape", repeat: false, ...keys })
			yield* page.expect(around).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
