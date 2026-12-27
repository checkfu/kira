import { NEW_ISSUE_KEY } from "./issue/Keys.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { RUN_AUTOMATION } from "./AutomationsOnAsked.ts"
import type { OnRecord } from "./AutomationsOnAsked.ts"
import { START_SESSION } from "./Issue.ts"
import { BOT_ACTS, CODE_ACTS } from "./PageActs.ts"
import type { PageAct } from "./PageActs.ts"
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
type ShellDoes =
	| { readonly _tag: "Go"; readonly href: string }
	/** opens the New issue C opens on the page (NewIssueAsked) */
	| { readonly _tag: "NewIssue" }
	| { readonly _tag: "NewDoc" }
	| { readonly _tag: "NewDesign" }
	| { readonly _tag: "NewWhiteboard" }
	| { readonly _tag: "NewChannel" }
	/** opens the automations of the record the page is of (AutomationsOnAsked) */
	| { readonly _tag: "RunAutomation" }
	/** opens the open issue's menu of ways to link another (RelationAsked) */
	| { readonly _tag: "Relation" }
	/** goes to Code's start, for the open issue */
	| { readonly _tag: "StartSession" }
	/** does one of the open section's own acts (PageActs) */
	| { readonly _tag: "Act"; readonly act: PageAct }

export interface ShellCommand {
	readonly id: string
	readonly label: string
	readonly icon: FrameIconName
	/** the key that does the same outside Search, shown at the row's end */
	readonly key?: string
	/** the shortcut the key is, when a person can change it (OwnKeys.ts) */
	readonly keyId?: string | undefined
	readonly does: ShellDoes
}

/** The rail's sections Search goes to, each by the rail's own address, in the rail's order. */
const GO_TO: ReadonlyArray<{ readonly section: Section; readonly label: string }> = [
	{ section: "inbox", label: "Inbox" },
	{ section: "docs", label: "Docs" },
	{ section: "designs", label: "Designs" },
	{ section: "whiteboards", label: "Whiteboards" },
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
const SHELL_COMMANDS: ReadonlyArray<ShellCommand> = [
	{
		id: "new:issue",
		label: "New issue",
		icon: "issues",
		key: NEW_ISSUE_KEY.key,
		keyId: NEW_ISSUE_KEY.id,
		does: { _tag: "NewIssue" },
	},
	{ id: "new:doc", label: "New doc", icon: "doc", does: { _tag: "NewDoc" } },
	{ id: "new:design", label: "New design", icon: "palette", does: { _tag: "NewDesign" } },
	{
		id: "new:whiteboard",
		label: "New whiteboard",
		icon: "shapes",
		does: { _tag: "NewWhiteboard" },
	},
	{ id: "new:channel", label: "New channel", icon: "chat", does: { _tag: "NewChannel" } },
	{
		id: "new:session",
		label: "New coding session",
		icon: "branch",
		does: { _tag: "Go", href: AppRoute.Code.href() },
	},
	go("issues", "Issues", "issues", AppRoute.MyIssues.href()),
	go("all-issues", "All issues", "issues", AppRoute.Issues.href()),
	...GO_TO.flatMap(({ section, label }) => {
		const shown = SECTIONS.find((each) => each.id === section)
		return shown === undefined || shown.icon === "home"
			? []
			: [go(section, label, shown.icon, shown.href)]
	}),
	go("usage", "Usage", "chart", AppRoute.Usage.href()),
	go("settings", "Settings", "settings", AppRoute.Settings.href()),
]

/**
 * Found by its words, and not in the list shown before any are typed: a workspace that plans in no
 * cycles is not shown them, and one that does has them in its sidebar.
 */
const CYCLES = go("cycles", "Cycles", "refresh", AppRoute.Cycles.href())

/** Offered besides, first, on a record's page: an automation run on that record. */
const ON_RECORD: ShellCommand = {
	id: "run:automation",
	label: RUN_AUTOMATION.label,
	icon: "flow",
	does: { _tag: "RunAutomation" },
}

/** Offered besides, on an issue's page: work on it, and a link to another issue or a project. */
const ON_ISSUE: ReadonlyArray<ShellCommand> = [
	{
		id: "issue:session",
		label: START_SESSION.label,
		icon: "terminal",
		does: { _tag: "StartSession" },
	},
	{ id: "issue:relation", label: "Add relation…", icon: "link", does: { _tag: "Relation" } },
]

/** The section with acts of its own that is open, and whether a session or a bot is open in it. */
export type ActsHere =
	| { readonly section: "Code"; readonly open: "mine" | "team" | null }
	| { readonly section: "Bots"; readonly open: "chat" | "bot" | null }

/** The open section's acts, first: those on what is open only where something is. */
const actsOf = (here: ActsHere | null): ReadonlyArray<ShellCommand> => {
	if (here === null) {
		return []
	}
	const acts =
		here.section === "Code"
			? CODE_ACTS.map((row) => ({ ...row, act: { _tag: "Code", act: row.id } as const }))
			: BOT_ACTS.map((row) => ({ ...row, act: { _tag: "Bots", act: row.id } as const }))
	return acts.flatMap(({ act, keys, shortcut, offered, onOpen }) =>
		offered === undefined ||
		(onOpen && here.open === null) ||
		(here.open === "team" &&
			(act.act === "stop" || act.act === "reviewed" || act.act === "archive")) ||
		(act.act === "stop" && here.open === "bot")
			? []
			: [
					{
						id: `act:${act.act}`,
						label: offered.label,
						icon: offered.icon,
						// one press is shown as its key; Escape twice is in the keys sheet
						...(keys.length === 1 ? { key: keys.join(""), keyId: shortcut } : {}),
						does: { _tag: "Act", act } as const,
					},
				],
	)
}

/** The commands whose words hold every word typed; all of them for none. */
export const commandsMatching = (
	query: string,
	record: OnRecord | null = null,
	here: ActsHere | null = null,
): ReadonlyArray<ShellCommand> => {
	const words = query
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((word) => word !== "")
	return [
		...(record === null ? [] : [ON_RECORD]),
		...(record?.on === "issue" ? ON_ISSUE : []),
		...actsOf(here),
		...SHELL_COMMANDS,
		...(words.length === 0 ? [] : [CYCLES]),
	].filter((command) => {
		const label = command.label.toLowerCase()
		return words.every((word) => label.includes(word))
	})
}
