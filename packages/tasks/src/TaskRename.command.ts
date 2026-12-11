import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { TaskTitle } from "./Task.values.ts"
import { TaskId } from "./Task.id.ts"
import { TaskNotFiled } from "./TaskRejections.ts"

export class TaskRenamed extends Domain.Event("TaskRenamed", {
	from: TaskTitle,
	to: TaskTitle,
	stamp: Stamp,
}) {}

export class TaskRename extends Domain.Command("TaskRename", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: TextReference, title: TaskTitle },
	events: [TaskRenamed],
	rejects: [TaskNotFiled, Archived, Changed],
}) {}
