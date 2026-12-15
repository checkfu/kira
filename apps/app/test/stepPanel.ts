import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import type { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"

/** A step's card on the path, whose name opens its settings beside the path. */
export const stepCard = (name: string) => HtmlLocator.role("button", { name: `Edit ${name}` })

/** The open step's settings: a panel beside the path, named for its step. */
export const stepSettings = (at: number, name: string) =>
	HtmlLocator.role("dialog", { name: `Step ${at}: ${name}` })

/** The close button of the open settings. */
export const closeStep = HtmlLocator.role("button", { name: "Close" })

const anyStepSettings = HtmlLocator.role("dialog", { name: /^Step \d+: / })

/**
 * Does `use` in a step's settings: its card pressed to open them, and them closed after, as a
 * person does before moving on to the rest of the page.
 */
export const inStep = <Model, Msg, Events, Props, A, E, R>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	card: string,
	use: Effect.Effect<A, E, R>,
) =>
	Effect.gen(function* () {
		yield* page.click(stepCard(card))
		const done = yield* use
		yield* page.click(Locator.inside(anyStepSettings, closeStep))
		return done
	})

/**
 * Picks a step from the picker that is open: its app or group opened by the key that opens a
 * submenu, then the action or kind named.
 */
export const pickStep = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	group: string,
	name: string,
) =>
	Effect.gen(function* () {
		yield* page.fire(HtmlLocator.role("menuitem", { name: group }), "keydown", {
			key: "ArrowRight",
		})
		yield* page.click(HtmlLocator.role("menuitem", { name }))
	})
