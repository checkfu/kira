import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { CounterKey, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Session } from "@kira/core/Session.middleware"
import { Stamp } from "@kira/kit/Stamp"
import { TaskId } from "./Task.id.ts"
import { TaskDescription, TaskTitle, Priority, Status } from "./Task.values.ts"
import { TaskAlreadyFiled } from "./TaskRejections.ts"
import { TaskProjectSet } from "./TaskSetProject.command.ts"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectIsArchived, ProjectNotCreated } from "@kira/core/Project/ProjectRejections"

export class TaskFiled extends Domain.Event("TaskFiled", {
	counter: CounterKey,
	number: Schema.Int,
	title: TaskTitle,
	description: TaskDescription,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

/** File a task, in a project or none. It takes the next number from the workspace's counter. Sent again with the same id, it changes nothing. */
export class TaskFile extends Domain.Command("TaskFile", {
	middleware: [Session, Membership],
	input: {
		taskId: TaskId,
		title: TaskTitle,
		description: TaskDescription,
		status: Status,
		priority: Priority,
		assignee: Schema.NullOr(Email),
		project: Schema.NullOr(ProjectId),
	},
	events: [NumberTaken, TaskFiled, TaskProjectSet],
	reply: { number: Schema.Int },
	rejects: [TaskAlreadyFiled, NotActive, ProjectNotCreated, ProjectIsArchived],
}) {}
