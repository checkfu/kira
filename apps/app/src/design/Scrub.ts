import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"

/** A number being dragged: as CSS, while dragged (`live`) and once let go. */
export interface Scrubbed {
	readonly value: string
	readonly live: boolean
}

const NUMBER = /^(-?\d*\.?\d+)(px|%|em|rem|deg|turn|vh|vw)?$/u

/** How much a pixel of travel moves a number with this unit, and its bounds. */
const scaleOf = (unit: string) =>
	unit === ""
		? { step: 0.01, min: 0, max: 1 }
		: unit === "turn"
			? { step: 0.01, min: -Infinity, max: Infinity }
			: { step: 1, min: -Infinity, max: Infinity }

/** A number as CSS: whole pixels or degrees, two decimals for turns or a number without a unit. */
export const scrubbed = (written: string, travel: number, fast: boolean): string | undefined => {
	const read = NUMBER.exec(written.trim())
	if (read === null) {
		return undefined
	}
	const unit = read[2] ?? ""
	const { step, min, max } = scaleOf(unit)
	const moved = Number(read[1]) + travel * step * (fast ? 10 : 1)
	const kept = Math.min(max, Math.max(min, moved))
	return `${unit === "" || unit === "turn" ? Math.round(kept * 100) / 100 : Math.round(kept)}${unit}`
}

/**
 * The field a caption changes: the input of the label that holds it. The caption sits in a slot
 * of the field's frame, a level below the label, not beside the input.
 */
export const fieldOf = <Input>(caption: {
	closest: (selector: string) => { querySelector: (selector: string) => Input | null } | null
}): Input | null => caption.closest("label")?.querySelector("input") ?? null

/**
 * A field's caption dragged sideways changes its number: the field's value when the press began,
 * moved a step for each pixel (ten with shift), shown while dragged and kept when let go. A value
 * that is not one number with a unit is left alone.
 */
export const Scrub = Mount.makeStream("DesignInspector.Scrub", {}, (node: HTMLElement) =>
	Stream.callback<Scrubbed>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let press: { x: number; from: string; last: string | undefined } | null = null
				const field = () => fieldOf(node)
				const onDown = (event: PointerEvent) => {
					const input = field()
					if (event.button !== 0 || input === null || input.disabled) {
						return
					}
					if (scrubbed(input.value, 0, false) === undefined) {
						return
					}
					event.preventDefault()
					node.setPointerCapture(event.pointerId)
					press = { x: event.clientX, from: input.value, last: undefined }
				}
				const onMove = (event: PointerEvent) => {
					if (press === null) {
						return
					}
					const value = scrubbed(press.from, event.clientX - press.x, event.shiftKey)
					if (value !== undefined && value !== press.last) {
						press.last = value
						Queue.offerUnsafe(queue, { value, live: true })
					}
				}
				const onUp = () => {
					if (press?.last !== undefined) {
						Queue.offerUnsafe(queue, { value: press.last, live: false })
					}
					press = null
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

export const scrub = <M>(to: (scrubbed: Scrubbed) => M) => Scrub().pipe(Mount.map(to))
