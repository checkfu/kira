import type { MenuEntry } from "../ui/uicontext/components/Menu.ts"

/** What decides what a conversation of several bots keeps in its menu on a phone. */
export interface GroupMenuState {
	/** the bots in it, in the order they stand */
	readonly members: ReadonlyArray<{ readonly bot: string; readonly name: string }>
	/** a change is on its way: nothing is offered to take out meanwhile */
	readonly busy: boolean
}

/** The most bots one conversation holds. */
const MOST = 6

/**
 * The menu a conversation of several bots keeps on a phone, where its header has no room for the
 * buttons: Add a bot while there is room, Put away, and, set apart, each bot taken out by name.
 * An entry's value is "add", "away" or "out:" and the bot's id.
 */
export const groupMenu = (state: GroupMenuState): ReadonlyArray<MenuEntry> => {
	const out: ReadonlyArray<MenuEntry> =
		state.members.length > 1
			? state.members.map((member) => ({
					_tag: "Item" as const,
					value: `out:${member.bot}`,
					label: `Take ${member.name} out`,
					disabled: state.busy,
				}))
			: []
	return [
		...(state.members.length < MOST
			? [{ _tag: "Item" as const, value: "add", label: "Add a bot" }]
			: []),
		{ _tag: "Item" as const, value: "away", label: "Put away" },
		...(out.length > 0 ? [{ _tag: "Separator" as const }, ...out] : []),
	]
}
