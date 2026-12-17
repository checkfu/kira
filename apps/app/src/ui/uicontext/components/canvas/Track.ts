import { Data } from "effect"
import { isMac } from "../Kbd.ts"
import type { Point } from "./Geometry.ts"
import { CanvasViewportMessage, pinchBetween } from "./Viewport.core.ts"

// The pointer's press, as one state value. What the DOM says arrives as a `TrackEvent`; what the
// board hears leaves as `CanvasViewportMessage`s; between the two sits `step`, a pure function from
// the press and the event to the press that follows and the messages to offer. The Track mount
// (in Viewport.ts) reads the DOM, builds the event, keeps the press it returns, offers the
// messages, and owns what a pure function cannot: the animation frame, the pointer capture, the
// focus, the browser's own answers, and the long-press timer that runs alongside a press.
//
// One press at a time, held by whoever holds it: nothing, the canvas, the minimap, or the fingers —
// two or more pinch and pan, one rests. Every shape carries the same small memory: the move queued
// for its frame, the last move told (a modifier pressed mid-drag re-tells it), where and when the
// last press landed (near and soon counts up), and the fingers on the glass, each at its place. A
// resting finger is remembered through a mouse's or a pen's press, so a second finger still takes
// the board back from either, as it does from a press of its own kind.

/** How a pointer presses: with a mouse, a stylus, or a finger. */
export type Kind = "mouse" | "pen" | "touch"

/** A move the track holds onto: a message owed to its frame, or the point a modifier re-tells. */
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
	/** the last move told, for a modifier pressed or let go mid-drag */
	readonly last: Held | null
	/** where and when the last press landed, for the click count */
	readonly clicks: Clicks
	/** the fingers on the glass, each at its place; the press's own finger among them */
	readonly fingers: ReadonlyMap<number, Point>
}

/**
 * The press. Nothing, the canvas, the minimap, or the fingers — one at a time, whoever holds it,
 * with the memory beside it.
 */
export type Press = Data.TaggedEnum<{
	/** nothing is down */
	Idle: Memory
	/** a pointer is down on the canvas */
	Canvas: Memory & { readonly id: number; readonly by: Kind }
	/** a pointer is down on the minimap */
	Minimap: Memory & { readonly id: number; readonly by: Kind; readonly el: Element }
	/** the fingers lead: two or more pinch and pan, one rests */
	Pinch: Memory
}>
export const Press = Data.taggedEnum<Press>()

/** What the DOM gives, and the animation frame and the modifier keys beside it. */
export type TrackEvent = Data.TaggedEnum<{
	/** a pointer went down */
	Down: {
		readonly id: number
		readonly at: Point
		readonly kind: Kind
		readonly button: number
		readonly pressure: number
		readonly shift: boolean
		readonly alt: boolean
		readonly ctrl: boolean
		readonly meta: boolean
		/** the target is the canvas's own UI, not the scene */
		readonly ui: boolean
		/** the minimap the target is on, and where on it, from 0 to 1 */
		readonly minimap: { readonly el: Element; readonly at: Point } | null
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
		readonly minimap: { readonly el: Element; readonly at: Point } | null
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
	Leave: {}
	/** the animation frame the track owed came due */
	Frame: {}
	/** a modifier key was pressed or let go while a press is held */
	Modify: {
		readonly key: string
		readonly shift: boolean
		readonly alt: boolean
		readonly mod: boolean
	}
}>
export const TrackEvent = Data.taggedEnum<TrackEvent>()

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
		last: press.last,
		clicks: press.clicks,
		fingers,
	})

/** The move a held frame owes the board: told unpressed before a press, pressed through a drag. */
const movedPointer = (hold: Held, pressed: boolean): CanvasViewportMessage =>
	CanvasViewportMessage.MovedPointer({
		x: hold.x,
		y: hold.y,
		pressed,
		...(hold.kind === "touch" && { touch: true }),
		...(hold.kind === "pen" && hold.pressure > 0 && { pressure: hold.pressure }),
		shift: hold.shift,
		alt: hold.alt,
		mod: hold.mod,
	})

/**
 * What an event makes of the press: the press that follows, and the messages to offer, in the
 * order the DOM said them. Pure, so the tests run it without a page.
 */
// TEMPORARY PROBE — remove
const said = (told: ReadonlyArray<CanvasViewportMessage>) =>
	told.map((message) => message._tag).join(",")
const probe = (
	press: Press,
	event: TrackEvent,
	next: Press,
	told: ReadonlyArray<CanvasViewportMessage>,
) =>
	console.log(
		`[step] ${event._tag} ${press._tag}->${next._tag} [${said(told)}]` +
			(event._tag === "Move" || event._tag === "Down"
				? ` kind=${event.kind} id=${event.id} ui=${event.ui}`
				: ""),
	)

const stepBare = (
	press: Press,
	event: TrackEvent,
): readonly [Press, ReadonlyArray<CanvasViewportMessage>] => {
	switch (event._tag) {
		case "Down": {
			// a palm resting while the pen draws is no finger of its own
			if (
				event.kind === "touch" &&
				(press._tag === "Canvas" || press._tag === "Minimap") &&
				press.by === "pen"
			) {
				return [press, []]
			}
			let work = press
			let told: Array<CanvasViewportMessage> = []
			// the pen takes over from the hand that came down before it
			if (event.kind === "pen" && work.fingers.size > 0 && !event.ui) {
				const fingers = new Map<number, Point>()
				if (work._tag === "Canvas" && work.by === "touch") {
					told.push(CanvasViewportMessage.CancelledPointer())
					work = released(work, fingers)
				} else {
					work = keep(work, { fingers })
				}
			}
			// a finger joins the glass, at the place it landed
			if (event.kind === "touch" && !event.ui) {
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
							last: work.last,
							clicks: work.clicks,
							fingers,
						}),
						told,
					]
				}
				if (fingers.size > 2) {
					return [work, told]
				}
			}
			// a hover move queued before this press belongs to the unpressed pointer: it is
			// told to the board before the press is, never as a pressed move at a stale point
			const wait = work.pending
			if (wait !== null) {
				told.push(movedPointer(wait, work._tag === "Canvas"))
				work = keep(work, { pending: null })
			}
			if (event.minimap !== null && event.button === 0) {
				return [
					Press.Minimap({
						...work,
						id: event.id,
						by: event.kind,
						el: event.minimap.el,
					}),
					[
						...told,
						CanvasViewportMessage.PressedMinimap({
							x: event.minimap.at.x,
							y: event.minimap.at.y,
						}),
					],
				]
			}
			// the canvas's own controls keep their press, and so does the one in hand
			if (event.ui || work._tag === "Canvas" || work._tag === "Minimap") {
				return [work, told]
			}
			// a Mac's Control click is its right click, and the browser opens the menu for it
			const control = event.button === 0 && event.ctrl && isMac()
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
				]
			}
			if (event.button !== 0 && event.button !== 1) {
				return [work, told]
			}
			// pointer events carry no click count: a press near the last one, soon after, counts up
			const near =
				Math.hypot(event.at.x - work.clicks.x, event.at.y - work.clicks.y) < 6 &&
				event.t - work.clicks.t < 450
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
						...(event.kind === "touch" && { touch: true }),
						...(event.kind === "pen" && { pen: true }),
						...(event.kind === "pen" && event.pressure > 0 && { pressure: event.pressure }),
						shift: event.shift,
						alt: event.alt,
						mod: event.meta || event.ctrl,
					}),
				],
			]
		}
		case "Move": {
			// two fingers on the glass: a move of either pinches and pans about the pair
			if (press.fingers.size >= 2 && press.fingers.has(event.id)) {
				const [a, b] = [...press.fingers.values()]
				const fingers = new Map(press.fingers)
				fingers.set(event.id, event.at)
				const [c, d] = [...fingers.values()]
				const told =
					a === undefined || b === undefined || c === undefined || d === undefined
						? []
						: [CanvasViewportMessage.PinchedViewport(pinchBetween([a, b], [c, d]))]
				return [Press.Pinch({ ...press, fingers }), told]
			}
			// a move of another pointer while one presses is not the press's move
			if ((press._tag === "Canvas" || press._tag === "Minimap") && event.id !== press.id) {
				return [press, []]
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
									x: event.minimap.at.x,
									y: event.minimap.at.y,
								}),
							]
				return [keep(press, { last: hold }), told]
			}
			// over the canvas's own controls, an unpressed pointer is no move of the board
			if (press._tag === "Idle" && event.ui) {
				return [keep(press, { last: hold }), []]
			}
			// moves and their modifiers fold into one message per animation frame, so the Model
			// changes at most once a frame however fast the input arrives
			return [keep(press, { last: hold, pending: hold }), []]
		}
		case "Up": {
			const fingers = new Map(press.fingers)
			fingers.delete(event.id)
			const work = keep(press, { fingers })
			if (press._tag === "Minimap" && press.id === event.id) {
				// the minimap's release is its own: nothing is told of it
				return [released(work, fingers), []]
			}
			if (press._tag === "Canvas" && press.id === event.id) {
				// the move in flight belongs to the press: it is told before the release is
				const told = press.pending === null ? [] : [movedPointer(press.pending, true)]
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
				]
			}
			return [work, []]
		}
		case "Cancel": {
			const fingers = new Map(press.fingers)
			fingers.delete(event.id)
			const work = keep(press, { fingers })
			if ((press._tag === "Canvas" || press._tag === "Minimap") && press.id === event.id) {
				return [released(work, fingers), [CanvasViewportMessage.CancelledPointer()]]
			}
			return [work, []]
		}
		case "Leave": {
			// a pointer leaving while a press of another pointer holds is no leave of the board
			if (press._tag === "Idle" || press._tag === "Pinch") {
				return [press, [CanvasViewportMessage.LeftViewport()]]
			}
			return [press, []]
		}
		case "Frame": {
			const wait = press.pending
			if (wait === null) {
				return [press, []]
			}
			return [keep(press, { pending: null }), [movedPointer(wait, press._tag === "Canvas")]]
		}
		case "Modify": {
			// Shift, Alt or Mod pressed or let go mid-drag changes the gesture now, not at the next move
			if (
				(event.key === "Shift" ||
					event.key === "Alt" ||
					event.key === "Meta" ||
					event.key === "Control") &&
				(press._tag === "Canvas" || press._tag === "Minimap") &&
				press.last !== null
			) {
				return [
					press,
					[
						CanvasViewportMessage.MovedPointer({
							x: press.last.x,
							y: press.last.y,
							pressed: true,
							shift: event.shift,
							alt: event.alt,
							mod: event.mod,
						}),
					],
				]
			}
			return [press, []]
		}
	}
}
export const step = (
	press: Press,
	event: TrackEvent,
): readonly [Press, ReadonlyArray<CanvasViewportMessage>] => {
	const [next, told] = stepBare(press, event)
	probe(press, event, next, told)
	return [next, told]
}
