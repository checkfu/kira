import { assert, describe, it } from "vitest"
import type { Point } from "../src/ui/uicontext/components/canvas/Geometry.ts"
import { Press, pendingOf, step, TrackEvent } from "../src/ui/uicontext/components/canvas/Track.ts"

// The press as one state value: what each event the DOM says makes of it, as the pure `step`
// answers. What the mount adds is the DOM itself — the frame, the capture, the browser's own
// replies — so here there is no page at all: events go in, the press and its messages come out.

const idle = () =>
	Press.Idle({
		pending: null,
		last: null,
		clicks: { x: 0, y: 0, t: -Infinity, n: 0 },
		fingers: new Map<number, Point>(),
	})

const hover = TrackEvent.Move({
	id: 1,
	at: { x: 10, y: 10 },
	kind: "mouse",
	pressure: 0,
	shift: false,
	alt: false,
	mod: false,
	ui: false,
	minimap: null,
})

const press = (
	at: Point,
	t: number,
	over: Partial<Extract<TrackEvent, { readonly _tag: "Down" }>> = {},
) =>
	TrackEvent.Down({
		id: 1,
		at,
		kind: "mouse",
		button: 0,
		pressure: 0,
		shift: false,
		alt: false,
		ctrl: false,
		meta: false,
		mac: false,
		ui: false,
		minimap: null,
		t,
		...over,
	})

describe("a press that lands while a hover move waits for its frame", () => {
	const [hovering, hoverMessages] = step(idle(), hover)
	const [, messages] = step(hovering, press({ x: 30, y: 30 }, 1000))

	it("queues the hover move, telling nothing yet", () => {
		assert.deepStrictEqual(hoverMessages, [])
		assert.notEqual(pendingOf(hovering), null)
	})

	it("tells the hover move first, unpressed, at the point it hovered", () => {
		assert.deepStrictEqual(
			messages.map((message) => message._tag),
			["MovedPointer", "PressedPointer"],
		)
		const [moved] = messages
		assert.ok(moved?._tag === "MovedPointer")
		assert.deepStrictEqual(
			{ x: moved.x, y: moved.y, pressed: moved.pressed },
			{ x: 10, y: 10, pressed: false },
		)
	})

	it("presses at the point that was pressed, counted as the first", () => {
		const [, pressed] = messages
		assert.ok(pressed?._tag === "PressedPointer")
		assert.deepStrictEqual(
			{ x: pressed.x, y: pressed.y, clicks: pressed.clicks },
			{ x: 30, y: 30, clicks: 1 },
		)
	})
})

describe("two fingers landing while the minimap is pressed", () => {
	const [minimapPress, minimapMessages] = step(
		idle(),
		press({ x: 0, y: 0 }, 0, {
			minimap: { x: 0.5, y: 0.5 },
		}),
	)
	const finger = (id: number, x: number) =>
		press({ x, y: 100 }, 500, { id, kind: "touch" as const })
	const [oneFinger] = step(minimapPress, finger(1, 100))
	const [pinched, pinchMessages] = step(oneFinger, finger(2, 140))
	const [again, pressedMessages] = step(pinched, press({ x: 200, y: 200 }, 2000, { id: 3 }))
	const [_letGo, releasedMessages] = step(
		again,
		TrackEvent.Up({ id: 3, at: { x: 200, y: 200 }, shift: false, alt: false, mod: false }),
	)

	it("takes the minimap's press, and the first finger joins the glass", () => {
		assert.deepStrictEqual(
			minimapMessages.map((message) => message._tag),
			["PressedMinimap"],
		)
		assert.equal(minimapPress._tag, "Minimap")
		assert.equal(oneFinger._tag, "Minimap")
		assert.equal(oneFinger.fingers.size, 1)
	})

	it("ends the minimap press when the second finger lands", () => {
		assert.deepStrictEqual(
			pinchMessages.map((message) => message._tag),
			["CancelledPointer"],
		)
		assert.equal(pinched._tag, "Pinch")
		assert.equal(pinched.fingers.size, 2)
	})

	it("lets the next release reach the canvas", () => {
		assert.deepStrictEqual(
			pressedMessages.map((message) => message._tag),
			["PressedPointer"],
		)
		assert.deepStrictEqual(
			releasedMessages.map((message) => message._tag),
			["ReleasedPointer"],
		)
	})
})

describe("a pinch that begins during a carry", () => {
	const [pressing, pressMessages] = step(
		idle(),
		press({ x: 100, y: 100 }, 500, { id: 1, kind: "touch" as const }),
	)
	const carry = TrackEvent.Move({
		id: 1,
		at: { x: 140, y: 120 },
		kind: "touch",
		pressure: 0,
		shift: false,
		alt: false,
		mod: false,
		ui: false,
		minimap: null,
	})
	const [carrying, carryMessages] = step(pressing, carry)
	const [pinched, pinchMessages] = step(
		carrying,
		press({ x: 170, y: 120 }, 600, { id: 2, kind: "touch" as const }),
	)
	const [one, firstUp] = step(
		pinched,
		TrackEvent.Up({ id: 1, at: { x: 140, y: 120 }, shift: false, alt: false, mod: false }),
	)
	const [bothUp, secondUp] = step(
		one,
		TrackEvent.Up({ id: 2, at: { x: 170, y: 120 }, shift: false, alt: false, mod: false }),
	)

	it("carries as a pressed move after its own press", () => {
		assert.deepStrictEqual(
			pressMessages.map((message) => message._tag),
			["PressedPointer"],
		)
		assert.deepStrictEqual(carryMessages, [])
		assert.equal(carrying._tag, "Canvas")
	})

	it("ends the carry with a cancel, not another press and not a release", () => {
		assert.deepStrictEqual(
			pinchMessages.map((message) => message._tag),
			["CancelledPointer"],
		)
		assert.equal(pinched._tag, "Pinch")
		assert.deepStrictEqual(firstUp, [])
		assert.deepStrictEqual(secondUp, [])
	})

	it("is over when the last finger lifts: the press is idle again, not a pinch of no fingers", () => {
		assert.equal(one._tag, "Pinch")
		assert.equal(bothUp._tag, "Idle")
		assert.equal(bothUp.fingers.size, 0)
	})
})

describe("a Control press", () => {
	const control = (mac: boolean) =>
		step(idle(), press({ x: 30, y: 30 }, 1000, { ctrl: true, mac })).map((each) =>
			Array.isArray(each) ? each.map((message) => message._tag) : each._tag,
		)

	it("is a right click on a Mac, and opens the menu", () => {
		assert.deepStrictEqual(control(true), ["Idle", ["OpenedMenu"]])
	})

	it("is a press with Mod elsewhere, as the platform says it", () => {
		assert.deepStrictEqual(control(false), ["Canvas", ["PressedPointer"]])
	})
})

describe("a modifier key pressed mid-drag", () => {
	const shift = TrackEvent.Modify({ key: "Shift", shift: true, alt: false, mod: false })
	const [pressing] = step(idle(), press({ x: 30, y: 30 }, 1000))
	const [dragging] = step(pressing, TrackEvent.Move({ ...hover, at: { x: 60, y: 40 }, id: 1 }))

	it("tells the drag where the pointer last was, with the key held", () => {
		const [, told] = step(dragging, shift)
		assert.deepStrictEqual(
			told.map((message) => message._tag),
			["MovedPointer"],
		)
	})

	it("tells a press on the minimap nothing: it is no drag of the board", () => {
		const [gliding] = step(idle(), press({ x: 0, y: 0 }, 0, { minimap: { x: 0.5, y: 0.5 } }))
		assert.equal(gliding._tag, "Minimap")
		assert.deepStrictEqual(step(gliding, shift)[1], [])
	})
})
