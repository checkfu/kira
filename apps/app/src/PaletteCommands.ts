import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { RUN_AUTOMATION } from "./AutomationsOnAsked.ts"
import { SECTIONS } from "./Sections.ts"
import type { Section } from "./Sections.ts"
import { AppRoute } from "./routes.ts"

// The commands Search offers on every page, as one table: the palette lists each row whose words
// hold every word typed, above what the search found, and choosing one does what its row says.

/**
 * What a command does when it is chosen: go to an address; make a doc and open it, as the Docs
 * sidebar's New doc does; or ask a new channel's name in the field, then make it and open it, as
 * Chat's New channel does.
 */
export type ShellDoes =
	| { readonly _tag: "Go"; readonly href: string }
	/** opens the New issue C opens on the page (NewIssueAsked) */
	| { readonly _tag: "NewIssue" }
	| { readonly _tag: "NewDoc" }
	| { readonly _tag: "NewChannel" }
	/** opens the automations of the record the page is of (AutomationsOnAsked) */
	| { readonly _tag: "RunAutomation" }

export interface ShellCommand {
	readonly id: string
	readonly label: string
	readonly icon: FrameIconName
	/** the key that does the same outside Search, shown at the row's end */
	readonly key?: string
	readonly does: ShellDoes
}

/** The rail's sections Search goes to, each by the rail's own address, in the rail's order. */
const GO_TO: ReadonlyArray<{ readonly section: Section; readonly label: string }> = [
	{ section: "inbox", label: "Inbox" },
	{ section: "docs", label: "Docs" },
	{ section: "chat", label: "Chat" },
	{ section: "code", label: "Code" },
	{ section: "automations", label: "Automations" },
	{ section: "bots", label: "Bots" },
]

const go = (id: string, label: string, icon: FrameIconName, href: string): ShellCommand => ({
	id: `go:${id}`,
	label: `Go to ${label}`,
	icon,
	does: { _tag: "Go", href },
})

/** Every command Search offers anywhere, in the order it lists them. */
export const SHELL_COMMANDS: ReadonlyArray<ShellCommand> = [
	{ id: "new:issue", label: "New issue", icon: "issues", key: "c", does: { _tag: "NewIssue" } },
	{ id: "new:doc", label: "New doc", icon: "doc", does: { _tag: "NewDoc" } },
	{ id: "new:channel", label: "New channel", icon: "chat", does: { _tag: "NewChannel" } },
	go("issues", "Issues", "issues", AppRoute.print(AppRoute.MyIssues())),
	go("all-issues", "All issues", "issues", AppRoute.print(AppRoute.Issues())),
	...GO_TO.flatMap(({ section, label }) => {
		const shown = SECTIONS.find((each) => each.id === section)
		return shown === undefined || shown.icon === "home"
			? []
			: [go(section, label, shown.icon, shown.href)]
	}),
	go("settings", "Settings", "settings", AppRoute.print(AppRoute.Settings())),
]

/** Offered besides, first, on a record's page: an automation run on that record. */
const ON_RECORD: ShellCommand = {
	id: "run:automation",
	label: RUN_AUTOMATION.label,
	icon: "flow",
	does: { _tag: "RunAutomation" },
}

/** The commands whose words hold every word typed; all of them for none. */
export const commandsMatching = (query: string, onRecord = false): ReadonlyArray<ShellCommand> => {
	const words = query
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((word) => word !== "")
	return [...(onRecord ? [ON_RECORD] : []), ...SHELL_COMMANDS].filter((command) => {
		const label = command.label.toLowerCase()
		return words.every((word) => label.includes(word))
	})
}
