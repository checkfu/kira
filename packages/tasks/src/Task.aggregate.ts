import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { TaskArchive, TaskArchived, TaskRestore, TaskRestored } from "./TaskArchive.command.ts"
import { TaskAssigned } from "./TaskAssign.command.ts"
import { TaskDescribe, TaskDescribed } from "./TaskDescribe.command.ts"
import { TaskFiled } from "./TaskFile.command.ts"
import { TaskImported } from "./TaskImport.command.ts"
import { TaskId } from "./Task.id.ts"
import { Priority, Status } from "./Task.values.ts"
import { TaskNotFiled } from "./TaskRejections.ts"
import { TaskRename, TaskRenamed } from "./TaskRename.command.ts"
import { TaskPrioritySet, TaskSetPriority } from "./TaskSetPriority.command.ts"
import { TaskSetStatus, TaskStatusSet } from "./TaskSetStatus.command.ts"
import { TaskProjectSet } from "./TaskSetProject.command.ts"
import { ProjectId } from "@kira/core/Project/Project.id"

const TaskFields = {
	counter: CounterKey,
	number: Schema.Int,
	title: TextReference,
	description: TextReference,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	/** The project the task is part of. Missing on tasks filed before projects existed: read it as none. */
	project: Schema.optionalKey(Schema.NullOr(ProjectId)),
}

const Live = Schema.TaggedStruct("Live", TaskFields)
type Live = typeof Live.Type

export const TaskState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Live,
	Schema.TaggedStruct("Archived", TaskFields),
])
export type TaskState = typeof TaskState.Type

/** The task, if a member's edit may change it: it is filed and not archived. */
const liveOr = (task: TaskState): Live | TaskNotFiled | Archived =>
	task._tag === "Live" ? task : task._tag === "Absent" ? new TaskNotFiled() : new Archived()

const edited = (task: TaskState, change: Partial<Live>): TaskState =>
	task._tag === "Live" ? { ...task, ...change } : task

export class Task extends Domain.Aggregate("Task", {
	id: TaskId,
	state: TaskState,
	initial: { _tag: "Absent" },
	invariants: {
		ATaskHasANumber: (task) => task._tag === "Absent" || task.number >= 1,
	},
	transitions: {
		NothingIsLost: ({ before, after }) => before._tag === "Absent" || after._tag !== "Absent",
		FollowsLifecycle: ({ before, after, command }) =>
			before._tag === after._tag ||
			before._tag === "Absent" ||
			(command._tag === "TaskArchive" && after._tag === "Archived") ||
			(command._tag === "TaskRestore" && after._tag === "Live"),
		ArchivedIsFrozen: ({ before, command, events }) =>
			before._tag !== "Archived" || events.length === 0 || command._tag === "TaskRestore",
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
		TaskRename: Effect.fn(function* (task, command) {
			const live = liveOr(task)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.title !== command.was) {
				return yield* new Changed({ found: live.title })
			}
			const stamp = yield* CurrentStamp
			return live.title === command.title.box
				? []
				: [
						new TaskRenamed({
							from: { subject: command.taskId, box: live.title },
							to: command.title,
							stamp,
						}),
					]
		}),
		TaskDescribe: Effect.fn(function* (task, command) {
			const live = liveOr(task)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.description !== command.was) {
				return yield* new Changed({ found: live.description })
			}
			const stamp = yield* CurrentStamp
			return live.description === command.description.box
				? []
				: [
						new TaskDescribed({
							from: { subject: command.taskId, box: live.description },
							to: command.description,
							stamp,
						}),
					]
		}),
		TaskSetStatus: Effect.fn(function* (task, command) {
			const live = liveOr(task)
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
			const live = liveOr(task)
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
		TaskArchive: Effect.fn(function* (task) {
			if (task._tag === "Absent") {
				return yield* new TaskNotFiled()
			}
			const stamp = yield* CurrentStamp
			return task._tag === "Archived" ? [] : [new TaskArchived({ stamp })]
		}),
		TaskRestore: Effect.fn(function* (task) {
			if (task._tag === "Absent") {
				return yield* new TaskNotFiled()
			}
			const stamp = yield* CurrentStamp
			return task._tag === "Live" ? [] : [new TaskRestored({ stamp })]
		}),
	},
	evolve: {
		TaskFiled: (_, event) => ({
			_tag: "Live" as const,
			counter: event.counter,
			number: event.number,
			title: event.title.box,
			description: event.description.box,
			status: event.status,
			priority: event.priority,
			assignee: event.assignee,
			project: null,
		}),
		TaskImported: (_, event) => ({
			_tag: "Live" as const,
			counter: event.counter,
			number: event.number,
			title: event.title.box,
			description: event.description.box,
			status: event.status,
			priority: event.priority,
			assignee: event.assignee,
			project: null,
		}),
		TaskRenamed: (task, event) => edited(task, { title: event.to.box }),
		TaskDescribed: (task, event) => edited(task, { description: event.to.box }),
		TaskStatusSet: (task, event) => edited(task, { status: event.to }),
		TaskPrioritySet: (task, event) => edited(task, { priority: event.to }),
		TaskAssigned: (task, event) => edited(task, { assignee: event.to }),
		TaskProjectSet: (task, event) => edited(task, { project: event.to }),
		TaskArchived: (task) => (task._tag === "Live" ? { ...task, _tag: "Archived" as const } : task),
		TaskRestored: (task) => (task._tag === "Archived" ? { ...task, _tag: "Live" as const } : task),
	},
}) {}
