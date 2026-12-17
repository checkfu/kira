import { assert, describe, it } from "vitest"
import type { Point } from "../src/ui/uicontext/components/canvas/Geometry.ts"
import {
	Press,
	step,
	TrackEffect,
	TrackEvent,
} from "../src/ui/uicontext/components/canvas/Track.ts"

// The press as one state value: what each event the DOM says makes of it, as the pure `step`
// answers. What the mount adds is the DOM itself — the frame, the capture, the browser's own
// replies — so here there is no page at all: events go in, and the press, its messages and what
// the browser must be told come out.

const idle = () =>
	Press.Idle({
		pending: null,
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
		client: at,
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

const said = (press: Press) => press.pending

describe("a press that lands while a hover move waits for its frame", () => {
	const [hovering, hoverMessages] = step(idle(), hover)
	const [, messages] = step(hovering, press({ x: 30, y: 30 }, 1000))

	it("queues the hover move, telling nothing yet", () => {
		assert.deepStrictEqual(hoverMessages, [])
		assert.notEqual(said(hovering), null)
	})

	it("tells the hover move first, at the point it hovered, before the press", () => {
		assert.deepStrictEqual(
			messages.map((message) => message._tag),
			["MovedPointer", "PressedPointer"],
		)
		const [moved] = messages
		assert.ok(moved?._tag === "MovedPointer")
		assert.deepStrictEqual({ x: moved.x, y: moved.y, by: moved.by }, { x: 10, y: 10, by: "mouse" })
	})

	it("presses at the point that was pressed, counted as the first", () => {
		const [, pressed] = messages
		assert.ok(pressed?._tag === "PressedPointer")
		assert.deepStrictEqual(
			{ x: pressed.x, y: pressed.y, clicks: pressed.clicks, by: pressed.by },
			{ x: 30, y: 30, clicks: 1, by: "mouse" },
		)
	})
})

describe("two fingers landing while the minimap is pressed", () => {
	const [minimapPress, minimapMessages, minimapEffects] = step(
		idle(),
		press({ x: 0, y: 0 }, 0, {
			minimap: { x: 0.5, y: 0.5 },
		}),
	)
	const finger = (id: number, x: number) =>
		press({ x, y: 100 }, 500, { id, kind: "touch" as const })
	const [oneFinger, , firstEffects] = step(minimapPress, finger(1, 100))
	const [pinched, pinchMessages, pinchEffects] = step(oneFinger, finger(2, 140))
	const [again, pressedMessages] = step(pinched, press({ x: 200, y: 200 }, 2000, { id: 3 }))
	const [, releasedMessages] = step(
		again,
		TrackEvent.Up({ id: 3, at: { x: 200, y: 200 }, shift: false, alt: false, mod: false }),
	)

	it("takes the minimap's press: refused to the browser, captured, no focus", () => {
		assert.deepStrictEqual(
			minimapMessages.map((message) => message._tag),
			["PressedMinimap"],
		)
		assert.deepStrictEqual(minimapEffects, [
			TrackEffect.PreventDefault(),
			TrackEffect.Capture({ id: 1 }),
		])
		assert.equal(minimapPress._tag, "Minimap")
	})

	it("holds the first finger for the menu, and it joins the glass", () => {
		assert.deepStrictEqual(oneFinger._tag, "Minimap")
		assert.equal(oneFinger.fingers.size, 1)
		assert.deepStrictEqual(firstEffects, [
			TrackEffect.StartHold({ at: { x: 100, y: 100 }, client: { x: 100, y: 100 } }),
		])
	})

	it("ends the minimap press when the second finger lands: the hold is let go, the browser's pinch refused", () => {
		assert.deepStrictEqual(
			pinchMessages.map((message) => message._tag),
			["CancelledPointer"],
		)
		assert.equal(pinched._tag, "Pinch")
		assert.equal(pinched.fingers.size, 2)
		assert.deepStrictEqual(pinchEffects, [TrackEffect.CancelHold(), TrackEffect.PreventDefault()])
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
	const [pressing, pressMessages, pressEffects] = step(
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

	it("carries as a pressed move after its own press, which takes the board", () => {
		assert.deepStrictEqual(
			pressMessages.map((message) => message._tag),
			["PressedPointer"],
		)
		assert.deepStrictEqual(pressEffects, [
			TrackEffect.StartHold({ at: { x: 100, y: 100 }, client: { x: 100, y: 100 } }),
			TrackEffect.PreventDefault(),
			TrackEffect.Capture({ id: 1 }),
			TrackEffect.Focus(),
		])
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

describe("a palm resting while the pen draws", () => {
	const [, , penEffects] = step(idle(), press({ x: 100, y: 100 }, 0, { kind: "pen" as const }))
	const [after, messages, palmEffects] = step(
		Press.Canvas({
			pending: null,
			clicks: { x: 100, y: 100, t: 0, n: 1 },
			fingers: new Map(),
			id: 1,
			by: "pen",
		}),
		press({ x: 300, y: 300 }, 10, { id: 2, kind: "touch" as const }),
	)

	it("is refused to the browser and is no finger of its own", () => {
		assert.ok(penEffects.every((effect) => effect._tag !== "StartHold"))
		assert.deepStrictEqual(palmEffects, [TrackEffect.PreventDefault()])
		assert.equal(after._tag, "Canvas")
		assert.deepStrictEqual(messages, [])
	})
})

describe("a Control press", () => {
	const control = (mac: boolean) => {
		const [after, messages] = step(idle(), press({ x: 30, y: 30 }, 1000, { ctrl: true, mac }))
		return [after._tag, messages.map((message) => message._tag)]
	}

	it("is a right click on a Mac, and opens the menu", () => {
		assert.deepStrictEqual(control(true), ["Idle", ["OpenedMenu"]])
	})

	it("is a press with Mod elsewhere, as the platform says it", () => {
		assert.deepStrictEqual(control(false), ["Canvas", ["PressedPointer"]])
	})
})
