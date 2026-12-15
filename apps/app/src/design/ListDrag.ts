import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"

/** A row of a short list carried to another's place: both by where they are, from the top. */
export interface ListDrop {
	readonly from: number
	readonly to: number
}

/**
 * Carrying the rows of a short list, such as a layer's fills. A row is an element with its index
 * as `data-item`, and is carried by the element in it with `data-grip`. The place it would take is
 * marked while it is carried; the mark is the mount's own and gone when the row is let go. With
 * focus on the grip ↑ and ↓ move it a place, and focus goes with it, so the next press goes on.
 */
export const ListDrag = Mount.makeStream("DesignInspector.ListDrag", {}, (node: HTMLElement) =>
	Stream.callback<ListDrop>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let from: number | null = null
				let marked: HTMLElement | null = null
				const unmark = () => {
					marked?.style.removeProperty("box-shadow")
					marked = null
				}
				const rowOf = (target: EventTarget | null) => {
					const row = target instanceof Element ? target.closest<HTMLElement>("[data-item]") : null
					return row !== null && node.contains(row) ? row : null
				}
				const indexOf = (row: HTMLElement) => Number(row.dataset["item"])
				const onDown = (event: PointerEvent) => {
					const grip = event.target instanceof Element ? event.target.closest("[data-grip]") : null
					const row = rowOf(grip)
					if (event.button === 0 && row !== null) {
						from = indexOf(row)
					}
				}
				const over = (event: PointerEvent) =>
					rowOf(document.elementFromPoint(event.clientX, event.clientY))
				const onMove = (event: PointerEvent) => {
					if (from === null) {
						return
					}
					const row = over(event)
					unmark()
					if (row !== null && indexOf(row) !== from) {
						marked = row
						row.style.setProperty(
							"box-shadow",
							`inset 0 ${indexOf(row) < from ? 2 : -2}px 0 0 currentColor`,
						)
					}
				}
				const onUp = (event: PointerEvent) => {
					const was = from
					from = null
					unmark()
					const row = was === null ? null : over(event)
					if (was !== null && row !== null && indexOf(row) !== was) {
						Queue.offerUnsafe(queue, { from: was, to: indexOf(row) })
					}
				}
				const onCancel = () => {
					from = null
					unmark()
				}
				const onKey = (event: KeyboardEvent) => {
					const way = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
					const grip = event.target instanceof Element ? event.target.closest("[data-grip]") : null
					const row = rowOf(grip)
					if (way === 0 || row === null) {
						return
					}
					// the canvas moves what is picked by these keys: here they are the list's
					event.preventDefault()
					event.stopPropagation()
					const to = indexOf(row) + way
					const there = node.querySelector<HTMLElement>(`[data-item="${to}"] [data-grip]`)
					if (there !== null) {
						Queue.offerUnsafe(queue, { from: indexOf(row), to })
						there.focus()
					}
				}
				node.addEventListener("keydown", onKey)
				node.addEventListener("pointerdown", onDown)
				window.addEventListener("pointermove", onMove)
				window.addEventListener("pointerup", onUp)
				window.addEventListener("pointercancel", onCancel)
				return () => {
					unmark()
					node.removeEventListener("keydown", onKey)
					node.removeEventListener("pointerdown", onDown)
					window.removeEventListener("pointermove", onMove)
					window.removeEventListener("pointerup", onUp)
					window.removeEventListener("pointercancel", onCancel)
				}
			}),
			(release) => Effect.sync(release),
		).pipe(Effect.andThen(Effect.never)),
	),
)

/** The list's carrying, said as the page's own message. */
export const listDrag = <M>(to: (drop: ListDrop) => M) => ListDrag().pipe(Mount.map(to))
