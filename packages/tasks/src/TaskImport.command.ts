import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { CounterKey, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Session } from "@kira/core/Session.middleware"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectIsArchived, ProjectNotCreated } from "@kira/core/Project/ProjectRejections"
import { Stamp } from "@kira/kit/Stamp"
import { TaskId } from "./Task.id.ts"
import { Priority, Status, TaskDescription, TaskTitle } from "./Task.values.ts"
import { TaskAlreadyFiled } from "./TaskRejections.ts"
import { TaskProjectSet } from "./TaskSetProject.command.ts"

/** Where an imported task came from: another Kira's export, for now. */
export const TaskSource = Schema.Literals(["kira"])
export type TaskSource = typeof TaskSource.Type

/**
 * A task brought in by an import (spec §5 Import, §8 Tasks): a filed task's
 * fields, plus where it came from, who wrote it and when. Lists sort by the
 * original time.
 */
export class TaskImported extends Domain.Event("TaskImported", {
	counter: CounterKey,
	number: Schema.Int,
	title: TaskTitle,
	description: TaskDescription,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	source: TaskSource,
	author: Email,
	at: Schema.DateTimeUtc,
	stamp: Stamp,
}) {}

/**
 * Bring a task in from an import. Like filing, it takes the next number, so an
 * import in the original order keeps the numbers. Sent again with the same id,
 * it changes nothing.
 */
export class TaskImport extends Domain.Command("TaskImport", {
	middleware: [Session, Membership],
	input: {
		taskId: TaskId,
		title: TaskTitle,
		description: TaskDescription,
		status: Status,
		priority: Priority,
		assignee: Schema.NullOr(Email),
		project: Schema.NullOr(ProjectId),
		source: TaskSource,
		author: Email,
		at: Schema.DateTimeUtc,
	},
	events: [NumberTaken, TaskImported, TaskProjectSet],
	reply: { number: Schema.Int },
	rejects: [TaskAlreadyFiled, NotActive, ProjectNotCreated, ProjectIsArchived],
}) {}
