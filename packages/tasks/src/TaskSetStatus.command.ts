import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { Status } from "./Task.values.ts"
import { TaskId } from "./Task.id.ts"
import { TaskNotFiled } from "./TaskRejections.ts"

export class TaskStatusSet extends Domain.Event("TaskStatusSet", {
	from: Status,
	to: Status,
	stamp: Stamp,
}) {}

export class TaskSetStatus extends Domain.Command("TaskSetStatus", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: Status, status: Status },
	events: [TaskStatusSet],
	rejects: [TaskNotFiled, Archived, Changed],
}) {}
