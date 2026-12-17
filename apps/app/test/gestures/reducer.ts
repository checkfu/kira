import { Schema } from "effect"
import { answerCanvas, canvasState } from "../../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../../src/ui/uicontext/components/canvas/Editor.ts"
import { settle } from "../../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../../src/ui/uicontext/components/canvas/Scene.ts"
import { CanvasTool, reduce } from "../../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type { Point } from "../../src/ui/uicontext/components/canvas/Geometry.ts"
import type {
	CanvasViewportEvents,
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
} from "../../src/ui/uicontext/components/canvas/Viewport.core.ts"
import {
	DOUBLE_MS,
	Press,
	step,
	TrackEvent,
} from "../../src/ui/uicontext/components/canvas/Track.ts"
import type {
	Kind,
	Press as Pressed,
	TrackEvent as Event,
} from "../../src/ui/uicontext/components/canvas/Track.ts"
import type { Act, Place } from "./contract.ts"
import { atPart, isAnchor } from "./contract.ts"

// A whiteboard worked by the reducer alone, through the same door the browser goes through: every
// act is said as the DOM would say it, a `TrackEvent`; the pure `step` makes of it what it makes
// in the browser, and the messages it offers go to `reduce`. No page: the scene and the camera say
// where everything is on screen, the clock is the runner's own, and what the board was asked is
// read off the reducer's own events.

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

const rested = (): Pressed =>
	Press.Idle({
		pending: null,
		clicks: { x: 0, y: 0, t: -Infinity, n: 0 },
		fingers: new Map<number, Point>(),
	})

/** The last of what the board was asked for, by the shape or layer it names; undefined when none was. */
const lastFor = (
	asked: ReadonlyArray<CanvasViewportEvents>,
	kind: "RequestedMenu" | "RequestedComment",
): string | null | undefined =>
	kind === "RequestedMenu"
		? asked.findLast((each) => each._tag === "RequestedMenu")?.target
		: asked.findLast((each) => each._tag === "RequestedComment")?.shape

/** A whiteboard with its camera at `zoom`, pressed with a mouse, a pen or a finger. */
export const board = (shapes: ReadonlyArray<Shape>, zoom = 1, kind: Kind = "mouse") => {
	let state: CanvasState = { ...canvasState(settle(shapes)), selection: [] }
	let m = model(zoom)
	let tool: CanvasTool = "select"
	let press = rested()
	// the clock every press is stamped with, in the event's own milliseconds. A click lets the
	// double-click window pass before what follows it, as the contract says a click does
	let now = 0
	const asked: Array<CanvasViewportEvents> = []
	const props = (): CanvasViewportProps => ({
		label: "Board",
		shapes: state.shapes,
		selection: state.selection,
		tool,
		sketch: true,
		snap: false,
		idPrefix: "t",
	})
	const send = (message: CanvasViewportMessage) => {
		const result = reduce(props(), m, message)
		m = result.model
		asked.push(...result.events)
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	const tell = (event: Event, gap = 0) => {
		now += gap
		const [next, messages] = step(press, event)
		press = next
		for (const message of messages) {
			send(message)
		}
	}
	const byId = (id: string): Shape => {
		const s = state.shapes.find((each) => each.id === id)
		if (s === undefined) {
			throw new Error(`No shape ${id} on the board`)
		}
		return s
	}
	/** A shape's box on the screen, from the world and the camera as it stands now. */
	const onScreen = (s: Shape) => ({
		x: (s.x - m.camera.x) * m.camera.zoom,
		y: (s.y - m.camera.y) * m.camera.zoom,
		w: s.w * m.camera.zoom,
		h: s.h * m.camera.zoom,
	})
	const at = (place: Place): Point => {
		if (!isAnchor(place)) {
			if ("x" in place) {
				return { x: place.x, y: place.y }
			}
			throw new Error(`a press on "${place.button}" is the page's to make, not the reducer's`)
		}
		return atPart(onScreen(byId(place.shape)), place.part)
	}
	let pointer: Point = { x: 0, y: 0 }
	const down = (at: Point, over: Partial<Extract<Event, { readonly _tag: "Down" }>> = {}) =>
		tell(
			TrackEvent.Down({
				id: 1,
				at,
				client: at,
				kind,
				button: 0,
				pressure: 0,
				shift: false,
				alt: false,
				ctrl: false,
				meta: false,
				mac: false,
				ui: false,
				minimap: null,
				t: now,
				...over,
			}),
		)
	const move = (at: Point) =>
		tell(
			TrackEvent.Move({
				id: 1,
				at,
				kind,
				pressure: 0,
				shift: false,
				alt: false,
				mod: false,
				ui: false,
				minimap: null,
			}),
		)
	const up = (at: Point, id = 1) =>
		tell(TrackEvent.Up({ id, at, shift: false, alt: false, mod: false }))
	/** Press, carry by so much through its middle, and let go: what the browser's drag does. */
	const drag = (from: Point, by: readonly [number, number]) => {
		const to = { x: from.x + by[0], y: from.y + by[1] }
		down(from)
		move({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
		move(to)
		up(to)
		pointer = to
	}
	/** Press and let go in one place, then the double-click window passes. */
	const click = (at: Point) => {
		down(at)
		up(at)
		pointer = at
		now += DOUBLE_MS + 1
	}
	const named: Record<string, string> = {}
	/** What one act says, as the DOM would say it. */
	const say = (act: Act) => {
		switch (act.act) {
			case "tool":
				if (Schema.is(CanvasTool)(act.tool)) {
					tool = act.tool
				}
				return
			case "zoom":
				m = { ...m, camera: { ...m.camera, zoom: act.zoom } }
				return
			case "draw": {
				const from = at(act.from)
				const to = at(act.to)
				drag(from, [to.x - from.x, to.y - from.y])
				const made = state.selection.at(-1)
				if (made !== undefined) {
					named[act.name] = made
				}
				return
			}
			case "pen":
				throw new Error("the pen draws on the design's stage, which only the browser has")
			case "dropPicture":
				throw new Error("a picture is let go on the stage, which only the browser has")
			case "press":
				pointer = at(act.at)
				down(pointer)
				return
			case "moveBy":
				pointer = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
				move(pointer)
				return
			case "release":
				if (press._tag === "Pinch") {
					// both fingers lift
					for (const id of press.fingers.keys()) {
						up(pointer, id)
					}
					return
				}
				up(pointer)
				return
			case "second": {
				// the other finger stays where it is; this one lands beside it
				const on = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
				tell(
					TrackEvent.Down({
						id: 2,
						at: on,
						client: on,
						kind: "touch",
						button: 0,
						pressure: 0,
						shift: false,
						alt: false,
						ctrl: false,
						meta: false,
						mac: false,
						ui: false,
						minimap: null,
						t: now,
					}),
				)
				pointer = on
				return
			}
			case "click":
				click(at(act.at))
				return
			case "double": {
				const on = at(act.at)
				const mod = act.mod === true
				down(on, { meta: mod })
				up(on)
				down(on, { meta: mod, t: now + 50 })
				up(on)
				pointer = on
				now += DOUBLE_MS + 1
				return
			}
			case "menu":
				tell(
					TrackEvent.Down({
						id: 1,
						at: at(act.at),
						client: at(act.at),
						kind: "mouse",
						button: 2,
						pressure: 0,
						shift: false,
						alt: false,
						ctrl: false,
						meta: false,
						mac: false,
						ui: false,
						minimap: null,
						t: now,
					}),
				)
				return
			case "drag":
				drag(at(act.from), act.by)
				return
			case "hover":
				move(at(act.at))
				return
		}
	}
	return {
		at,
		act: (act: Act) => {
			say(act)
			// every move waits for its frame, as the mount folds it: the frame comes after the act
			tell(TrackEvent.Frame())
		},
		/** each shape's box in the world, as the board has it now */
		boxes: () =>
			Object.fromEntries(state.shapes.map((s) => [s.id, { x: s.x, y: s.y, w: s.w, h: s.h }])),
		picked: () => [...state.selection].sort(),
		/** the shape the pointer lights: what a hover says a press here would pick */
		hovered: () => m.hover,
		/** the layer or shape the last menu asked was for; undefined when none was */
		menuTarget: () => lastFor(asked, "RequestedMenu"),
		/** whether words are being typed in place */
		typing: () => m.editing !== null,
		/** the shape the last comment was asked on; undefined when none was */
		commentOn: () => lastFor(asked, "RequestedComment"),
		/** the ends of the last arrow the acts drew, by the shape each is on; undefined when none was */
		arrowEnds: () => {
			const arrow = state.shapes.findLast(
				(s) => s.kind === "arrow" && !shapes.some((each) => each.id === s.id),
			)
			return arrow === undefined
				? undefined
				: { from: arrow.from?.shape ?? null, to: arrow.to?.shape ?? null }
		},
		/** what the acts made, by the name the scenario gives it */
		named: () => Object.values(named),
	}
}
