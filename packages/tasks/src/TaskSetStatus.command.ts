import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived, Changed, NotFound } from "@kira/kit/Refusal"
import { Stamp } from "@kira/kit/Stamp"
import { Status } from "./Task.values.ts"
import { TaskId } from "./Task.id.ts"

export class TaskStatusSet extends Domain.Event("TaskStatusSet", {
	from: Status,
	to: Status,
	stamp: Stamp,
}) {}

export class TaskSetStatus extends Domain.Command("TaskSetStatus", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: Status, status: Status },
	events: [TaskStatusSet],
	rejects: [NotFound, Archived, Changed],
}) {}
