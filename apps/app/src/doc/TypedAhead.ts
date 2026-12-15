import { Context } from "effect"

// A new doc's page only exists once the board has answered, and for that moment (a round trip and a
// page) the keys typed go to whatever has the focus: a letter is a shortcut ("c" opens New issue) and
// the first words of the title are lost. So the press that asks for a doc takes the focus into a
// field of its own the moment it is made, and what is typed there is handed to the doc's page, which
// puts it in the title. This is the hand-off: one field at a time, held for the doc that is on its way.

/** The field the typing lands in while the doc is on its way: a text field, so shortcuts leave it be. */
export interface Catcher {
	/** what has been typed in it */
	readonly value: () => string
	/** takes it away */
	readonly remove: () => void
}

export interface TypedAheadShape {
	/** Takes the focus into a field of its own now; null where there is no page to hold one. */
	readonly begin: () => Catcher | null
	/** The doc is made: its page, once it opens, takes what was typed with `take`. */
	readonly hold: (catcher: Catcher | null, doc: string) => void
	/** The doc was not made: the field goes. */
	readonly drop: (catcher: Catcher | null) => void
	/** What was typed ahead of this doc's page, and the field gone; "" for a doc nothing was typed for. */
	readonly take: (doc: string) => string
}

/** Finds that field on the page. */
export const AHEAD = "[data-typed-ahead]"

/** How long a field waits for its page before it goes, nothing typed in it kept. */
const WAITS = 8000

/** Makes the field the typing lands in, on a page that has one to make; null for a host with none. */
const fieldOnPage = (): Catcher | null => {
	if (typeof document === "undefined") {
		return null
	}
	const field = document.createElement("textarea")
	field.setAttribute("aria-label", "New doc")
	field.setAttribute("aria-hidden", "true")
	field.setAttribute("tabindex", "-1")
	field.setAttribute("data-typed-ahead", "")
	// out of sight and out of the layout: it only has to hold the caret and the letters
	field.style.cssText =
		"position:fixed;inset-block-start:0;inset-inline-start:0;inline-size:1px;block-size:1px;opacity:0;pointer-events:none"
	document.body.append(field)
	field.focus({ preventScroll: true })
	return { value: () => field.value, remove: () => field.remove() }
}

export const makeTypedAhead = (
	make: () => Catcher | null = fieldOnPage,
	waits: number = WAITS,
	later: (run: () => void, ms: number) => void = (run, ms) => {
		setTimeout(run, ms)
	},
): TypedAheadShape => {
	let holding: { readonly doc: string; readonly catcher: Catcher } | null = null
	const let_go = () => {
		holding?.catcher.remove()
		holding = null
	}
	return {
		begin: make,
		hold: (catcher, doc) => {
			if (catcher === null) {
				return
			}
			let_go()
			holding = { doc, catcher }
			later(() => {
				if (holding?.catcher === catcher) {
					let_go()
				}
			}, waits)
		},
		drop: (catcher) => {
			catcher?.remove()
		},
		take: (doc) => {
			if (holding?.doc !== doc) {
				return ""
			}
			const typed = holding.catcher.value()
			let_go()
			return typed
		},
	}
}

/** The one hand-off for the whole app. */
export const TypedAhead: Context.Reference<TypedAheadShape> = Context.Reference<TypedAheadShape>(
	"kira/doc/TypedAhead",
	{ defaultValue: () => makeTypedAhead() },
)
