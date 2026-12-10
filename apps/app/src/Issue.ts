import type { Email } from "@kira/domain/Email"
import type { IssueCard } from "@kira/domain/Issue/IssueCard"
import type { ActivityEntry } from "@kira/domain/Issue/IssueDetail.view"
import type { IssueDescription, Priority, Status, Title } from "@kira/domain/Issue/Issue.values"

export type { Person } from "@kira/domain/Member/Directory.view"
export { issueKey } from "@kira/domain/Issue/IssueCard"
export { Priority, Status } from "@kira/domain/Issue/Issue.values"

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
}
