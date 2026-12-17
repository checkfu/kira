import { answerCanvas, canvasState } from "../../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../../src/ui/uicontext/components/canvas/Editor.ts"
import { settle } from "../../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../../src/ui/uicontext/components/canvas/Scene.ts"
import { reduce } from "../../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
} from "../../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type { Act, Place } from "./contract.ts"
import { atPart } from "./contract.ts"

// A whiteboard worked by the reducer alone: the scene and the camera say where everything is on
// screen, the messages carry nothing but points, and the acts are the contract's own.

const keys = { shift: false, alt: false, mod: false }
const SIZE = { w: 1280, h: 800 }

const model = (zoom: number): CanvasViewportModel => ({
	camera: { x: 0, y: 0, zoom },
	size: SIZE,
	gesture: { _tag: "Idle" },
	hover: null,
	pointer: null,
	space: false,
	alt: false,
	scope: null,
	editing: null,
	draft: "",
	holdDraft: false,
	revealed: null,
	pendingReveal: null,
	trail: [],
	nonce: "t",
	counter: 0,
})

/** A shape's box on the screen, from the world and the camera. */
const onScreen = (
	s: Shape,
	camera: { readonly x: number; readonly y: number; readonly zoom: number },
) => ({
	x: (s.x - camera.x) * camera.zoom,
	y: (s.y - camera.y) * camera.zoom,
	w: s.w * camera.zoom,
	h: s.h * camera.zoom,
})

export const board = (shapes: ReadonlyArray<Shape>, zoom = 1) => {
	let state: CanvasState = { ...canvasState(settle(shapes)), selection: [] }
	const camera = model(zoom).camera
	let m = model(zoom)
	const props = (): CanvasViewportProps => ({
		label: "Board",
		shapes: state.shapes,
		selection: state.selection,
		tool: "select",
		sketch: true,
		snap: false,
		idPrefix: "t",
	})
	const send = (message: CanvasViewportMessage) => {
		const result = reduce(props(), m, message)
		m = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	const byId = (id: string): Shape => {
		const s = state.shapes.find((each) => each.id === id)
		if (s === undefined) {
			throw new Error(`No shape ${id} on the board`)
		}
		return s
	}
	const at = (place: Place): { readonly x: number; readonly y: number } => {
		if ("x" in place) {
			return place
		}
		return atPart(onScreen(byId(place.shape), camera), place.part)
	}
	let pointer = { x: 0, y: 0 }
	// what the browser counts: a press soon after a release where the last one landed is the next
	// click of a double. A move or another press breaks the count, as the near-and-soon window does
	let lastRelease: { readonly x: number; readonly y: number } | null = null
	const clicks = (at: { readonly x: number; readonly y: number }) => {
		const soon = lastRelease !== null && lastRelease.x === at.x && lastRelease.y === at.y
		lastRelease = null
		return soon ? 2 : 1
	}
	return {
		at,
		act: (act: Act) => {
			switch (act.act) {
				case "tool":
				case "zoom":
					// the board's tools and zoom are the page's: the reducer is told the tool it has
					return
				case "draw":
					throw new Error("a draw is not replayed here yet")
				case "second":
					// the two fingers are the browser's to say; here the release they end is what is
					// replayed, and the carry it gives up is the gesture's own to have moved
					break
				case "press": {
					pointer = at(act.at)
					send({ _tag: "PressedPointer", ...pointer, button: 0, clicks: clicks(pointer), ...keys })
					return
				}
				case "moveBy": {
					pointer = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
					send({ _tag: "MovedPointer", ...pointer, pressed: true, ...keys })
					return
				}
				case "release":
					send({ _tag: "ReleasedPointer", ...pointer, ...keys })
					lastRelease = pointer
					return
				case "click": {
					const p = at(act.at)
					send({ _tag: "PressedPointer", ...p, button: 0, clicks: clicks(p), ...keys })
					send({ _tag: "ReleasedPointer", ...p, ...keys })
					lastRelease = p
					return
				}
				case "drag": {
					pointer = at(act.from)
					const to = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
					send({ _tag: "PressedPointer", ...pointer, button: 0, clicks: clicks(pointer), ...keys })
					send({
						_tag: "MovedPointer",
						x: pointer.x + act.by[0] / 2,
						y: pointer.y + act.by[1] / 2,
						pressed: true,
						...keys,
					})
					send({ _tag: "MovedPointer", ...to, pressed: true, ...keys })
					send({ _tag: "ReleasedPointer", ...to, ...keys })
					pointer = to
					return
				}
				case "hover": {
					const p = at(act.at)
					send({ _tag: "MovedPointer", ...p, pressed: false, ...keys })
					return
				}
			}
		},
		/** each shape's box in the world, as the board has it now */
		boxes: () =>
			Object.fromEntries(state.shapes.map((s) => [s.id, { x: s.x, y: s.y, w: s.w, h: s.h }])),
		picked: () => [...state.selection].sort(),
		/** the shape the pointer lights: what a hover says a press here would pick */
		hovered: () => m.hover,
	}
}
