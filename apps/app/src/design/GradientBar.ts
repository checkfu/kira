import { Effect, Queue, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { readGradient } from "./Gradient.ts"
import type { Gradient } from "./Gradient.ts"
import { stopAdded, stopMoved, stopRemoved } from "./GradientStops.ts"
import { styles } from "./InspectorStyles.ts"
import { elementOf } from "./Targets.ts"

// A gradient drawn along a bar with a knob on each stop: a press on the bar adds one, a knob is
// carried along it, and one carried away from it, or deleted, is gone.

/** What the bar tells the inspector. */
export type BarSaid =
	/** a press on the bar between its knobs: a stop there */
	| { readonly _tag: "Added"; readonly at: number }
	/** a knob pressed and let go where it was: its color is to be edited */
	| { readonly _tag: "Picked"; readonly index: number }
	/** a knob taken away */
	| { readonly _tag: "Removed"; readonly index: number }
	/**
	 * A knob carried: which it was, and the gradient as CSS, when it was pressed. What is drawn
	 * since has the stop in its new place, perhaps past others, so each step is said from there.
	 */
	| {
			readonly _tag: "Carried"
			readonly from: string
			readonly index: number
			readonly at: number
			/** carried away from the bar: let go there, it is gone */
			readonly off: boolean
			readonly live: boolean
	  }

/** How far a knob is carried before it is a drag and not a click. */
const DRAG_START = 3
/** How far above or below the bar a knob is let go to take it away. */
const AWAY = 32

/** The gradient after what the bar said, if that changes it. */
export const barred = (gradient: Gradient, said: BarSaid): Gradient | undefined => {
	switch (said._tag) {
		case "Added":
			return stopAdded(gradient, said.at)
		case "Picked":
			return undefined
		case "Removed":
			return stopRemoved(gradient, said.index)
		case "Carried": {
			const from = readGradient(said.from) ?? gradient
			return said.off && from.stops.length > 2
				? stopRemoved(from, said.index)
				: stopMoved(from, said.index, said.at)
		}
	}
}

const indexOf = (target: EventTarget | null) => {
	const knob = elementOf(target)?.closest<HTMLElement>("[data-stop]") ?? undefined
	return knob === undefined ? undefined : Number(knob.dataset["stop"])
}

export const GradientBarTrack = Mount.makeStream("Design.GradientBar", {}, (node: HTMLElement) =>
	Stream.callback<BarSaid>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let held: { index: number; from: string; x: number; y: number; far: boolean } | null = null
				const now = () => node.dataset["gradient"] ?? ""
				const along = (event: PointerEvent) => {
					const bar = node.getBoundingClientRect()
					return ((event.clientX - bar.left) / Math.max(1, bar.width)) * 100
				}
				const isOff = (event: PointerEvent) => {
					const bar = node.getBoundingClientRect()
					return event.clientY < bar.top - AWAY || event.clientY > bar.bottom + AWAY
				}
				const carried = (event: PointerEvent, live: boolean) => {
					if (held !== null) {
						Queue.offerUnsafe(queue, {
							_tag: "Carried",
							from: held.from,
							index: held.index,
							at: along(event),
							off: isOff(event),
							live,
						})
					}
				}
				const onDown = (event: PointerEvent) => {
					if (event.button !== 0) {
						return
					}
					const index = indexOf(event.target)
					if (index === undefined) {
						Queue.offerUnsafe(queue, { _tag: "Added", at: along(event) })
						return
					}
					held = { index, from: now(), x: event.clientX, y: event.clientY, far: false }
					node.setPointerCapture(event.pointerId)
				}
				const onMove = (event: PointerEvent) => {
					if (held === null) {
						return
					}
					held.far ||= Math.hypot(event.clientX - held.x, event.clientY - held.y) >= DRAG_START
					if (held.far) {
						carried(event, true)
					}
				}
				const onUp = (event: PointerEvent) => {
					if (held?.far === true) {
						carried(event, false)
					} else if (held !== null) {
						Queue.offerUnsafe(queue, { _tag: "Picked", index: held.index })
					}
					held = null
				}
				// taken from under the pointer: back to how it was when it was pressed
				const onCancel = () => {
					const stop = held === null ? undefined : readGradient(held.from)?.stops[held.index]
					if (held?.far === true && stop !== undefined) {
						Queue.offerUnsafe(queue, {
							_tag: "Carried",
							from: held.from,
							index: held.index,
							at: stop.at,
							off: false,
							live: false,
						})
					}
					held = null
				}
				const onKey = (event: KeyboardEvent) => {
					const index = indexOf(event.target)
					const stop = index === undefined ? undefined : readGradient(now())?.stops[index]
					if (index === undefined || stop === undefined) {
						return
					}
					const way = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0
					const gone = event.key === "Backspace" || event.key === "Delete"
					const picked = event.key === "Enter" || event.key === " "
					if (way === 0 && !gone && !picked) {
						return
					}
					// these are the canvas's keys too: on a knob they are the knob's
					event.preventDefault()
					event.stopPropagation()
					if (gone) {
						Queue.offerUnsafe(queue, { _tag: "Removed", index })
					} else if (picked) {
						Queue.offerUnsafe(queue, { _tag: "Picked", index })
					} else {
						const at = stop.at + way * (event.shiftKey ? 10 : 1)
						Queue.offerUnsafe(queue, {
							_tag: "Carried",
							from: now(),
							index,
							at,
							off: false,
							live: false,
						})
					}
				}
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("pointermove", onMove)
				node.addEventListener("pointerup", onUp)
				node.addEventListener("pointercancel", onCancel)
				node.addEventListener("keydown", onKey)
				return () => {
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("pointermove", onMove)
					node.removeEventListener("pointerup", onUp)
					node.removeEventListener("pointercancel", onCancel)
					node.removeEventListener("keydown", onKey)
				}
			}),
			(release) => Effect.sync(release),
		).pipe(Effect.andThen(Effect.never)),
	),
)

export const GradientBar = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly gradient: Gradient
		/** the gradient as the layer keeps it, which the bar reads when a knob is pressed */
		readonly css: string
		/** the same colors run from one end of the bar to the other, its tokens read */
		readonly drawn: string
		/** the stop whose color is open */
		readonly current: number | null
		readonly to: (said: BarSaid) => M | undefined
	},
) =>
	h.div
		.attrs({
			role: "group",
			"aria-label": options.label,
			title: "Press to add a stop. Drag one to move it, or off the bar to take it away.",
			"data-gradient": options.css,
			...sx(styles.bar, styles.painted(options.drawn)),
		})
		.onMount(GradientBarTrack().pipe(Mount.map((said) => options.to(said) ?? Component.noop)))
		.children(
			options.gradient.stops.map((stop, index) =>
				h.button
					.key(String(index))
					.attrs({
						type: "button",
						"data-stop": String(index),
						"aria-label": `Stop ${index + 1} at ${stop.at}%`,
						"aria-pressed": options.current === index ? "true" : "false",
						...sx(styles.knob, options.current === index && styles.knobOn),
					})
					.style({ left: `${Math.min(100, Math.max(0, stop.at))}%` }),
			),
		)
