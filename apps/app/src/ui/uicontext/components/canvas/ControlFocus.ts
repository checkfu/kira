import { isElement } from "../Nodes.ts"
// A control pressed with the mouse keeps the focus, and Space would press it again though the
// person is back on the canvas. One reached by the keyboard is being worked by it, and keeps the
// keys that press it.

const CONTROLS =
	"button, a[href], summary, select, input, [role=button], [role=tab], [role=menuitem]"

/** Whether a key pressed on a control beside the canvas, or on it, presses that control. */
export const pressesControl = (
	key: string,
	on: {
		/** focus is on a control */
		readonly control: boolean
		/** the focus came to it by the keyboard */
		readonly keyed: boolean
	},
): boolean => on.control && on.keyed && (key === " " || key === "Enter")

/**
 * How the focus got where it is, read as it arrives: once a key is pressed a browser may draw the
 * ring on what the mouse focused too.
 */
export const controlFocus = (doc: Document) => {
	let keyed = doc.activeElement?.matches(":focus-visible") ?? false
	const onFocus = (event: FocusEvent) => {
		keyed = isElement(event.target) && event.target.matches(":focus-visible")
	}
	return {
		/** Whether this key is the focused control's own. */
		keeps: (key: string) =>
			pressesControl(key, {
				control: (doc.activeElement?.closest(CONTROLS) ?? null) !== null,
				keyed,
			}),
		listen: () => {
			doc.addEventListener("focusin", onFocus, true)
			return () => doc.removeEventListener("focusin", onFocus, true)
		},
	}
}
