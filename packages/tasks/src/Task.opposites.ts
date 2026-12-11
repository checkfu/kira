import { undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { TaskId } from "./Task.id.ts"
import { TaskArchive, TaskRestore } from "./TaskArchive.command.ts"
import type { TaskArchived, TaskRestored } from "./TaskArchive.command.ts"
import { TaskAssign } from "./TaskAssign.command.ts"
import type { TaskAssigned } from "./TaskAssign.command.ts"
import { TaskDescribe } from "./TaskDescribe.command.ts"
import type { TaskDescribed } from "./TaskDescribe.command.ts"
import type { TaskFiled } from "./TaskFile.command.ts"
import type { TaskImported } from "./TaskImport.command.ts"
import { TaskRename } from "./TaskRename.command.ts"
import type { TaskRenamed } from "./TaskRename.command.ts"
import { TaskSetPriority } from "./TaskSetPriority.command.ts"
import type { TaskPrioritySet } from "./TaskSetPriority.command.ts"
import { TaskSetStatus } from "./TaskSetStatus.command.ts"
import type { TaskStatusSet } from "./TaskSetStatus.command.ts"
import { TaskSetProject } from "./TaskSetProject.command.ts"
import type { TaskProjectSet } from "./TaskSetProject.command.ts"

/** Each task event and what undoes it. A value goes back by the same command, from what it became to what was there. */
export const TaskOpposites = {
	TaskFiled: undoneBy((_: TaskFiled, task) => new TaskArchive({ taskId: TaskId.make(task) })),
	TaskImported: undoneBy((_: TaskImported, task) => new TaskArchive({ taskId: TaskId.make(task) })),
	TaskArchived: undoneBy((_: TaskArchived, task) => new TaskRestore({ taskId: TaskId.make(task) })),
	TaskRestored: undoneBy((_: TaskRestored, task) => new TaskArchive({ taskId: TaskId.make(task) })),
	TaskRenamed: undoneBy(
		(event: TaskRenamed, task) =>
			new TaskRename({ taskId: TaskId.make(task), was: event.to.box, title: event.from }),
	),
	TaskDescribed: undoneBy(
		(event: TaskDescribed, task) =>
			new TaskDescribe({
				taskId: TaskId.make(task),
				was: event.to.box,
				description: event.from,
			}),
	),
	TaskStatusSet: undoneBy(
		(event: TaskStatusSet, task) =>
			new TaskSetStatus({ taskId: TaskId.make(task), was: event.to, status: event.from }),
	),
	TaskPrioritySet: undoneBy(
		(event: TaskPrioritySet, task) =>
			new TaskSetPriority({ taskId: TaskId.make(task), was: event.to, priority: event.from }),
	),
	TaskAssigned: undoneBy(
		(event: TaskAssigned, task) =>
			new TaskAssign({ taskId: TaskId.make(task), was: event.to, assignee: event.from }),
	),
	TaskProjectSet: undoneBy(
		(event: TaskProjectSet, task) =>
			new TaskSetProject({ taskId: TaskId.make(task), was: event.to, project: event.from }),
	),
} satisfies Opposites<
	| TaskFiled
	| TaskImported
	| TaskArchived
	| TaskRestored
	| TaskRenamed
	| TaskDescribed
	| TaskStatusSet
	| TaskPrioritySet
	| TaskAssigned
	| TaskProjectSet
>
