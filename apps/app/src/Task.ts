import type { ActorName } from "@kira/core/Agent/Actor"
import type { Email } from "@kira/core/Email"
import type { TaskCard } from "@kira/tasks/TaskCard"
import type { ActivityEntry } from "@kira/tasks/TaskDetail.view"
import type { TaskDescription, Priority, Status, Title } from "@kira/tasks/Task.values"
import type { ProjectId } from "@kira/core/Project/Project.id"

export { taskKey } from "@kira/tasks/TaskCard"
export { Priority, Status } from "@kira/tasks/Task.values"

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

export interface Task extends Omit<TaskCard, "title"> {
	readonly title: string
	readonly card: TaskCard
}

export interface DetailedTask extends Task {
	readonly description: string
	readonly described: TaskDescription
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

export interface TaskChange {
	readonly title?: Title
	readonly description?: string
	readonly status?: Status
	readonly priority?: Priority
	readonly assignee?: Email | null
	readonly project?: ProjectId | null
}
