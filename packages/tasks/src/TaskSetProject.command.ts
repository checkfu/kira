import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived, Changed, NotFound } from "@kira/kit/Refusal"
import { Stamp } from "@kira/kit/Stamp"
import { TaskId } from "./Task.id.ts"
import { ProjectId } from "@kira/core/Project/Project.id"

export class TaskProjectSet extends Domain.Event("TaskProjectSet", {
	from: Schema.NullOr(ProjectId),
	to: Schema.NullOr(ProjectId),
	stamp: Stamp,
}) {}

/** Put a task in a project, or take it out of one. */
export class TaskSetProject extends Domain.Command("TaskSetProject", {
	middleware: [Session, Membership],
	input: { taskId: TaskId, was: Schema.NullOr(ProjectId), project: Schema.NullOr(ProjectId) },
	events: [TaskProjectSet],
	rejects: [NotFound, Archived, Changed],
}) {}
