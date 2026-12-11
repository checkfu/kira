import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"

export const Status = Schema.Literals([
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
	"duplicate",
	"triage",
])
export type Status = typeof Status.Type

export const Priority = Schema.Literals(["urgent", "high", "medium", "low", "none"])
export type Priority = typeof Priority.Type

export const Title = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(256),
)
export type Title = typeof Title.Type

export const IssueTitle = Domain.Sealed(Title)
export type IssueTitle = typeof IssueTitle.Type

export const IssueDescription = Domain.Sealed(Schema.String)
export type IssueDescription = typeof IssueDescription.Type

/** Statuses of issues still to be done: everything but done, canceled and duplicate. */
export const OPEN: ReadonlyArray<Status> = ["triage", "backlog", "todo", "in_progress", "in_review"]
