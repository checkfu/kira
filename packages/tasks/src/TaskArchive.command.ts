import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Stamp } from "@kira/kit/Stamp"
import { TaskId } from "./Task.id.ts"
import { NotFound } from "@kira/kit/Refusal"

export class TaskArchived extends Domain.Event("TaskArchived", { stamp: Stamp }) {}

export class TaskRestored extends Domain.Event("TaskRestored", { stamp: Stamp }) {}

/** Put a task away. Its number is retired, never reused. Sent again, it changes nothing. */
export class TaskArchive extends Domain.Command("TaskArchive", {
	middleware: [Session, Membership],
	input: { taskId: TaskId },
	events: [TaskArchived],
	rejects: [NotFound],
}) {}

/** Bring an archived task back. Sent again, it changes nothing. */
export class TaskRestore extends Domain.Command("TaskRestore", {
	middleware: [Session, Membership],
	input: { taskId: TaskId },
	events: [TaskRestored],
	rejects: [NotFound],
}) {}
