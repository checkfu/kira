import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"
import { dragMount } from "../ui/uicontext/components/canvas/Drag.ts"
import type { DragPoint } from "../ui/uicontext/components/canvas/Drag.ts"
import { edgesSnapped } from "./Snap.ts"
import { Edge, pullsOf } from "./Resize.ts"
import type { Found } from "./Resize.ts"
import { turnOf } from "./Turn.ts"
import { isHtml } from "./LieOf.ts"
import { onCanvasAt, placedAt, snapsIn, MODIFIERS, withKeys } from "./StageReads.ts"
import type { Pulled } from "./StageReads.ts"
import { StageMessage } from "./StageTypes.ts"

/** The layers picked, as they are drawn: their sizes and turns, and their places where they have one. */
const foundIn = (stage: Element, ids: ReadonlyArray<string>): ReadonlyArray<Found> =>
	ids.flatMap((id) => {
		const element = stage.querySelector(`[data-kind][data-layer="${CSS.escape(id)}"]`)
		return element !== null && isHtml(element) && !element.hasAttribute("data-locked")
			? [
					{
						layer: id,
						width: element.offsetWidth,
						height: element.offsetHeight,
						turn: turnOf(getComputedStyle(element).rotate),
						place: onCanvasAt(element) ?? placedAt(element),
					},
				]
			: []
	})

/**
 * A handle of the selected layer dragged: how far, once a frame, with the edges it moves snapped
 * to its frame's and the layers' beside it when they come within reach, the guides drawn where
 * they met. What it snaps to is read where it is drawn as the drag starts. With shift, alt or ⌘, or
 * several layers sized together, it goes freely; a key pressed or let go meanwhile counts at once.
 */
export const DragHandle = Mount.makeStream(
	"DesignStage.DragHandle",
	{ args: { edge: Edge } },
	(node: HTMLElement, { edge }) =>
		Stream.callback<StageMessage>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					let start: {
						x: number
						y: number
						id: number
						snap: ReturnType<typeof snapsIn>
					} | null = null
					let last: Pulled | null = null
					/** where the pointer was last, for a modifier pressed with it held still */
					let at: Pulled | null = null
					let frame = 0
					let guided = false
					const moves = pullsOf(edge)
					const tell = (
						event: Pulled,
						phase: "start" | "move" | "end",
						found?: ReadonlyArray<Found>,
					) => {
						if (start === null) {
							return
						}
						const dx = event.clientX - start.x
						const dy = event.clientY - start.y
						const snap =
							start.snap === null ||
							event.altKey ||
							event.shiftKey ||
							event.metaKey ||
							event.ctrlKey ||
							phase === "start"
								? null
								: edgesSnapped(
										{
											x: start.snap.box.x + (moves.x === -1 ? dx : 0),
											y: start.snap.box.y + (moves.y === -1 ? dy : 0),
											width: start.snap.box.width + moves.x * dx,
											height: start.snap.box.height + moves.y * dy,
										},
										moves,
										start.snap,
										start.snap.frame,
									)
						const guides = phase === "end" || snap === null ? [] : snap.guides
						if (guides.length > 0 || guided) {
							guided = guides.length > 0
							Queue.offerUnsafe(queue, StageMessage.Guided({ lines: guides }))
						}
						Queue.offerUnsafe(
							queue,
							StageMessage.DraggedHandle({
								edge,
								phase,
								dx: dx + (snap?.dx ?? 0),
								dy: dy + (snap?.dy ?? 0),
								keep: event.shiftKey,
								centre: event.altKey,
								crop: event.metaKey || event.ctrlKey,
								...(found === undefined ? {} : { found }),
							}),
						)
					}
					const flush = () => {
						frame = 0
						if (last !== null) {
							tell(last, "move")
						}
						last = null
					}
					const down = (event: PointerEvent) => {
						if (event.button !== 0 || start !== null) {
							return
						}
						event.preventDefault()
						const stage = node.closest<HTMLElement>("[data-selected]")
						const also = (stage?.getAttribute("data-also") ?? "")
							.split(" ")
							.filter((each) => each !== "")
						const id = stage?.getAttribute("data-selected") ?? null
						const layer =
							stage === null || stage === undefined || id === null
								? null
								: stage.querySelector(`[data-kind][data-layer="${CSS.escape(id)}"]`)
						start = {
							x: event.clientX,
							y: event.clientY,
							id: event.pointerId,
							snap:
								stage === null || stage === undefined || layer === null || also.length > 0
									? null
									: snapsIn(stage, layer),
						}
						node.setPointerCapture(event.pointerId)
						tell(event, "start", stage === null || id === null ? [] : foundIn(stage, [id, ...also]))
					}
					const move = (event: PointerEvent) => {
						if (start === null || event.pointerId !== start.id) {
							return
						}
						pull(event)
					}
					const pull = (to: Pulled) => {
						last = to
						at = to
						if (frame === 0) {
							frame = requestAnimationFrame(flush)
						}
					}
					const modified = (event: KeyboardEvent) => {
						if (start !== null && at !== null && MODIFIERS.has(event.key)) {
							pull(withKeys(at, event))
						}
					}
					const up = (event: PointerEvent) => {
						if (start === null || event.pointerId !== start.id) {
							return
						}
						cancelAnimationFrame(frame)
						frame = 0
						last = null
						tell(event, "end")
						at = null
						start = null
					}
					// given up: nothing is said of where it was, so nothing is kept
					const giveUp = () => {
						cancelAnimationFrame(frame)
						frame = 0
						last = null
						at = null
						start = null
						if (guided) {
							guided = false
							Queue.offerUnsafe(queue, StageMessage.Guided({ lines: [] }))
						}
						Queue.offerUnsafe(queue, StageMessage.GaveUp())
					}
					const taken = (event: PointerEvent) => {
						if (start !== null && event.pointerId === start.id) {
							giveUp()
						}
					}
					const escaped = (event: KeyboardEvent) => {
						if (event.key === "Escape" && start !== null) {
							// this Escape ends the resize, and nothing else
							event.stopPropagation()
							giveUp()
						}
					}
					node.addEventListener("pointerdown", down)
					node.addEventListener("pointermove", move)
					node.addEventListener("pointerup", up)
					node.addEventListener("pointercancel", taken)
					window.addEventListener("keydown", escaped, true)
					window.addEventListener("keydown", modified)
					window.addEventListener("keyup", modified)
					return () => {
						cancelAnimationFrame(frame)
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", taken)
						window.removeEventListener("keydown", escaped, true)
						window.removeEventListener("keydown", modified)
						window.removeEventListener("keyup", modified)
					}
				}),
				(stop) => Effect.sync(stop),
			).pipe(Effect.andThen(Effect.never)),
		),
)

export const DragTurn = dragMount(
	"DesignStage.DragTurn",
	(point: DragPoint): StageMessage =>
		StageMessage.Turned({ phase: point.phase, dx: point.dx, dy: point.dy, shift: point.shift }),
	// a turn given up keeps nothing, as a carry and a resize
	{ givenUp: () => StageMessage.GaveUp() },
)
