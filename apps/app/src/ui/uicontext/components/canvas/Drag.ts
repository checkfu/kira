import { Mount } from "effect/ui"
import { Effect, Queue, Stream } from "effect"

// A drag on one element, as messages: where the pointer is inside the element (0 to 1 on each
// axis, clamped) and how far it has moved since the press, in CSS pixels. The pointer is captured
// on press, so the drag keeps tracking outside the element, and moves are folded into one message
// per animation frame. The inspector's scrub labels and the color picker's square and sliders use it.

export interface DragPoint {
	readonly phase: "start" | "move" | "end"
	/** 0 to 1 across the element */
	readonly x: number
	readonly y: number
	/** pixels since the press */
	readonly dx: number
	readonly dy: number
	readonly shift: boolean
	readonly alt: boolean
}

const clampUnit = (n: number) => Math.min(1, Math.max(0, n))

export const dragMount = <M>(
	name: string,
	toMessage: (point: DragPoint) => M,
	options: {
		readonly lock?: boolean
		/** what to say when the drag is given up (Escape, or the browser took the pointer) instead of ending it where it is; without it a taken pointer ends the drag, as before */
		readonly givenUp?: () => M
	} = {},
) =>
	Mount.makeStream(name, {}, (node: HTMLElement) =>
		Stream.callback<M>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					let start: { x: number; y: number; id: number } | null = null
					let last: PointerEvent | null = null
					let frame = 0
					const point = (e: PointerEvent, phase: DragPoint["phase"]): DragPoint => {
						const r = node.getBoundingClientRect()
						return {
							phase,
							x: clampUnit((e.clientX - r.left) / Math.max(1, r.width)),
							y: clampUnit((e.clientY - r.top) / Math.max(1, r.height)),
							dx: start === null ? 0 : e.clientX - start.x,
							dy: start === null ? 0 : e.clientY - start.y,
							shift: e.shiftKey,
							alt: e.altKey,
						}
					}
					const flush = () => {
						frame = 0
						if (last !== null && start !== null) {
							Queue.offerUnsafe(queue, toMessage(point(last, "move")))
						}
						last = null
					}
					const down = (e: PointerEvent) => {
						if (e.button !== 0 || start !== null) {
							return
						}
						e.preventDefault()
						start = { x: e.clientX, y: e.clientY, id: e.pointerId }
						node.setPointerCapture(e.pointerId)
						// a scrub hides the pointer's travel: the value is what moves
						if (options.lock === true) {
							document.body.style.setProperty("cursor", "ew-resize")
						}
						Queue.offerUnsafe(queue, toMessage(point(e, "start")))
					}
					const move = (e: PointerEvent) => {
						if (start === null || e.pointerId !== start.id) {
							return
						}
						last = e
						if (frame === 0) {
							frame = requestAnimationFrame(flush)
						}
					}
					const up = (e: PointerEvent) => {
						if (start === null || e.pointerId !== start.id) {
							return
						}
						cancelAnimationFrame(frame)
						frame = 0
						last = null
						Queue.offerUnsafe(queue, toMessage(point(e, "end")))
						start = null
						if (options.lock === true) {
							document.body.style.removeProperty("cursor")
						}
					}
					const giveUp = () => {
						if (options.givenUp === undefined) {
							return
						}
						cancelAnimationFrame(frame)
						frame = 0
						last = null
						start = null
						if (options.lock === true) {
							document.body.style.removeProperty("cursor")
						}
						Queue.offerUnsafe(queue, options.givenUp())
					}
					const taken = (e: PointerEvent) => {
						if (options.givenUp === undefined) {
							return up(e)
						}
						if (start !== null && e.pointerId === start.id) {
							giveUp()
						}
					}
					const escaped = (e: KeyboardEvent) => {
						if (e.key !== "Escape" || start === null || options.givenUp === undefined) {
							return
						}
						// this Escape ends the drag, and nothing else
						e.stopPropagation()
						giveUp()
					}
					node.addEventListener("pointerdown", down)
					node.addEventListener("pointermove", move)
					node.addEventListener("pointerup", up)
					node.addEventListener("pointercancel", taken)
					window.addEventListener("keydown", escaped, true)
					return () => {
						window.removeEventListener("keydown", escaped, true)
						cancelAnimationFrame(frame)
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", taken)
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
	)
