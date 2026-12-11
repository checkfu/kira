import * as Schema from "effect/Schema"
import { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { keyOfTask } from "@kira/core/Workspace"
import type { TaskPrefix } from "@kira/core/Workspace"
import { TaskId } from "./Task.id.ts"
import { TaskDescription, TaskTitle, Priority, Status } from "./Task.values.ts"
import { ProjectId } from "@kira/core/Project/Project.id"

export const TaskCard = Schema.Struct({
	id: TaskId,
	counter: CounterKey,
	number: Schema.Int,
	title: TaskTitle,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	project: Schema.NullOr(ProjectId),
	archived: Schema.Boolean,
	filedAt: Schema.DateTimeUtc,
	updatedAt: Schema.DateTimeUtc,
})
export type TaskCard = typeof TaskCard.Type

/** A card as a list shows it: with its title opened. */
export const TaskListed = Schema.Struct({ ...TaskCard.fields, titleText: Schema.String })
export type TaskListed = typeof TaskListed.Type

/** A card as a search answers it: with its project's name too, null in no project. */
export const TaskFound = Schema.Struct({
	...TaskListed.fields,
	projectTitle: Schema.NullOr(Schema.String),
})
export type TaskFound = typeof TaskFound.Type

export const TaskDetails = Schema.Struct({ ...TaskCard.fields, description: TaskDescription })
export type TaskDetails = typeof TaskDetails.Type

/** How people name a task: the workspace's prefix and the number, such as KIR-12. */
export const taskKey = (prefix: TaskPrefix, task: Pick<TaskCard, "number">) =>
	keyOfTask(prefix, task.number)
