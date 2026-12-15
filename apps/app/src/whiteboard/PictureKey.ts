import type { Html, HtmlSubscription } from "effect/ui/html"
import type { KeymapEntry } from "../ui/uicontext/components/RecordKeys.ts"

// Shift+Alt+C copies what is picked (or the whole board) as a picture, as Copy as PNG in the menu does.
// Matched by the key's place, as the look keys are: on a Mac Alt turns C into ç.

/** The key that copies a picture, as the keys sheet lists it. */
export const PICTURE_KEY: KeymapEntry = { keys: ["shift+alt+c"], does: "Copy as PNG" }

/**
 * Whether Shift and Alt were held, not Mod, with C: not while typing, held down or behind a dialog.
 */
export const isPictureKey = (payload: HtmlSubscription.GlobalPayload<Html.KeyPayload>) =>
	payload.ctrl === false &&
	payload.meta === false &&
	payload.alt &&
	payload.shift &&
	payload.code === "KeyC" &&
	!payload.editable &&
	!payload.composing &&
	!payload.repeat &&
	!payload.modal
