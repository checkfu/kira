import { Effect, Schema } from "effect"

// What an issue list can be grouped by: one table, read by the server that pages a list in group
// order (Issues.ts), the saved views that keep a grouping (Views.ts) and the page that offers it
// (apps/app ListDisplay.ts). A grouping added here is offered, kept and paged by name; the server's
// keys for it are the one thing the type makes it write beside this (Issues.ts GROUP_KEYS).

/** The groupings, in the order they are offered. */
export const ISSUE_GROUP_KEYS = [
	"status",
	"project",
	"assignee",
	"priority",
	"labels",
	"delegate",
	"due",
	"estimate",
	"milestone",
	"cycle",
	"created",
] as const

/** What a list's issues are kept together by, the groups in order. */
export const IssueGroup = Schema.Literals(ISSUE_GROUP_KEYS)
export type IssueGroup = typeof IssueGroup.Type

/** What a view may group by: one of those, or none. */
export const ViewGrouping = Schema.Literals(["none", ...ISSUE_GROUP_KEYS])
export type ViewGrouping = typeof ViewGrouping.Type

/** What each grouping is called where it is offered: one for each, or this does not type. */
export const ISSUE_GROUP_LABELS = {
	status: "Status",
	project: "Project",
	assignee: "Assignee",
	priority: "Priority",
	labels: "Labels",
	delegate: "Bot",
	due: "Due date",
	estimate: "Estimate",
	milestone: "Milestone",
	cycle: "Cycle",
	created: "Created",
} as const satisfies Readonly<Record<IssueGroup, string>>

/**
 * A view's grouping as it is read: one added since the reader's version reads as the list's own
 * (null), so a newer grouping never leaves a page, or the server after a rollback, unable to read
 * the view or the list of views it is in.
 */
export const ViewGroupingRead = Schema.NullOr(ViewGrouping).pipe(
	Schema.catchDecoding(() => Effect.succeedSome(null)),
)
