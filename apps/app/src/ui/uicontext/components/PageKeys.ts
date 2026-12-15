import { Component } from "effect/ui"
import type { Renderer, Subscription } from "effect/ui"
import { HtmlCommand, HtmlSubscription } from "effect/ui/html"

// Page keys: the single-key shortcuts an app answers from anywhere (c for compose, j and k to move,
// g then i to go to the inbox). Every template and kit piece registers them here, on the kit's
// `HtmlSubscription.keySequences`, so they share one rule: a key typed into a field never runs a
// shortcut, and neither does one pressed while a layer holds the page: a modal dialog, an open kit
// menu or select, or a popover with focus inside (Anchor's `followAnchor` claims it with
// `HtmlSubscription.holdModal`), and no typed character while focus rests on a region that isn't a
// control, such as a chat's scroller (`isQuietRegion`; the region puts `lettersStay` on itself).
// Each component instance keeps its own half-typed sequence.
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
} & (
	| { readonly key: string; readonly keys?: never }
	| { readonly keys: readonly [string, ...Array<string>]; readonly key?: never }
)

const textInputs = new Set([
	"",
	"text",
	"search",
	"email",
	"url",
	"tel",
	"password",
	"number",
	"date",
	"datetime-local",
	"month",
	"time",
	"week",
])

/**
 * Whether `target` takes typed text: a text field, a select, an editor or a role=textbox. For a raw
 * listener that answers plain keys, such as a canvas's tool keys.
 */
export const isTypingTarget = (target: EventTarget | null): boolean => {
	if (!(target instanceof Element)) {
		return false
	}
	if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
		return true
	}
	if (target instanceof HTMLInputElement) {
		return textInputs.has(target.type)
	}
	if (target instanceof HTMLElement && target.isContentEditable) {
		return true
	}
	return target.closest("[role=textbox], [role=searchbox], [role=spinbutton]") !== null
}

/** A key that types a character: no Ctrl, Cmd or Alt. Space is left out, as it scrolls a region. */
const typesCharacter = (key: string, ctrl: boolean, meta: boolean, alt: boolean) =>
	key.length === 1 && key !== " " && !ctrl && !meta && !alt

// what takes focus to be pressed or moved over, and so may hear the page's letters: a link, a
// button, a list (its rows and cells, or the list itself), a widget with keys of its own (a canvas)
const control =
	"a[href], button, [role=button], [role=link], [role=row], [role=gridcell], [role=cell], [role=option], [role=treeitem], [role=menuitem], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=slider], [role=separator], [role=grid], [role=treegrid], [role=listbox], [role=tree], [role=menu], [role=tablist], [role=toolbar], [role=application]"

/**
 * Whether `target` is a region focus can rest on that is none of those: a scroller (a chat's
 * messages), a code block, a table's frame. A click there gives it focus, and the letters typed
 * next are meant for the field beside it, not the page: " cat" there must not be Space, then C
 * for New issue.
 */
export const isQuietRegion = (target: EventTarget | null): boolean =>
	target instanceof HTMLElement && target.hasAttribute("tabindex") && !target.matches(control)

/**
 * The keydown handler a focusable region that isn't a control puts on itself (`isQuietRegion`'s
 * kind): a typed character pressed while it has focus is taken, with the `preventDefault: true`
 * this goes with, so no page key runs on it. Page keys are matched on the document, where the
 * kit's payload no longer says what had focus, so the region says so itself:
 *
 *   h.div.attrs({ tabindex: "0", ... }).on("keydown", lettersStay(Msg.KeptLetter()), { preventDefault: true })
 *
 * Arrows, Space, Page Up and Down, Home and End still scroll it; Escape and keys with Ctrl, Cmd
 * or Alt still reach the page.
 */
export const lettersStay =
	<M>(message: M) =>
	(press: {
		readonly key: string
		readonly ctrl: boolean
		readonly meta: boolean
		readonly alt: boolean
		readonly editable: boolean
	}): M | undefined =>
		!press.editable && typesCharacter(press.key, press.ctrl, press.meta, press.alt)
			? message
			: undefined

// A surface that's leaving (its exit animation runs) no longer holds the keyboard.
const leaving = (element: Element) => element.closest("[data-ending-style]") !== null

const layer =
	"dialog[open], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [popover]"
const modal = "dialog:modal, [aria-modal=true]"

/**
 * Whether a keydown is free to run a page shortcut: nothing took it, it isn't typed into anything,
 * and no dialog or popover stands between it and the page. For a raw document listener.
 */
export const takesPageKey = (event: KeyboardEvent): boolean => {
	if (
		event.defaultPrevented ||
		event.isComposing ||
		event.ctrlKey ||
		event.metaKey ||
		event.altKey
	) {
		return false
	}
	const target = event.target instanceof Element ? event.target : null
	if (isTypingTarget(target)) {
		return false
	}
	if (
		isQuietRegion(target) &&
		typesCharacter(event.key, event.ctrlKey, event.metaKey, event.altKey)
	) {
		return false
	}
	const surface = target?.closest(layer)
	// a toast is a dialog in the top layer, but it never takes typing
	if (
		surface !== undefined &&
		surface !== null &&
		!leaving(surface) &&
		surface.closest("[data-toast-viewport]") === null
	) {
		return false
	}
	const document = target?.ownerDocument ?? globalThis.document
	return ![...document.querySelectorAll(modal)].some(
		(open) => !leaving(open) && open.checkVisibility(),
	)
}

/**
 * What the update that opens a field by a key also runs, so the field has focus in that same turn:
 * a dialog's first field (C's New issue title, Search's field), a picker's search (S on an issue).
 * The kit's dialog and menu move focus in themselves a frame or more later, and a fast typist's
 * next letters would land on the page in between, where they are its keys (C again, a list's j, k,
 * x) or nothing, and the field loses its first letters. This focuses at the commit of the opening
 * update, which runs in the key's own turn, so the very next key reaches the field. The field is
 * named once with `Html.ref` and put on it with `.ref(field)`; its owner runs
 * `$.evolve(…).run(focusOpened(field))` only as it opens, not while it is open already.
 */
export const focusOpened = <N extends HTMLElement>(field: Renderer.Ref<N>) =>
	HtmlCommand.focus(field, () => Component.noop)

/**
 * The page's single-key shortcuts and key sequences, as the kit's `keySequences` Subscription. A row
 * fires only when no field has focus and no layer holds the page, and the key's default is cancelled
 * when a row takes it. Rows match in order; a sequence waits a second for its next key.
 */
export const pageKeys = <Rows extends ReadonlyArray<PageKey<unknown>>>(
	table: Rows,
): Subscription.Subscription<Rows[number]["message"]> => HtmlSubscription.keySequences(table)
