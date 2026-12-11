import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Stamp } from "@kira/kit/Stamp"
import { TaskId } from "./Task.id.ts"
import { Archived, Changed, NotFound } from "@kira/kit/Refusal"

export class TaskArchived extends Domain.Event("TaskArchived", { stamp: Stamp }) {}

export class TaskRestored extends Domain.Event("TaskRestored", { stamp: Stamp }) {}

/**
 * A version of the task's stream: the command writes nothing if the task
 * changed after it (UnlessChangedSinceGuards). Left out, it is not held to one.
 */
const unlessChangedSince = Schema.optionalKey(Schema.Int)

/** Put a task away. Its number is retired, never reused. Sent again, it changes nothing. */
export class TaskArchive extends Domain.Command("TaskArchive", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, unlessChangedSince },
	events: [TaskArchived],
	rejects: [NotFound, Archived, Changed],
}) {}

/** Bring an archived task back. Sent again, it changes nothing. */
export class TaskRestore extends Domain.Command("TaskRestore", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, unlessChangedSince },
	events: [TaskRestored],
	rejects: [NotFound, Archived, Changed],
}) {}
