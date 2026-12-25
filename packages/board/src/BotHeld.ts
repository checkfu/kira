import { Schema } from "effect"
import { hostOf, saysOf, Sites } from "./BotSites.ts"
import { ToolsOff } from "./BotTools.ts"

// What a bot's person turned off for it, and the websites they named, held to on a machine of theirs.
// There a coding tool of theirs runs the bot, with that tool's own ways to run a command or read a page.
// All kira can hold is what the tool asks before it does: the connector refuses it (AcpSessions.ts).
// It asks each time for a bot, as a bot's session has none of its person's own settings (BOT_SESSION in Agents.ts).

/** What its machine is told to hold a bot to. */
export const BotHeld = Schema.Struct({ toolsOff: ToolsOff, sites: Sites })
export type BotHeld = typeof BotHeld.Type

/** The kinds of call, as an agent's protocol names them, that run something or change a file. */
const CHANGES: ReadonlySet<string> = new Set(["execute", "edit", "delete", "move"])
const ADDRESS = /https?:\/\/[^\s"'<>\\()]+/giu

/**
 * Whether its person said no already to what an agent asks to do: `kind` is the call's in the
 * protocol, never its title, which may be words a model wrote; `input` is all it was given. A page
 * whose address the call doesn't say is asked of the person, as every other call is.
 */
export const isHeldBack = (
	{ toolsOff, sites }: BotHeld,
	{ kind, input }: { readonly kind: string | undefined; readonly input: string },
): boolean =>
	kind === "fetch"
		? toolsOff.includes("web") ||
			(input.match(ADDRESS) ?? []).some(
				(address) => hostOf(address) !== undefined && saysOf(sites, address) === "block",
			)
		: kind !== undefined && CHANGES.has(kind) && toolsOff.includes("computer")
