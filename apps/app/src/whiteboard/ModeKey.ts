import type { Html, HtmlSubscription } from "effect/ui/html"
import type { KeymapEntry } from "../ui/uicontext/components/RecordKeys.ts"

// Two ways to look at a board, each put on and taken off by its key: zen leaves the board, its tools
// and its menu, and view leaves nothing to change it with. Matched by the key's place, as the look
// keys are: on a Mac Alt turns Z into Ω.

export type Mode = "zen" | "view"

const MODE_KEYS: ReadonlyArray<{ readonly code: string; readonly mode: Mode }> = [
	{ code: "KeyZ", mode: "zen" },
	{ code: "KeyR", mode: "view" },
]

/** The keys, as the keys sheet lists them. */
export const MODES: ReadonlyArray<KeymapEntry> = [
	{ keys: ["alt+z"], does: "Zen mode: the board and its tools alone" },
	{ keys: ["alt+r"], does: "View mode: look around, change nothing" },
]

/** The mode a key asks for, with Alt alone held: not while typing, held down or behind a dialog. */
export const modeKeyOf = (
	payload: HtmlSubscription.GlobalPayload<Html.KeyPayload>,
): Mode | undefined =>
	payload.alt &&
	!payload.ctrl &&
	!payload.meta &&
	!payload.shift &&
	!payload.editable &&
	!payload.composing &&
	!payload.repeat &&
	!payload.modal
		? MODE_KEYS.find((each) => each.code === payload.code)?.mode
		: undefined
