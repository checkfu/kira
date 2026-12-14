import { Effect, Stream } from "effect"
import { Mount } from "effect/ui"

/** A field of the inspector: where a value is typed or picked. */
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/** The design's canvas, as its stage names itself. */
const CANVAS = '[role="application"][aria-label="Canvas"]'

const FIELDS: ReadonlySet<string> = new Set(["INPUT", "SELECT", "TEXTAREA"])

const isField = (target: EventTarget | null): target is Field =>
	target !== null && "tagName" in target && FIELDS.has(String(target.tagName))

/**
 * What a field shows once Escape gives its typing up: the value it was drawn with, which is what
 * the layer holds. A select is drawn with its choice already made, so it is left as it is.
 */
export const givenUp = (field: { readonly drawn: string | null; readonly now: string }): string =>
	field.drawn ?? field.now

/** Escape pressed in a field: its typing is given up and the field left. */
const onKey = (event: KeyboardEvent) => {
	const field = event.target
	if (event.key !== "Escape" || event.isComposing || !isField(field)) {
		return
	}
	// its own: the canvas does not also take this Escape for the selection
	event.stopPropagation()
	if (field.tagName !== "SELECT") {
		// before the caret leaves, so leaving keeps nothing
		field.value = givenUp({ drawn: field.getAttribute("value"), now: field.value })
	}
	// to the canvas, which hears its keys only while it has the caret; with no canvas, to the page
	const canvas = document.querySelector<HTMLElement>(CANVAS)
	if (canvas === null) {
		field.blur()
	} else {
		canvas.focus({ preventScroll: true })
	}
}

/**
 * Escape in one of a panel's fields gives the typing up and leaves the field: what was typed and
 * not yet kept goes back to what the layer holds, and the caret goes to the canvas, so the next
 * key is the canvas's again (a second Escape lets the selection go). Without it Escape did
 * nothing there, and the tools' keys stayed letters in a field nobody was typing in.
 */
const LeaveOnEscape = Mount.makeStream("DesignInspector.LeaveOnEscape", {}, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				node.addEventListener("keydown", onKey)
				return () => node.removeEventListener("keydown", onKey)
			}),
			(stop) => Effect.sync(stop),
		).pipe(Effect.andThen(Effect.never)),
	),
)

/** On a panel of fields: Escape in any of them gives its typing up and leaves it. */
export const leaveOnEscape = () => LeaveOnEscape().pipe(Mount.map((nothing: never) => nothing))
export { LeaveOnEscape }
