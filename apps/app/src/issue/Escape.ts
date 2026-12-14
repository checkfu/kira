import { Schema } from "effect"

/**
 * Where focus was when Escape was pressed on an issue's page: on the page itself (nothing focused,
 * or the page's own container), in a text field, or on a control such as a property's button.
 */
export const EscapeFocus = Schema.Literals(["page", "field", "control"])
export type EscapeFocus = typeof EscapeFocus.Type

/** What Escape does there: go back to where the issue was opened from, let go of the focus, or nothing. */
export type EscapeDoes = "leave" | "blur" | "stay"

/**
 * Escape leaves an issue's page only for someone reading it: nothing open and nothing focused on
 * it. With a popup, menu or picker open the key is the popup's; with a field or a control focused
 * it lets go of that first, so a second press, with nothing focused, leaves. Each press is read on
 * its own: nothing is remembered between presses.
 */
export const escapeDoes = (focus: EscapeFocus, popupOpen: boolean): EscapeDoes =>
	popupOpen ? "stay" : focus === "page" ? "leave" : "blur"
