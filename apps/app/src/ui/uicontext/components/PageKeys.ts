import type { Subscription } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"

// Page keys: the single-key shortcuts an app answers from anywhere (c for compose, j and k to move,
// g then i to go to the inbox). Every template and kit piece registers them here, on the kit's
// `HtmlSubscription.keySequences`, so they share one rule: a key typed into a field never runs a
// shortcut, and neither does one pressed while a layer holds the page: a modal dialog, an open kit
// menu or select, or a popover with focus inside (Anchor's `followAnchor` claims it with
// `HtmlSubscription.holdModal`). Each component instance keeps its own half-typed sequence.
//
//   subscriptions: () => [pageKeys([{ key: "c", message: Msg.PressedCompose() }])]
//
// Keys with Ctrl, Cmd or Alt aren't page keys unless a row asks for one with `mod: true`.

/** One page shortcut: a key, or keys pressed in turn ("g" then "i"), and what it asks for. */
export type PageKey<M> = {
	readonly message: M
	/** when set, the key matches only with Shift down (true) or up (false); unset, either */
	readonly shift?: boolean
	/** whether a held key repeats it; off by default */
	readonly repeat?: boolean
	/** Ctrl on Windows and Linux, Cmd on a Mac, such as Mod+Z for undo */
	readonly mod?: boolean
	/** whether it also answers in a field, as Mod+. does; off by default */
	readonly whileTyping?: boolean
} & ({ readonly key: string; readonly keys?: never } | { readonly keys: readonly [string, ...Array<string>]; readonly key?: never })

const textInputs = new Set(["", "text", "search", "email", "url", "tel", "password", "number", "date", "datetime-local", "month", "time", "week"])

/**
 * Whether `target` takes typed text: a text field, a select, an editor or a role=textbox. For a raw
 * listener that answers plain keys, such as a canvas's tool keys.
 */
export const isTypingTarget = (target: EventTarget | null): boolean => {
	if (!(target instanceof Element)) return false
	if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
	if (target instanceof HTMLInputElement) return textInputs.has(target.type)
	if (target instanceof HTMLElement && target.isContentEditable) return true
	return target.closest("[role=textbox], [role=searchbox], [role=spinbutton]") !== null
}

// A surface that's leaving (its exit animation runs) no longer holds the keyboard.
const leaving = (element: Element) => element.closest("[data-ending-style]") !== null

const layer = "dialog[open], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [popover]"
const modal = "dialog:modal, [aria-modal=true]"

/**
 * Whether a keydown is free to run a page shortcut: nothing took it, it isn't typed into anything,
 * and no dialog or popover stands between it and the page. For a raw document listener.
 */
export const takesPageKey = (event: KeyboardEvent): boolean => {
	if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false
	const target = event.target instanceof Element ? event.target : null
	if (isTypingTarget(target)) return false
	const surface = target?.closest(layer)
	// a toast is a dialog in the top layer, but it never takes typing
	if (surface != null && !leaving(surface) && surface.closest("[data-toast-viewport]") === null) return false
	const document = target?.ownerDocument ?? globalThis.document
	return ![...document.querySelectorAll(modal)].some((open) => !leaving(open) && open.checkVisibility())
}

/**
 * The page's single-key shortcuts and key sequences, as the kit's `keySequences` Subscription. A row
 * fires only when no field has focus and no layer holds the page, and the key's default is cancelled
 * when a row takes it. Rows match in order; a sequence waits a second for its next key.
 */
export const pageKeys = <Rows extends ReadonlyArray<PageKey<unknown>>>(table: Rows): Subscription.Subscription<Rows[number]["message"]> =>
	HtmlSubscription.keySequences(table)
