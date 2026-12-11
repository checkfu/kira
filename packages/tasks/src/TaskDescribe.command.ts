import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived, Changed, NotFound } from "@kira/kit/Refusal"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { TaskDescription } from "./Task.values.ts"
import { TaskId } from "./Task.id.ts"

export class TaskDescribed extends Domain.Event("TaskDescribed", {
	from: TaskDescription,
	to: TaskDescription,
	stamp: Stamp,
}) {}

export class TaskDescribe extends Domain.Command("TaskDescribe", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: TextReference, description: TaskDescription },
	events: [TaskDescribed],
	rejects: [NotFound, Archived, Changed],
}) {}
