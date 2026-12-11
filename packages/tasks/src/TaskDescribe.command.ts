import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { TaskDescription } from "./Task.values.ts"
import { TaskId } from "./Task.id.ts"
import { TaskNotFiled } from "./TaskRejections.ts"

export class TaskDescribed extends Domain.Event("TaskDescribed", {
	from: TaskDescription,
	to: TaskDescription,
	stamp: Stamp,
}) {}

export class TaskDescribe extends Domain.Command("TaskDescribe", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: TextReference, description: TaskDescription },
	events: [TaskDescribed],
	rejects: [TaskNotFiled, Archived, Changed],
}) {}
