import type * as DateTime from "effect/DateTime"
import type { TaskArchived, TaskRestored } from "./TaskArchive.command.ts"
import type { TaskAssigned } from "./TaskAssign.command.ts"
import type { TaskCard } from "./TaskCard.ts"
import type { TaskDescribed } from "./TaskDescribe.command.ts"
import type { TaskFiled } from "./TaskFile.command.ts"
import type { TaskImported } from "./TaskImport.command.ts"
import type { TaskId } from "./Task.id.ts"
import type { TaskRenamed } from "./TaskRename.command.ts"
import type { TaskProjectSet } from "./TaskSetProject.command.ts"
import type { TaskPrioritySet } from "./TaskSetPriority.command.ts"
import type { TaskStatusSet } from "./TaskSetStatus.command.ts"

/** Every event that changes how a task shows in a list. */
export type TaskCardEvent =
	| TaskFiled
	| TaskImported
	| TaskRenamed
	| TaskDescribed
	| TaskStatusSet
	| TaskPrioritySet
	| TaskAssigned
	| TaskProjectSet
	| TaskArchived
	| TaskRestored

/**
 * A task's card after one of its events. The board view and the card
 * projection both fold with it, so a list reads the same wherever it comes
 * from. An event for a task with no card yet changes nothing.
 */
export const foldCard = (
	card: TaskCard | undefined,
	id: TaskId,
	event: TaskCardEvent,
	at: DateTime.Utc,
): TaskCard | undefined => {
	if (event._tag === "TaskFiled" || event._tag === "TaskImported") {
		// an imported task sorts by when it was first filed, where it came from
		const filedAt = event._tag === "TaskImported" ? event.at : at
		return {
			id,
			counter: event.counter,
			number: event.number,
			title: event.title,
			status: event.status,
			priority: event.priority,
			assignee: event.assignee,
			project: null,
			archived: false,
			filedAt,
			updatedAt: at,
		}
	}
	if (card === undefined) {
		return undefined
	}
	const edited = (change: Partial<TaskCard>): TaskCard => ({ ...card, ...change, updatedAt: at })
	switch (event._tag) {
		case "TaskRenamed":
			return edited({ title: event.to })
		case "TaskDescribed":
			return edited({})
		case "TaskStatusSet":
			return edited({ status: event.to })
		case "TaskPrioritySet":
			return edited({ priority: event.to })
		case "TaskAssigned":
			return edited({ assignee: event.to })
		case "TaskProjectSet":
			return edited({ project: event.to })
		case "TaskArchived":
			return edited({ archived: true })
		case "TaskRestored":
			return edited({ archived: false })
	}
}
