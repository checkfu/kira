import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"
import type { Where } from "./StageTypes.ts"

/** A row of the layer tree let go on another: the layer, the one it is over, and where. */
export interface TreeDrop {
	readonly layer: string
	readonly over: string
	readonly where: Where
}

/** How far a pressed row is carried before it is a drag and not a click. */
const DRAG_START = 6

/** How a row shows where a carried row would go: a line at its edge, or a ring for inside. */
const MARKS: Record<Where, string> = {
	// the tree reads front to back, so the row above is the layer after
	after: "inset 0 2px 0 0 currentColor",
	before: "inset 0 -2px 0 0 currentColor",
	inside: "inset 0 0 0 1px currentColor",
}

/**
 * Carrying rows of the layer tree: a row pressed and carried is let go on another row, over its
 * upper or lower edge to stand beside that layer, or over the middle of a frame's row to go
 * inside it. The row it would go to is marked while it is carried; the mark is the mount's own
 * and gone when the row is let go.
 */
export const Drag = Mount.makeStream("DesignTree.Drag", {}, (node: HTMLElement) =>
	Stream.callback<TreeDrop>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let press: { layer: string; x: number; y: number; far: boolean } | null = null
				let marked: HTMLElement | null = null
				const unmark = () => {
					marked?.style.removeProperty("box-shadow")
					marked = null
				}
				const rowAt = (event: PointerEvent) => {
					const row = document
						.elementFromPoint(event.clientX, event.clientY)
						?.closest<HTMLElement>("[data-row]")
					return row !== null && row !== undefined && node.contains(row) ? row : null
				}
				const aim = (event: PointerEvent) => {
					const row = rowAt(event)
					const over = row?.getAttribute("data-row")
					if (row === null || over === null || over === undefined) {
						return null
					}
					const rect = row.getBoundingClientRect()
					const part = (event.clientY - rect.top) / Math.max(1, rect.height)
					const frame = row.getAttribute("data-kind") === "frame"
					// an instance draws its component's layers: nothing of its own to go into
					const takes = frame && row.getAttribute("data-instance") === undefined
					const where: Where =
						takes && part > 0.3 && part < 0.7 ? "inside" : part < 0.5 ? "after" : "before"
					return { row, over, where }
				}
				const onDown = (event: PointerEvent) => {
					const row = event.button === 0 ? rowAt(event) : null
					const layer = row?.getAttribute("data-row")
					if (layer !== null && layer !== undefined) {
						press = { layer, x: event.clientX, y: event.clientY, far: false }
					}
				}
				const onMove = (event: PointerEvent) => {
					if (press === null) {
						return
					}
					if (
						!press.far &&
						Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START
					) {
						return
					}
					press.far = true
					const aimed = aim(event)
					unmark()
					if (aimed !== null && aimed.over !== press.layer) {
						marked = aimed.row
						marked.style.setProperty("box-shadow", MARKS[aimed.where])
					}
				}
				const onUp = (event: PointerEvent) => {
					const was = press
					press = null
					unmark()
					if (was === null || !was.far) {
						return
					}
					const aimed = aim(event)
					if (aimed !== null && aimed.over !== was.layer) {
						Queue.offerUnsafe(queue, { layer: was.layer, over: aimed.over, where: aimed.where })
					}
				}
				node.addEventListener("pointerdown", onDown)
				window.addEventListener("pointermove", onMove)
				window.addEventListener("pointerup", onUp)
				window.addEventListener("pointercancel", onUp)
				return () => {
					unmark()
					node.removeEventListener("pointerdown", onDown)
					window.removeEventListener("pointermove", onMove)
					window.removeEventListener("pointerup", onUp)
					window.removeEventListener("pointercancel", onUp)
				}
			}),
			(release) => Effect.sync(release),
		).pipe(Effect.andThen(Effect.never)),
	),
)

/** The tree's carrying, said as the page's own message. */
export const treeDrag = <M>(to: (drop: TreeDrop) => M) => Drag().pipe(Mount.map(to))
