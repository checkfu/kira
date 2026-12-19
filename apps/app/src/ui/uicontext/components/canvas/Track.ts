import { Data } from "effect"
import type { Point } from "@kira/board/SketchGeometry"
import { CanvasViewportMessage, pinchBetween } from "./Viewport.core.ts"
import type { PointerKind } from "./Viewport.core.ts"

// The pointer's press, as one state value. What the DOM says arrives as a `TrackEvent`; what the
// board hears leaves as `CanvasViewportMessage`s, and what the browser must be told leaves as
// `TrackEffect`s; between the two sits `step`, a pure function from the press and the event to the
// press that follows, the messages to offer and the effects to carry out. The Track mount (in
// Viewport.ts) reads the DOM, builds the event, keeps the press it returns, offers the messages and
// carries the effects out, and owns what a pure function cannot: the animation frame, the pointer
// capture, the focus, the browser's own answers, and the long-press timer that runs alongside a
// press. It decides nothing: every "takes the board", "capture it", "hold for the menu" is said
// here, where a test can read it without a page.
//
// One press at a time, held by whoever holds it: nothing, the canvas, the minimap, or the fingers —
// two or more pinch and pan, one rests. Every shape carries the same small memory: the move queued
// for its frame, where and when the last press landed (near and soon counts up), and the fingers on
// the glass, each at its place. A resting finger is remembered through a mouse's or a pen's press,
// so a second finger still takes the board back from either, as it does from a press of its own kind.

/** How a pointer presses: with a mouse, a stylus, or a finger. */
export type Kind = PointerKind

/** How near the last press, in pixels, and how soon after it, in milliseconds, a press counts as the next click of a double. */
export const DOUBLE_PX = 6
export const DOUBLE_MS = 450

/** A move the track holds onto: a message owed to its frame. */
interface Held {
	readonly x: number
	readonly y: number
	readonly kind: Kind
	readonly pressure: number
	readonly shift: boolean
	readonly alt: boolean
	readonly mod: boolean
}

/** Where and when the last press on the canvas landed, and what it counted to. */
interface Clicks {
	readonly x: number
	readonly y: number
	readonly t: number
	readonly n: number
}

/** The memory every shape of the press carries. */
interface Memory {
	/** the move waiting for its animation frame */
	readonly pending: Held | null
	/** where and when the last press landed, for the click count */
	readonly clicks: Clicks
	/** the fingers on the glass, each at its place; the press's own finger among them */
	readonly fingers: ReadonlyMap<number, Point>
}

/** The press. Nothing, the canvas, the minimap, or the fingers — one at a time, whoever holds it, with the memory beside it. */
export type Press = Data.TaggedEnum<{
	/** nothing is down */
	Idle: Memory
	/** a pointer is down on the canvas */
	Canvas: Memory & { readonly id: number; readonly by: Kind }
	/** a pointer is down on the minimap */
	Minimap: Memory & { readonly id: number; readonly by: Kind }
	/** the fingers lead: two or more pinch and pan, one rests */
	Pinch: Memory
}>
export const Press = Data.taggedEnum<Press>()

/** What the DOM gives, and the animation frame beside it. */
export type TrackEvent = Data.TaggedEnum<{
	/** a pointer went down */
	Down: {
		readonly id: number
		/** where on the canvas, in its own pixels */
		readonly at: Point
		/** where on the page: a finger held for the menu may stray, and is watched from here */
		readonly client: Point
		readonly kind: Kind
		readonly button: number
		readonly pressure: number
		readonly shift: boolean
		readonly alt: boolean
		readonly ctrl: boolean
		readonly meta: boolean
		/** whether this is a Mac, where Control with a press is a right click */
		readonly mac: boolean
		/** the target is the canvas's own UI, not the scene */
		readonly ui: boolean
		/** where on the minimap the target is, from 0 to 1 across it; null off it */
		readonly minimap: Point | null
		/** when, in the event's own milliseconds: a press near the last one, soon after, counts up */
		readonly t: number
	}
	/** a pointer moved */
	Move: {
		readonly id: number
		readonly at: Point
		readonly kind: Kind
		readonly pressure: number
		readonly shift: boolean
		readonly alt: boolean
		readonly mod: boolean
		readonly ui: boolean
		/** where on the pressed minimap the pointer is, when the press is on one */
		readonly minimap: Point | null
	}
	/** a pointer was let go */
	Up: {
		readonly id: number
		readonly at: Point
		readonly shift: boolean
		readonly alt: boolean
		readonly mod: boolean
	}
	/** the browser took the pointer back */
	Cancel: { readonly id: number }
	/** the pointer left the viewport */
	Leave: Record<never, never>
	/** the animation frame the track owed came due */
	Frame: Record<never, never>
}>
export const TrackEvent = Data.taggedEnum<TrackEvent>()

/**
 * What the mount must do about an event, as far as the press decides it. The mount carries each
 * out and decides nothing.
 */
export type TrackEffect = Data.TaggedEnum<{
	/** the browser's own answer to the press is refused: its menu, its pinch, its scroll */
	PreventDefault: Record<never, never>
	/** the pointer is captured, so a drag keeps tracking it outside the canvas */
	Capture: { readonly id: number }
	/** the canvas takes the keyboard's focus for its keys */
	Focus: Record<never, never>
	/** a finger is held still for the menu, from this place on the canvas and this place on the page */
	StartHold: { readonly at: Point; readonly client: Point }
	/** the hold is let go: another finger landed, or the pen took over */
	CancelHold: Record<never, never>
}>
export const TrackEffect = Data.taggedEnum<TrackEffect>()

/** What an event makes of the press: the press that follows, the messages to offer, and the effects to carry out. */
export type Step = readonly [
	Press,
	ReadonlyArray<CanvasViewportMessage>,
	ReadonlyArray<TrackEffect>,
]

/** The move a press holds for its frame, if any is waiting. */
export const pendingOf = (press: Press): Held | null => press.pending

const keep = (press: Press, over: Partial<Memory>): Press => {
	switch (press._tag) {
		case "Idle":
			return Press.Idle({ ...press, ...over })
		case "Canvas":
			return Press.Canvas({ ...press, ...over })
		case "Minimap":
			return Press.Minimap({ ...press, ...over })
		case "Pinch":
			return Press.Pinch({ ...press, ...over })
	}
}

/** The press, whatever it was, given up: the memory kept, the held move dropped with it. */
const released = (press: Press, fingers: ReadonlyMap<number, Point>): Press =>
	Press.Idle({
		pending: null,
		clicks: press.clicks,
		fingers,
	})

/** The move a held frame owes the board. */
const movedPointer = (hold: Held): CanvasViewportMessage =>
	CanvasViewportMessage.MovedPointer({
		x: hold.x,
		y: hold.y,
		by: hold.kind,
		...(hold.kind === "pen" && hold.pressure > 0 && { pressure: hold.pressure }),
		shift: hold.shift,
		alt: hold.alt,
		mod: hold.mod,
	})

const PREVENT = [TrackEffect.PreventDefault()]
const taken = (id: number): ReadonlyArray<TrackEffect> => [
	...PREVENT,
	TrackEffect.Capture({ id }),
	TrackEffect.Focus(),
]

/**
 * What an event makes of the press. Pure, so the tests run it without a page.
 */
export const step = (press: Press, event: TrackEvent): Step => {
	switch (event._tag) {
		case "Down": {
			// a palm resting while the pen draws is no finger of its own
			if (
				event.kind === "touch" &&
				(press._tag === "Canvas" || press._tag === "Minimap") &&
				press.by === "pen"
			) {
				return [press, [], PREVENT]
			}
			let work = press
			const told: Array<CanvasViewportMessage> = []
			const effects: Array<TrackEffect> = []
			// the pen takes over from the hand that came down before it
			if (event.kind === "pen" && work.fingers.size > 0 && !event.ui) {
				effects.push(TrackEffect.CancelHold())
				const fingers = new Map<number, Point>()
				if (work._tag === "Canvas" && work.by === "touch") {
					told.push(CanvasViewportMessage.CancelledPointer())
					work = released(work, fingers)
				} else {
					work = keep(work, { fingers })
				}
			}
			// a finger joins the glass, at the place it landed: the first, or one pressed again,
			// is held for the menu; one more lets that hold go
			if (event.kind === "touch" && !event.ui) {
				const again = work.fingers.has(event.id)
				effects.push(
					again || work.fingers.size === 0
						? TrackEffect.StartHold({ at: event.at, client: event.client })
						: TrackEffect.CancelHold(),
				)
				const fingers = new Map(work.fingers)
				fingers.set(event.id, event.at)
				work = keep(work, { fingers })
				if (fingers.size === 2) {
					// two fingers take the board back: a press in hand, on the canvas or on the
					// minimap, is given up, so its release is never waited for
					if (work._tag === "Canvas" || work._tag === "Minimap") {
						told.push(CanvasViewportMessage.CancelledPointer())
					}
					return [
						Press.Pinch({
							pending: work.pending,
							clicks: work.clicks,
							fingers,
						}),
						told,
						[...effects, ...PREVENT],
					]
				}
				if (fingers.size > 2) {
					return [work, told, effects]
				}
			}
			// a hover move queued before this press belongs to the unpressed pointer: it is
			// told to the board before the press is, at the place it hovered
			const wait = work.pending
			if (wait !== null) {
				told.push(movedPointer(wait))
				work = keep(work, { pending: null })
			}
			if (event.minimap !== null && event.button === 0) {
				return [
					Press.Minimap({
						...work,
						id: event.id,
						by: event.kind,
					}),
					[
						...told,
						CanvasViewportMessage.PressedMinimap({
							x: event.minimap.x,
							y: event.minimap.y,
						}),
					],
					[...effects, ...PREVENT, TrackEffect.Capture({ id: event.id })],
				]
			}
			// the canvas's own controls keep their press, and so does the one in hand
			if (event.ui || work._tag === "Canvas" || work._tag === "Minimap") {
				return [work, told, effects]
			}
			// a Mac's Control click is its right click, and the browser opens the menu for it
			const control = event.button === 0 && event.ctrl && event.mac
			if (event.button === 2 || control) {
				return [
					work,
					[
						...told,
						CanvasViewportMessage.OpenedMenu({
							x: event.at.x,
							y: event.at.y,
							mod: event.meta || (event.ctrl && !control),
						}),
					],
					effects,
				]
			}
			if (event.button !== 0 && event.button !== 1) {
				return [work, told, effects]
			}
			// pointer events carry no click count: a press near the last one, soon after, counts up
			const near =
				Math.hypot(event.at.x - work.clicks.x, event.at.y - work.clicks.y) < DOUBLE_PX &&
				event.t - work.clicks.t < DOUBLE_MS
			const clicks = near ? work.clicks.n + 1 : 1
			return [
				Press.Canvas({
					...work,
					id: event.id,
					by: event.kind,
					pending: null,
					clicks: { x: event.at.x, y: event.at.y, t: event.t, n: clicks },
				}),
				[
					...told,
					CanvasViewportMessage.PressedPointer({
						x: event.at.x,
						y: event.at.y,
						button: event.button,
						clicks,
						by: event.kind,
						...(event.kind === "pen" && event.pressure > 0 && { pressure: event.pressure }),
						shift: event.shift,
						alt: event.alt,
						mod: event.meta || event.ctrl,
					}),
				],
				[...effects, ...taken(event.id)],
			]
		}
		case "Move": {
			// two fingers on the glass: a move of either pinches and pans about the pair
			if (press.fingers.size >= 2 && press.fingers.has(event.id)) {
				const fingers = new Map(press.fingers)
				fingers.set(event.id, event.at)
				const [c, d] = [...fingers.values()]
				const [a, b] = [...press.fingers.values()]
				const told =
					a === undefined || b === undefined || c === undefined || d === undefined
						? []
						: [CanvasViewportMessage.PinchedViewport(pinchBetween([a, b], [c, d]))]
				return [Press.Pinch({ ...press, fingers }), told, []]
			}
			// a move of another pointer while one presses is not the press's move
			if ((press._tag === "Canvas" || press._tag === "Minimap") && event.id !== press.id) {
				return [press, [], []]
			}
			const hold: Held = {
				x: event.at.x,
				y: event.at.y,
				kind: event.kind,
				pressure: event.pressure,
				shift: event.shift,
				alt: event.alt,
				mod: event.mod,
			}
			if (press._tag === "Minimap") {
				// the minimap glides: the place on it is told at once, not queued for a frame
				const told =
					event.minimap === null
						? []
						: [
								CanvasViewportMessage.PressedMinimap({
									x: event.minimap.x,
									y: event.minimap.y,
								}),
							]
				return [keep(press, {}), told, []]
			}
			// over the canvas's own controls, an unpressed pointer is no move of the board
			if (press._tag === "Idle" && event.ui) {
				return [press, [], []]
			}
			// moves and their modifiers fold into one message per animation frame, so the Model
			// changes at most once a frame however fast the input arrives
			return [keep(press, { pending: hold }), [], []]
		}
		case "Up": {
			const fingers = new Map(press.fingers)
			fingers.delete(event.id)
			const work = keep(press, { fingers })
			// the last finger off the glass ends the pinch
			if (press._tag === "Pinch" && fingers.size === 0) {
				return [released(work, fingers), [], []]
			}
			if (press._tag === "Minimap" && press.id === event.id) {
				// the minimap's release is its own: nothing is told of it
				return [released(work, fingers), [], []]
			}
			if (press._tag === "Canvas" && press.id === event.id) {
				// the move in flight belongs to the press: it is told before the release is
				const told = press.pending === null ? [] : [movedPointer(press.pending)]
				return [
					released(work, fingers),
					[
						...told,
						CanvasViewportMessage.ReleasedPointer({
							x: event.at.x,
							y: event.at.y,
							shift: event.shift,
							alt: event.alt,
							mod: event.mod,
						}),
					],
					[],
				]
			}
			return [work, [], []]
		}
		case "Cancel": {
			const fingers = new Map(press.fingers)
			fingers.delete(event.id)
			const work = keep(press, { fingers })
			if (press._tag === "Pinch" && fingers.size === 0) {
				return [released(work, fingers), [], []]
			}
			if ((press._tag === "Canvas" || press._tag === "Minimap") && press.id === event.id) {
				return [released(work, fingers), [CanvasViewportMessage.CancelledPointer()], []]
			}
			return [work, [], []]
		}
		case "Leave":
			// a pointer leaving while a press of another pointer holds is no leave of the board
			if (press._tag === "Idle" || press._tag === "Pinch") {
				return [press, [CanvasViewportMessage.LeftViewport()], []]
			}
			return [press, [], []]
		case "Frame": {
			const wait = press.pending
			if (wait === null) {
				return [press, [], []]
			}
			return [keep(press, { pending: null }), [movedPointer(wait)], []]
		}
	}
}
