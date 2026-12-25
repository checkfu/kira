import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { WorkspaceStatus } from "./domain/Workspace.ts"
import type { MenuEntry } from "./Menu.core.ts"
import type { workspaceListLabels } from "./locale/en/workspaceList.ts"

// Workspace List's core, on any host: the rows, how a person chose to see them (grouped by
// repository or by where each stands, the order, folding the agents that are only working, which
// facts a row shows, archiving finished ones after a while), the Display menu that sets it, and the
// arranging itself. The browser (./WorkspaceList.ts) and a phone (./native/WorkspaceList.ts) draw it.

export { WorkspaceStatus }

export const WorkspaceRow = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** what the agent is working on: "Dark mode for settings" */
	title: Schema.String,
	branch: Schema.String,
	/** a printed route */
	href: Schema.String,
	status: WorkspaceStatus,
	/** the sub-line's words, in place of the status's own: "Editing client.ts", "Run the migration?" */
	activity: Schema.optional(Schema.String),
	/** the agent did something the person hasn't read yet */
	unread: Schema.optional(Schema.Boolean),
	/** the person keeps it at the top of their list: a row says it only where it can be pinned: its own (the "pin" action offers to pin or let it go) */
	pinned: Schema.optional(Schema.Boolean),
	/** another row started it, and it is drawn a step in, right after that one */
	under: Schema.optional(Schema.Boolean),
	/** whose workspace it is, when it isn't yours: "Mei Tan" */
	owner: Schema.optional(Schema.String),
	additions: Schema.optional(Schema.Finite),
	deletions: Schema.optional(Schema.Finite),
	/** how long ago it last changed, already formatted: "13m" */
	age: Schema.optional(Schema.String),
})
export type WorkspaceRow = typeof WorkspaceRow.Type

export const WorkspaceGroup = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** "fieldwork/web" */
	name: Schema.String,
	workspaces: Schema.Array(WorkspaceRow),
	collapsed: Schema.optional(Schema.Boolean),
	/** the group can't start a workspace (an archive): no New row */
	readOnly: Schema.optional(Schema.Boolean),
	/** the group's own page, as a printed route: its name says so, and opens it */
	href: Schema.optional(Schema.String),
})
export type WorkspaceGroup = typeof WorkspaceGroup.Type

/** What a status says, and whether it asks for the person. */
export const statusWords: Record<WorkspaceStatus, string> = {
	setup: "Setting up",
	running: "Working",
	waiting: "Needs you",
	checks: "Checks running",
	failed: "Failed",
	conflicts: "Conflicts",
	ready: "Ready to merge",
	merged: "Merged",
	idle: "",
	stopped: "Stopped",
	queued: "Queued",
	rested: "Ready for you",
	done: "Finished",
}

/** How a row's mark and words are colored: plain, or one of the few things a color says. */
export type StatusTone = "plain" | "needs" | "bad" | "good" | "done" | "news"

/** Each status's tone: what waits on the person, what went wrong, what is theirs to read, what is good or over. */
export const statusTone: Record<WorkspaceStatus, StatusTone> = {
	setup: "plain",
	running: "plain",
	waiting: "needs",
	checks: "plain",
	failed: "bad",
	conflicts: "needs",
	ready: "good",
	merged: "done",
	idle: "plain",
	stopped: "plain",
	queued: "plain",
	rested: "news",
	done: "plain",
}

/** A status group's name: its words, or "Idle" for one with none. */
export const statusGroupName = (status: WorkspaceStatus): string =>
	statusWords[status] === "" ? "Idle" : statusWords[status]

/** A row's facts a person can hide. */
export const WorkspaceFact = /* @__PURE__ */ Schema.Literals([
	"activity",
	"branch",
	"change",
	"age",
	"owner",
])
export type WorkspaceFact = typeof WorkspaceFact.Type
export const WORKSPACE_FACTS: ReadonlyArray<WorkspaceFact> = WorkspaceFact.literals

export const WorkspaceDisplay = /* @__PURE__ */ Schema.Struct({
	/** one group per repository, per status, or one list */
	grouping: Schema.Literals(["repository", "status", "none"]),
	/** the latest activity first, the newest first, or by title */
	ordering: Schema.Literals(["activity", "created", "title"]),
	/** a group's working agents fold into one "3 agents working" line */
	foldWorking: Schema.Boolean,
	/** finished workspaces archive themselves after this many hours; null keeps them */
	archiveAfter: Schema.NullOr(Schema.Finite),
	/** the facts rows show */
	facts: Schema.Array(WorkspaceFact),
	/** whose workspaces show: the reader's own, or everyone's; absent where a list has only the reader's */
	whose: Schema.optional(Schema.Literals(["mine", "everyone"])),
})
export type WorkspaceDisplay = typeof WorkspaceDisplay.Type

export const defaultWorkspaceDisplay: WorkspaceDisplay = {
	grouping: "repository",
	ordering: "activity",
	foldWorking: false,
	archiveAfter: null,
	facts: WORKSPACE_FACTS,
}

/** The archive delays the Display menu offers, in hours: an hour, a day, three days, a week. */
export const ARCHIVE_AFTER = [1, 24, 72, 168] as const

/** What a row offers beside opening: marking it done, archiving it, picking it with others. */
export const WorkspaceAction = /* @__PURE__ */ Schema.Literals(["done", "archive", "select", "pin"])
export type WorkspaceAction = typeof WorkspaceAction.Type

export const WorkspaceListProps = /* @__PURE__ */ Schema.Struct({
	label: Schema.String,
	groups: Schema.Array(WorkspaceGroup),
	/** the open workspace's id */
	current: Schema.optional(Schema.String),
	/** the keys the app listens for to start a workspace, shown on the first New row: "N" */
	newShortcut: Schema.optional(Schema.String),
	/** what a row offers on hover or focus: "done" (a check) and "archive"; "select" puts Select first in a phone's long-press menu */
	can: Schema.optional(Schema.Array(WorkspaceAction)),
	/** the New row's words, where "New workspace" is not what it starts: "New session" */
	newRowLabel: Schema.optional(Schema.String),
	/** picking several to act on at once: the ids picked so far. While it's set, a row is a checkbox and a press picks it */
	selected: Schema.optional(Schema.Array(Schema.String)),
	/** @deprecated use `can: ["archive"]` */
	archivable: Schema.optional(Schema.Boolean),
	/** how the person chose to see the rows: folding working agents and the facts a row shows (the app arranges the groups with arrangeWorkspaces) */
	display: Schema.optional(WorkspaceDisplay),
	agentId: Schema.optional(Schema.String),
})
export type WorkspaceListProps = typeof WorkspaceListProps.Type

export const WorkspaceListEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** open a workspace: Alt+Up or Alt+Down asked for the one before or after */
	RequestedOpen: { workspace: Schema.String, href: Schema.String },
	RequestedArchive: { workspace: Schema.String },
	/** the person is finished with it */
	RequestedDone: { workspace: Schema.String },
	/** the person keeps it at the top (`pinned`), or lets it go back to its place */
	RequestedPin: { workspace: Schema.String, pinned: Schema.Boolean },
	/** start a workspace in a repository */
	RequestedNew: { group: Schema.String },
	RequestedToggleGroup: { group: Schema.String, collapsed: Schema.Boolean },
	/** pick or unpick a workspace; the first pick (Select, on a phone's long press) starts picking */
	RequestedPick: { workspace: Schema.String, picked: Schema.Boolean },
})

/** What a row offers, with the old `archivable` read as "archive". */
export const actionsOf = (
	props: Pick<WorkspaceListProps, "can" | "archivable">,
): ReadonlyArray<WorkspaceAction> => props.can ?? (props.archivable === true ? ["archive"] : [])

/** What a row needs to be arranged: the repository it belongs to and when it was last and first active. */
export interface Arrangeable extends WorkspaceRow {
	readonly repo: string
	readonly repoName: string
	/** ISO time of its latest activity */
	readonly activeAt: string
	/** ISO time it started; activeAt when missing */
	readonly createdAt?: string | undefined
	/** the person marked it done */
	readonly done?: boolean | undefined
}

const WORKING: ReadonlySet<WorkspaceStatus> = new Set(["setup", "running", "checks"])
/** The agent is busy and doesn't need the person. */
export const isWorking = (status: WorkspaceStatus): boolean => WORKING.has(status)

/** Status groups in the order a person deals with them: what waits on them first, finished last. */
export const STATUS_ORDER: ReadonlyArray<WorkspaceStatus> = [
	"waiting",
	"failed",
	"conflicts",
	"rested",
	"ready",
	"checks",
	"running",
	"setup",
	"queued",
	"idle",
	"done",
	"stopped",
	"merged",
]

const finished = (row: Pick<Arrangeable, "status" | "done">) =>
	row.done === true || row.status === "merged" || row.status === "stopped" || row.status === "done"

/** Finished workspaces (done, merged or stopped) left untouched longer than `hours`: the ones to archive now. */
export const dueToArchive = (
	rows: ReadonlyArray<Pick<Arrangeable, "id" | "status" | "done" | "activeAt">>,
	hours: number | null,
	now: string,
): ReadonlyArray<string> => {
	if (hours === null) {
		return []
	}
	const cutoff = Date.parse(now) - hours * 3_600_000
	return rows.flatMap((r) => (finished(r) && Date.parse(r.activeAt) <= cutoff ? [r.id] : []))
}

const compare =
	(ordering: WorkspaceDisplay["ordering"]) =>
	(a: Arrangeable, b: Arrangeable): number =>
		ordering === "title"
			? a.title.localeCompare(b.title)
			: ordering === "created"
				? Date.parse(b.createdAt ?? b.activeAt) - Date.parse(a.createdAt ?? a.activeAt)
				: Date.parse(b.activeAt) - Date.parse(a.activeAt)

const plain = ({
	repo: _r,
	repoName: _n,
	activeAt: _a,
	createdAt: _c,
	done: _d,
	...row
}: Arrangeable): WorkspaceRow => row

/**
 * The groups a list shows for a display: rows sorted, then one group per repository (in first-seen
 * order), per status (in STATUS_ORDER, each named by `statusName`), or one group named `allName`.
 * Group ids are the repository's id, `status:<status>`, or "all"; `collapsed` lists the folded ones.
 */
export const arrangeWorkspaces = (
	rows: ReadonlyArray<Arrangeable>,
	display: Pick<WorkspaceDisplay, "grouping" | "ordering">,
	o: {
		readonly statusName: (status: WorkspaceStatus) => string
		readonly allName: string
		readonly collapsed?: ReadonlySet<string> | undefined
	},
): ReadonlyArray<WorkspaceGroup> => {
	const sorted = [...rows].sort(compare(display.ordering))
	const folded = (id: string) => (o.collapsed?.has(id) === true ? { collapsed: true } : {})
	if (display.grouping === "none") {
		return [{ id: "all", name: o.allName, workspaces: sorted.map(plain), ...folded("all") }]
	}
	if (display.grouping === "status") {
		return STATUS_ORDER.flatMap((status) => {
			const these = sorted.filter((r) => r.status === status)
			const id = `status:${status}`
			return these.length === 0
				? []
				: [
						{
							id,
							name: o.statusName(status),
							readOnly: true,
							workspaces: these.map(plain),
							...folded(id),
						},
					]
		})
	}
	const repos = [...new Map(rows.map((r) => [r.repo, r.repoName])).entries()]
	return repos.map(([id, name]) => ({
		id,
		name,
		workspaces: sorted.filter((r) => r.repo === id).map(plain),
		...folded(id),
	}))
}

/** The rows shown, and how many were folded away. */
interface FoldedRows {
	readonly rows: ReadonlyArray<WorkspaceRow>
	readonly folded: number
}

/** A group's rows with its working agents folded away (the open one and unread ones stay), and how many folded. */
export const foldWorking = (
	rows: ReadonlyArray<WorkspaceRow>,
	current: string | undefined,
): FoldedRows => {
	const keep = (r: WorkspaceRow) => !isWorking(r.status) || r.id === current || r.unread === true
	const shown = rows.filter(keep)
	return { rows: shown, folded: rows.length - shown.length }
}

export type WorkspaceListKey = keyof typeof workspaceListLabels
type Say = (key: WorkspaceListKey, vars?: Readonly<Record<string, string>>) => string

const factKey = {
	activity: "workspaceList.factActivity",
	branch: "workspaceList.factBranch",
	change: "workspaceList.factChange",
	age: "workspaceList.factAge",
	owner: "workspaceList.factOwner",
} as const
const orderKey = {
	activity: "workspaceList.orderActivity",
	created: "workspaceList.orderCreated",
	title: "workspaceList.orderTitle",
} as const
const whoseKey = {
	mine: "workspaceList.whoseMine",
	everyone: "workspaceList.whoseEveryone",
} as const
const groupKey = {
	repository: "workspaceList.groupRepository",
	status: "workspaceList.groupStatus",
	none: "workspaceList.groupNone",
} as const

/** "1 hour", "1 day", "3 days", "1 week": an archive delay in the reader's words. */
export const archiveAfterWords = (hours: (typeof ARCHIVE_AFTER)[number], say: Say): string =>
	say(`workspaceList.after${hours}`)

const NEVER = "never"

/** The parts of a Display menu a list can offer: a list leaves out what it doesn't honor. */
export type DisplaySection =
	| "whose"
	| "grouping"
	| "ordering"
	| "foldWorking"
	| "archiveAfter"
	| "facts"
export const DISPLAY_SECTIONS: ReadonlyArray<DisplaySection> = [
	"whose",
	"grouping",
	"ordering",
	"foldWorking",
	"archiveAfter",
	"facts",
]

/** What a list's Grouping offers when it is not every way: the ways, and what it calls grouping by repository ("Project"). */
export interface GroupingOffers {
	readonly groupings?: ReadonlyArray<WorkspaceDisplay["grouping"]>
	readonly repositoryWord?: string
}

/**
 * The Display menu: whose workspaces show, grouping, ordering, folding working agents, archiving
 * finished ones, and the facts rows show; only the `sections` given. "Whose" shows only when the
 * display has one.
 */
export const displayEntries = (
	display: WorkspaceDisplay,
	say: Say,
	sections: ReadonlyArray<DisplaySection> = DISPLAY_SECTIONS,
	grouped: GroupingOffers = {},
): ReadonlyArray<MenuEntry> => {
	const offers = (section: DisplaySection) => sections.includes(section)
	const clusters: ReadonlyArray<ReadonlyArray<MenuEntry | false>> = [
		[
			offers("whose") &&
				display.whose !== undefined && {
					_tag: "Radio",
					group: "whose",
					label: say("workspaceList.whose"),
					value: display.whose,
					options: (["mine", "everyone"] as const).map((w) => ({
						value: w,
						label: say(whoseKey[w]),
					})),
				},
		],
		[
			offers("grouping") && {
				_tag: "Radio",
				group: "grouping",
				label: say("workspaceList.grouping"),
				value: display.grouping,
				options: (grouped.groupings ?? (["repository", "status", "none"] as const)).map((g) => ({
					value: g,
					label:
						g === "repository" && grouped.repositoryWord !== undefined
							? grouped.repositoryWord
							: say(groupKey[g]),
				})),
			},
			offers("ordering") && {
				_tag: "Radio",
				group: "ordering",
				label: say("workspaceList.ordering"),
				value: display.ordering,
				options: (["activity", "created", "title"] as const).map((g) => ({
					value: g,
					label: say(orderKey[g]),
				})),
			},
		],
		[
			offers("foldWorking") && {
				_tag: "Checkbox",
				value: "foldWorking",
				label: say("workspaceList.foldWorking"),
				checked: display.foldWorking,
			},
			offers("archiveAfter") && {
				_tag: "Submenu",
				value: "archiveAfter",
				label: say("workspaceList.archiveAfter"),
				entries: [
					{
						_tag: "Radio",
						group: "archiveAfter",
						label: say("workspaceList.archiveAfter"),
						value: display.archiveAfter === null ? NEVER : String(display.archiveAfter),
						options: [
							{ value: NEVER, label: say("workspaceList.never") },
							...ARCHIVE_AFTER.map((h) => ({ value: String(h), label: archiveAfterWords(h, say) })),
						],
					},
				],
			},
		],
		offers("facts")
			? [
					{ _tag: "Label", label: say("workspaceList.facts") },
					...WORKSPACE_FACTS.map((f) => ({
						_tag: "Checkbox" as const,
						value: `fact:${f}`,
						label: say(factKey[f]),
						checked: display.facts.includes(f),
					})),
				]
			: [],
	]
	const kept = clusters.flatMap((cluster) => {
		const entries = cluster.filter((entry): entry is MenuEntry => entry !== false)
		return entries.length > 0 ? [entries] : []
	})
	return kept.flatMap((cluster, i) =>
		i === 0 ? cluster : [{ _tag: "Separator" } as const, ...cluster],
	)
}

/** The display a Display menu pick asks for, or undefined when it changes nothing. */
export const displayPicked = (
	display: WorkspaceDisplay,
	pick:
		| { readonly _tag: "RequestedPickRadio"; readonly group: string; readonly value: string }
		| { readonly _tag: "RequestedToggle"; readonly value: string; readonly checked: boolean },
): WorkspaceDisplay | undefined => {
	if (pick._tag === "RequestedToggle") {
		if (pick.value === "foldWorking") {
			return pick.checked === display.foldWorking
				? undefined
				: { ...display, foldWorking: pick.checked }
		}
		const fact = WORKSPACE_FACTS.find((f) => `fact:${f}` === pick.value)
		if (fact === undefined || display.facts.includes(fact) === pick.checked) {
			return undefined
		}
		return {
			...display,
			facts: WORKSPACE_FACTS.filter((f) => (f === fact ? pick.checked : display.facts.includes(f))),
		}
	}
	switch (pick.group) {
		case "whose":
			return (pick.value === "mine" || pick.value === "everyone") &&
				display.whose !== undefined &&
				pick.value !== display.whose
				? { ...display, whose: pick.value }
				: undefined
		case "grouping":
			return pick.value === "repository" || pick.value === "status" || pick.value === "none"
				? pick.value === display.grouping
					? undefined
					: { ...display, grouping: pick.value }
				: undefined
		case "ordering":
			return pick.value === "activity" || pick.value === "created" || pick.value === "title"
				? pick.value === display.ordering
					? undefined
					: { ...display, ordering: pick.value }
				: undefined
		case "archiveAfter": {
			const hours =
				pick.value === NEVER
					? null
					: (ARCHIVE_AFTER.find((h) => String(h) === pick.value) ?? undefined)
			return hours === undefined || hours === display.archiveAfter
				? undefined
				: { ...display, archiveAfter: hours }
		}
		default:
			return undefined
	}
}
