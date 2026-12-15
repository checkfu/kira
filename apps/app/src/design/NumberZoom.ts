import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { panBy } from "../ui/uicontext/components/canvas/Camera.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { actionOf } from "./Keys.ts"
import type { DesignAction, Pressed } from "./Keys.ts"

// Keys that move the view: the digits, for who would rather zoom with them than set opacity, and
// the arrows while nothing is picked to be moved by them.

const ZOOMS: ReadonlyMap<string, DesignAction> = new Map([
	["Digit0", "zoomReset"],
	["Digit1", "fitAll"],
	["Digit2", "fitSelected"],
])

/** What a key asks for. `zooms`: a digit alone zooms, or does nothing, and never sets opacity. */
export const askedBy = (pressed: Pressed, zooms: boolean): DesignAction | undefined => {
	const action = actionOf(pressed)
	return zooms && action === "opacity" ? ZOOMS.get(pressed.code) : action
}

/** How far an arrow moves the view, in the page's pixels, and how far with shift. */
const STEP = 40
const LONG_STEP = 160

/** The camera once an arrow was pressed with nothing picked: it looks further that way. */
export const lookedOn = (
	camera: Camera,
	way: { readonly x: number; readonly y: number },
	far: boolean,
): Camera => {
	const by = far ? LONG_STEP : STEP
	return panBy(camera, -Math.sign(way.x) * by, -Math.sign(way.y) * by)
}

// ---- Kept in this browser ---------------------------------------------------------------------

const KEY = "design-number-zoom"

/** Reads whether this person's digits zoom. A browser that refuses storage: no. */
export const readNumberZoom = Effect.sync(() => {
	try {
		return localStorage.getItem(KEY) === "on"
	} catch {
		return false
	}
})

/** Keeps the choice for every design opened in this browser. */
export const KeepNumberZoom = AppCommand.make(
	"design/KeepNumberZoom",
	{ args: { on: Schema.Boolean } },
	({ on }) =>
		Effect.sync(() => {
			try {
				if (on) {
					localStorage.setItem(KEY, "on")
				} else {
					localStorage.removeItem(KEY)
				}
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
