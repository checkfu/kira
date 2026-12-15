import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import type { MenuEntry } from "./ui/uicontext/components/Menu.core.ts"

// The automation a "Run another automation" step runs, picked by its name: the ones that are on,
// with a search for when there are many. One that was turned off since stays named, saying it is
// off, and cannot be picked again; one that is not to be found is said so. The automation being
// built is never offered: it would run itself.

/** One automation as the picker needs it. */
export interface Pickable {
	readonly id: string
	readonly title: string
	readonly on: boolean
}

/** What the picker's button says for the one held. */
export const heldWords = (held: string, all: ReadonlyArray<Pickable>): string => {
	if (held === "") {
		return "Pick an automation"
	}
	const found = all.find((each) => each.id === held)
	return found === undefined
		? "An automation that isn't here"
		: found.on
			? found.title
			: `${found.title} (off)`
}

/** Whether the one held is no longer one to run: off, or gone. A person is told so beside the picker. */
export const heldProblem = (held: string, all: ReadonlyArray<Pickable>): string | null => {
	if (held === "") {
		return null
	}
	const found = all.find((each) => each.id === held)
	return found === undefined
		? "This automation isn't here any more. Pick another."
		: found.on
			? null
			: `${found.title} is off, so it can't run. Turn it on, or pick another.`
}

/** The picker's entries: those that are on, then the one held when it is off (dimmed, not pickable). */
export const pickEntries = (
	held: string,
	all: ReadonlyArray<Pickable>,
): ReadonlyArray<MenuEntry> => {
	const on = all.filter((each) => each.on)
	const off = all.find((each) => each.id === held && !each.on)
	return [
		...on.map((each) => ({ _tag: "Item" as const, value: each.id, label: each.title })),
		...(off === undefined
			? []
			: [{ _tag: "Item" as const, value: off.id, label: `${off.title} (off)`, disabled: true }]),
	]
}

/** A menu of the automations to run, with a search field; a pick says its id. */
export const AutomationPick = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly held: string
		readonly automations: ReadonlyArray<Pickable>
		readonly picked: (id: string) => M
	},
): View.Content<M> =>
	Menu(h, {
		key: options.key,
		props: {
			label: heldWords(options.held, options.automations),
			title: "Pick an automation",
			entries: pickEntries(options.held, options.automations),
			search: { placeholder: "Find an automation…", empty: "No automation is on yet" },
			closeOnPick: true,
			size: "sm",
			emphasis: "outline",
		},
		onEmit: only({ RequestedPick: ({ value }) => options.picked(value) }),
	})
