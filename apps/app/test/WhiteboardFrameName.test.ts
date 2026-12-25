import { center, rotatedBounds, rotatePoint } from "@kira/board/SketchGeometry"
import { assert, describe, it } from "vitest"
import { toScreen } from "../src/ui/uicontext/components/canvas/Camera.ts"
import { exportBounds, sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { frameTitleAt } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene, namedSide } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"

// A frame's name stands along the side seen on top, on the page, for a press, and in the picture.

const frame = (rotation: number, rest: Partial<Shape> = {}): Shape => ({
	id: "f",
	kind: "frame",
	name: "Plan",
	parent: null,
	x: 100,
	y: 100,
	w: 300,
	h: 160,
	rotation,
	...rest,
})
const CAMERA = { x: 40, y: 30, zoom: 0.5 }

/** The middle of the name's side, and a point `up` over it. */
const over = (f: Shape, up: number) => {
	const { at, turn, length } = namedSide(f)
	return rotatePoint({ x: at.x + length / 2, y: at.y - up }, at, turn)
}

describe("a turned frame's name", () => {
	it("stands over the top side, never upside down, at any angle", () => {
		for (let angle = -360; angle <= 360; angle += 7) {
			const f = frame(angle)
			const { turn } = namedSide(f)
			assert.isAtMost(Math.abs(turn), 45, `${angle}`)
			// on the frame's edge, and going up from it goes away from the frame
			const middle = center({ x: f.x, y: f.y, w: f.w, h: f.h })
			const on = over(f, 0)
			const local = rotatePoint(on, middle, -angle)
			const onEdge = [local.x - 100, local.x - 400, local.y - 100, local.y - 260]
			assert.isBelow(Math.min(...onEdge.map(Math.abs)), 1e-6, `${angle}`)
			assert.isBelow(on.y, middle.y)
			const away = over(f, 10)
			assert.isAbove(
				Math.hypot(away.x - middle.x, away.y - middle.y),
				Math.hypot(on.x - middle.x, on.y - middle.y),
			)
		}
		assert.deepStrictEqual(namedSide(frame(0)), { at: { x: 100, y: 100 }, turn: 0, length: 300 })
		const down = namedSide(frame(180))
		assert.closeTo(down.at.x, 100, 1e-6)
		assert.closeTo(down.at.y, 100, 1e-6)
		assert.strictEqual(namedSide(frame(90)).length, 160)
	})

	it("is pressed where it is written", () => {
		for (const angle of [0, 30, 90, 135, 180, -60]) {
			const f = frame(angle)
			const index = indexScene([f])
			const press = (up: number) => {
				const p = over(f, up / CAMERA.zoom)
				return frameTitleAt(index, CAMERA, toScreen(CAMERA, p))
			}
			assert.strictEqual(press(10), "f", `${angle}`)
			assert.isNull(press(30), `${angle}`)
			assert.isNull(press(-10), `${angle}`)
		}
	})

	it("is in the picture as on the page: there, inside its edges, and only on the board itself", () => {
		const options = { background: "#fff", look: "board", sketch: true } as const
		for (const angle of [0, 30, 90, 180]) {
			const f = frame(angle)
			const svg = sceneToSvg([f], options)?.svg ?? ""
			const { at, turn } = namedSide(f)
			const [, x, y, slant] =
				/<g transform="translate\((\S+) (\S+)\)(?: rotate\((\S+)\))?"><text/u.exec(svg) ?? []
			assert.closeTo(Number(x), at.x, 0.01)
			assert.closeTo(Number(y), at.y, 0.01)
			assert.closeTo(Number(slant ?? 0), turn, 0.01)
			const bounds = exportBounds([f])
			assert.isNotNull(bounds)
			const end = over(f, 24)
			assert.isAtLeast(end.y + 1e-6, bounds.y)
			assert.isAtMost(bounds.y, rotatedBounds(f, angle).y)
		}
		const inside = sceneToSvg(
			[frame(0), frame(0, { id: "in", name: "Within", parent: "f" })],
			options,
		)
		assert.include(inside?.svg, "Plan")
		assert.notInclude(inside?.svg, "Within")
	})
})
