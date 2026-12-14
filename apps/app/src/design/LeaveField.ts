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

/** The inputs Enter keeps the typing of; on a box to tick or a file to choose it does other things. */
const TYPED: ReadonlySet<string> = new Set(["text", "number", "search", "url", "email", "tel"])

/**
 * How a key leaves the field it is pressed in, or null when the key is the field's own. Escape
 * gives the typing up; Enter in a typed input keeps it, as leaving a field by Tab keeps it. Enter
 * is a new line in a textarea and a choice in a list, and an Enter a field's own handler took
 * (a color's hex, kept in place) stays the field's.
 */
export const leftBy = (
	press: { readonly key: string; readonly taken: boolean },
	field: { readonly tagName: string; readonly type?: string },
): "gaveUp" | "kept" | null =>
	press.key === "Escape"
		? "gaveUp"
		: press.key === "Enter" &&
			  !press.taken &&
			  field.tagName === "INPUT" &&
			  TYPED.has(field.type ?? "text")
			? "kept"
			: null

/**
 * Escape or Enter pressed in a field: the field is left, its typing given up or kept. Tab stays the
 * browser's, and goes on to the next field.
 */
const onKey = (event: KeyboardEvent) => {
	const field = event.target
	if (event.isComposing || !isField(field)) {
		return
	}
	const left = leftBy({ key: event.key, taken: event.defaultPrevented }, field)
	if (left === null) {
		return
	}
	// its own: the canvas does not also take this Escape for the selection, nor the page this Enter
	event.stopPropagation()
	if (left === "gaveUp" && field.tagName !== "SELECT") {
		// before the caret leaves, so leaving keeps nothing
		field.value = givenUp({ drawn: field.getAttribute("value"), now: field.value })
	}
	// to the canvas, which hears its keys only while it has the caret; with no canvas, to the page.
	// What Enter kept is the field's change as the caret leaves it, written as Tab writes it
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
 * nothing there, and the tools' keys stayed letters in a field nobody was typing in. Enter
 * leaves the same way, keeping what was typed: a field is drawn anew once its value is kept, and
 * the caret was left on the page, where the canvas's keys go nowhere.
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

/** On a panel of fields: Escape or Enter in any of them leaves it, for the canvas. */
export const leaveOnEscape = () => LeaveOnEscape().pipe(Mount.map((nothing: never) => nothing))
export { LeaveOnEscape }
