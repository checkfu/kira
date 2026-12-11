import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Changed } from "@kira/kit/Refusal"
import * as Record from "@kira/kit/Record"
import { CurrentStamp } from "@kira/kit/Stamp"
import { TaskArchive, TaskArchived, TaskRestore, TaskRestored } from "./TaskArchive.command.ts"
import { TaskAssigned } from "./TaskAssign.command.ts"
import { TaskDescribe, TaskDescribed } from "./TaskDescribe.command.ts"
import { TaskFiled } from "./TaskFile.command.ts"
import { TaskImported } from "./TaskImport.command.ts"
import { TaskId } from "./Task.id.ts"
import { Priority, Status } from "./Task.values.ts"
import { TaskRename, TaskRenamed } from "./TaskRename.command.ts"
import { TaskPrioritySet, TaskSetPriority } from "./TaskSetPriority.command.ts"
import { TaskSetStatus, TaskStatusSet } from "./TaskSetStatus.command.ts"
import { TaskProjectSet } from "./TaskSetProject.command.ts"
import { ProjectId } from "@kira/core/Project/Project.id"

const TaskFields = {
	...Record.common("Task"),
	counter: CounterKey,
	number: Schema.Int,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	/** The project the task is part of. Missing on tasks filed before projects existed: read it as none. */
	project: Schema.optionalKey(Schema.NullOr(ProjectId)),
}

export const TaskState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Schema.TaggedStruct("Live", TaskFields),
	Schema.TaggedStruct("Archived", TaskFields),
])
export type TaskState = typeof TaskState.Type

/** The commands that move a task between stages. Tasks cannot be purged yet. */
const lifecycle: Record.Lifecycle = { archive: "TaskArchive", restore: "TaskRestore" }

export class Task extends Domain.Aggregate("Task", {
	id: TaskId,
	state: TaskState,
	initial: { _tag: "Absent" },
	invariants: {
		TopsHaveNoHome: Record.topsHaveNoHome,
		ATaskHasANumber: (task) => task._tag === "Absent" || task.number >= 1,
	},
	transitions: {
		NothingIsLost: Record.nothingIsLost,
		TypeNeverChanges: Record.typeNeverChanges,
		FollowsLifecycle: (step) => Record.followsLifecycle(step, lifecycle),
		ArchivedIsFrozen: (step) => Record.archivedIsFrozen(step, lifecycle),
		UnlessChangedSinceGuards: Record.unlessChangedSinceGuards,
		FromIsWhatWasThere: ({ before, events }) =>
			before._tag !== "Live" ||
			events.every(
				(event) =>
					(event._tag !== "TaskRenamed" || event.from.box === before.title) &&
					(event._tag !== "TaskDescribed" || event.from.box === before.description) &&
					(event._tag !== "TaskStatusSet" || event.from === before.status) &&
					(event._tag !== "TaskPrioritySet" || event.from === before.priority) &&
					(event._tag !== "TaskAssigned" || event.from === before.assignee) &&
					(event._tag !== "TaskProjectSet" || event.from === (before.project ?? null)),
			),
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			before._tag !== "Live" ||
			((command._tag !== "TaskRename" || before.title === command.was) &&
				(command._tag !== "TaskDescribe" || before.description === command.was) &&
				(command._tag !== "TaskSetStatus" || before.status === command.was) &&
				(command._tag !== "TaskSetPriority" || before.priority === command.was)),
		TheNumberNeverChanges: ({ before, after }) =>
			before._tag === "Absent" ||
			after._tag === "Absent" ||
			(after.number === before.number && after.counter === before.counter),
	},
	commands: [TaskRename, TaskDescribe, TaskSetStatus, TaskSetPriority, TaskArchive, TaskRestore],
	events: [TaskFiled, TaskImported, TaskAssigned, TaskProjectSet],
	keyOf: (command) => command.taskId,
	decide: {
		TaskRename: (task, command) =>
			Record.rename(
				task,
				command.was,
				command.title.box,
				(from, stamp) =>
					new TaskRenamed({
						from: { subject: command.taskId, box: from },
						to: command.title,
						stamp,
					}),
			),
		TaskDescribe: (task, command) =>
			Record.describe(
				task,
				command.was,
				command.description.box,
				(from, stamp) =>
					new TaskDescribed({
						from: { subject: command.taskId, box: from },
						to: command.description,
						stamp,
					}),
			),
		TaskSetStatus: Effect.fn(function* (task, command) {
			const live = Record.liveOr(task)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.status !== command.was) {
				return yield* new Changed({ found: live.status })
			}
			const stamp = yield* CurrentStamp
			return live.status === command.status
				? []
				: [new TaskStatusSet({ from: live.status, to: command.status, stamp })]
		}),
		TaskSetPriority: Effect.fn(function* (task, command) {
			const live = Record.liveOr(task)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.priority !== command.was) {
				return yield* new Changed({ found: live.priority })
			}
			const stamp = yield* CurrentStamp
			return live.priority === command.priority
				? []
				: [new TaskPrioritySet({ from: live.priority, to: command.priority, stamp })]
		}),
		TaskArchive: (task, command, { version }) =>
			Record.archive(
				task,
				command.unlessChangedSince,
				version,
				(stamp) => new TaskArchived({ stamp }),
			),
		TaskRestore: (task, command, { version }) =>
			Record.restore(
				task,
				command.unlessChangedSince,
				version,
				(stamp) => new TaskRestored({ stamp }),
			),
	},
	evolve: {
		TaskFiled: (_, event, at) =>
			Record.created(
				"Task",
				{
					counter: event.counter,
					number: event.number,
					title: event.title.box,
					description: event.description.box,
					status: event.status,
					priority: event.priority,
					assignee: event.assignee,
					project: null,
				},
				at,
			),
		TaskImported: (_, event, at) =>
			Record.created(
				"Task",
				{
					counter: event.counter,
					number: event.number,
					title: event.title.box,
					description: event.description.box,
					status: event.status,
					priority: event.priority,
					assignee: event.assignee,
					project: null,
				},
				at,
			),
		TaskRenamed: (task, event, at) => Record.edited(task, { title: event.to.box }, at),
		TaskDescribed: (task, event, at) => Record.edited(task, { description: event.to.box }, at),
		TaskStatusSet: (task, event, at) => Record.edited(task, { status: event.to }, at),
		TaskPrioritySet: (task, event, at) => Record.edited(task, { priority: event.to }, at),
		TaskAssigned: (task, event, at) => Record.edited(task, { assignee: event.to }, at),
		TaskProjectSet: (task, event, at) => Record.edited(task, { project: event.to }, at),
		TaskArchived: (task, _, at) => Record.archived(task, at),
		TaskRestored: (task, _, at) => Record.restored(task, at),
	},
}) {}
