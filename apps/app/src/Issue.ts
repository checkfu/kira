import type { ActorName } from "@kira/core/Agent/Actor"
import type { Email } from "@kira/core/Email"
import type { IssueCard } from "@kira/issues/IssueCard"
import type { ActivityEntry } from "@kira/issues/IssueDetail.view"
import type { IssueDescription, Priority, Status, Title } from "@kira/issues/Issue.values"
import type { ProjectId } from "@kira/issues/Project.id"

export { issueKey } from "@kira/issues/IssueCard"
export { Priority, Status } from "@kira/issues/Issue.values"

/** Someone in the directory, with their name opened. */
export interface Person {
	readonly email: Email
	readonly name: string
}

/** Whoever appears in activity: a person (by email), or an agent (by id) as its person via it. */
export interface Actor extends ActorName {
	readonly email: string
}

export interface ActivityLine extends Omit<ActivityEntry, "from" | "to"> {
	readonly from: string | null
	readonly to: string | null
}

export interface Issue extends Omit<IssueCard, "title"> {
	readonly title: string
	readonly card: IssueCard
}

export interface DetailedIssue extends Issue {
	readonly description: string
	readonly described: IssueDescription
}

export const STATUSES: ReadonlyArray<Status> = [
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
	"duplicate",
	"triage",
]
export const statusLabel: Record<Status, string> = {
	triage: "Triage",
	backlog: "Backlog",
	todo: "Todo",
	in_progress: "In Progress",
	in_review: "In Review",
	done: "Done",
	canceled: "Canceled",
	duplicate: "Duplicate",
}

export const PRIORITIES: ReadonlyArray<Priority> = ["urgent", "high", "medium", "low", "none"]
export const priorityLabel: Record<Priority, string> = {
	urgent: "Urgent",
	high: "High",
	medium: "Medium",
	low: "Low",
	none: "No priority",
}

export interface IssueChange {
	readonly title?: Title
	readonly description?: string
	readonly status?: Status
	readonly priority?: Priority
	readonly assignee?: Email | null
	readonly project?: ProjectId | null
}
