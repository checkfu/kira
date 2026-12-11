import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived, Changed, NotFound } from "@kira/kit/Refusal"
import { Stamp } from "@kira/kit/Stamp"
import { Priority } from "./Task.values.ts"
import { TaskId } from "./Task.id.ts"

export class TaskPrioritySet extends Domain.Event("TaskPrioritySet", {
	from: Priority,
	to: Priority,
	stamp: Stamp,
}) {}

export class TaskSetPriority extends Domain.Command("TaskSetPriority", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: Priority, priority: Priority },
	events: [TaskPrioritySet],
	rejects: [NotFound, Archived, Changed],
}) {}
