import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import type { HtmlPlay } from "effect/ui/html/testing"

// What starts an automation is picked in the one list that says what is chosen: its button is named
// "What starts it: <the choice>". A second choice, where a start by hand appears, is a button of its own.

/** The button of the list of everything that can start it, whatever it says now. */
export const STARTS = HtmlLocator.role("button", { name: /^What starts it: / })

/** Where a start by hand appears, whatever it says now. */
export const APPEARS_IN = HtmlLocator.role("button", { name: /^Appears in: / })

/** Picks what starts it by its words: "On a schedule", "When its webhook is called". */
export const startsWith = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	words: string,
) =>
	Effect.gen(function* () {
		yield* page.click(STARTS)
		yield* page.click(HtmlLocator.role("menuitem", { name: words }))
	})

/** Picks an event of kira that starts it, found by typing; the rest of its settings are the test's. */
export const startsOnEvent = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	search = "past its sla",
	words: RegExp = /An issue is past its SLA/u,
) =>
	Effect.gen(function* () {
		yield* page.click(STARTS)
		yield* page.type(HtmlLocator.label("Find what starts it…"), search)
		yield* page.click(HtmlLocator.role("menuitem", { name: words }))
	})

/** Picks where a start by hand appears, by its words: "A doc's menu". */
export const appearsIn = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	words: string,
) =>
	Effect.gen(function* () {
		yield* page.click(APPEARS_IN)
		yield* page.click(HtmlLocator.role("menuitem", { name: words }))
	})
