import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"

/** A guide being dragged, along the stage's own pixels: `local` is none while it is over a ruler. */
export interface GuideDragged {
	readonly axis: "x" | "y"
	/** where the guide was on the page when the drag began; none for one dragged out of a ruler */
	readonly was: number | null
	readonly local: number | null
	readonly live: boolean
}

/**
 * A ruler, or a guide, pressed and dragged: a guide follows the pointer (`data-axis` says which
 * way it stands, `data-was` where it stood), until it is let go. Over a ruler it is none.
 */
export const GuideDrag = Mount.makeStream("DesignRulers.GuideDrag", {}, (node: HTMLElement) =>
	Stream.callback<GuideDragged>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const axis = node.dataset["axis"] === "x" ? "x" : "y"
				const was =
					node.dataset["was"] === undefined || node.dataset["was"] === ""
						? null
						: Number(node.dataset["was"])
				let held: number | null = null
				/** how far the pointer is from the guide's line where it took hold: it keeps that distance */
				let grab = 0
				const tell = (event: PointerEvent, live: boolean) => {
					const rulers = node.closest("[data-rulers]")
					if (rulers === null) {
						return
					}
					const origin = rulers.getBoundingClientRect()
					// as thick as the rulers are: a guide dragged back into one is taken away
					const thick = Number(rulers.getAttribute("data-rulers"))
					const along = axis === "x" ? event.clientX - origin.left : event.clientY - origin.top
					Queue.offerUnsafe(queue, { axis, was, local: along < thick ? null : along - grab, live })
				}
				const onDown = (event: PointerEvent) => {
					if (event.button !== 0) {
						return
					}
					event.preventDefault()
					node.setPointerCapture(event.pointerId)
					held = event.pointerId
					// taking hold of a guide anywhere along its strip does not move it
					const strip = node.getBoundingClientRect()
					grab =
						was === null
							? 0
							: axis === "x"
								? event.clientX - (strip.left + strip.width / 2)
								: event.clientY - (strip.top + strip.height / 2)
					tell(event, true)
				}
				const onMove = (event: PointerEvent) => {
					if (held === event.pointerId) {
						tell(event, true)
					}
				}
				const onUp = (event: PointerEvent) => {
					if (held === event.pointerId) {
						held = null
						tell(event, false)
					}
				}
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("pointermove", onMove)
				node.addEventListener("pointerup", onUp)
				node.addEventListener("pointercancel", onUp)
				return () => {
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("pointermove", onMove)
					node.removeEventListener("pointerup", onUp)
					node.removeEventListener("pointercancel", onUp)
				}
			}),
			(stop) => Effect.sync(stop),
		).pipe(Effect.andThen(Effect.never)),
	),
)

export const dragGuide = <M>(to: (dragged: GuideDragged) => M) => GuideDrag().pipe(Mount.map(to))
