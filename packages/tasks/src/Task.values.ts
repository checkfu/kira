import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Priority, Title } from "@kira/core/Values"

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

export const TaskTitle = Domain.Sealed(Title)
export type TaskTitle = typeof TaskTitle.Type

export const TaskDescription = Domain.Sealed(Schema.String)
export type TaskDescription = typeof TaskDescription.Type

/** Statuses of tasks still to be done: everything but done, canceled and duplicate. */
export const OPEN: ReadonlyArray<Status> = ["triage", "backlog", "todo", "in_progress", "in_review"]

export { Priority, Title }
