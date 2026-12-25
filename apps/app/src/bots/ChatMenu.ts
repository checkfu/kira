import type { MenuEntry } from "../ui/uicontext/components/Menu.ts"

/** What decides what a chat's More menu holds. */
export interface ChatMenuState {
	/** the header is short of room: the buttons the header has no room for are here too */
	readonly narrow: boolean
	/** the bot's one conversation with its person: it is reset, not archived, and has Earlier conversations */
	readonly main: boolean
	/** its bot is retired or deleted: it is read, and nothing more */
	readonly ended: boolean
	readonly archived: boolean
	/** the reader may only look: it is not theirs to reset or put away */
	readonly looking?: boolean
	/** the conversation is on the page and its feed whole: it can be saved as a file */
	readonly exportable: boolean
	/** the words of the browser button, when the bot has used its browser or it is being watched */
	readonly browser: string | null
	/** whether what the bot thinks is shown; null where there is no conversation to show it in */
	readonly thinking?: boolean | null
	/** a bot may be added to this conversation, and the header may have no room for the button */
	readonly addBot?: boolean
	/** the words of the call button, where the bot can be called */
	readonly call?: string | null
}

const item = (value: string, label: string): MenuEntry => ({ _tag: "Item", value, label })

/**
 * The header's menu: what is rarely wanted, and what has no room in the row. Groups
 * are told apart by a line; an empty group leaves none.
 */
export const chatMenu = (state: ChatMenuState): ReadonlyArray<MenuEntry> => {
	const groups: ReadonlyArray<ReadonlyArray<MenuEntry>> = [
		state.narrow
			? [
					...(state.call === undefined || state.call === null ? [] : [item("call", state.call)]),
					...(state.browser === null ? [] : [item("browser", state.browser)]),
					item("library", "Library"),
					item("commands", "Commands"),
					...(state.addBot === true ? [item("add-bot", "Add a bot")] : []),
					...(state.main && !state.ended ? [item("settings", "Settings")] : []),
				]
			: [],
		[
			...(state.main ? [item("earlier", "Earlier conversations")] : []),
			...(state.thinking === undefined || state.thinking === null
				? []
				: [item("thinking", state.thinking ? "Hide its thinking" : "Show its thinking")]),
			...(state.exportable ? [item("export", "Export")] : []),
			...(!state.ended && !state.archived && state.looking !== true
				? [item("archive", state.main ? "Reset conversation" : "Archive")]
				: []),
		],
	]
	return groups
		.filter((group) => group.length > 0)
		.flatMap((group, index) => (index === 0 ? group : [{ _tag: "Separator" as const }, ...group]))
}
