import type { Part } from "@kira/core/Part"
import { Task } from "./Task.aggregate.ts"
import { TaskOpposites } from "./Task.opposites.ts"
import { TaskAssignment } from "./TaskAssignment.decision.ts"
import { TaskCards, TaskCardsLive, TaskCardStoreInMemory } from "./TaskCards.projection.ts"
import { TaskDetail, TaskDetailLive } from "./TaskDetail.view.ts"
import { TaskFiling } from "./TaskFiling.decision.ts"
import { TaskImporting } from "./TaskImporting.decision.ts"
import { TaskProjecting } from "./TaskProjecting.decision.ts"
import { TaskProjectSearch, TaskProjectSearchLive } from "./TaskProjectSearch.query.ts"
import { TaskPulse, TaskPulseLive } from "./TaskPulse.view.ts"
import { TaskCounts, TaskCountsLive, TaskSearch, TaskSearchLive } from "./TaskSearch.query.ts"

/** Tasks: numbered work, filed, assigned and put in projects. */
export const TasksApp = {
	name: "Tasks",
	aggregates: [Task],
	opposites: TaskOpposites,
	decisions: [TaskFiling, TaskImporting, TaskAssignment, TaskProjecting],
	views: [TaskPulse, TaskDetail],
	projections: [TaskCards],
	queries: [TaskSearch, TaskCounts, TaskProjectSearch],
	commands: [
		"TaskFile",
		"TaskImport",
		"TaskRename",
		"TaskDescribe",
		"TaskSetStatus",
		"TaskSetPriority",
		"TaskAssign",
		"TaskArchive",
		"TaskRestore",
		"TaskSetProject",
	],
	handlers: [
		TaskCardsLive,
		TaskSearchLive,
		TaskCountsLive,
		TaskPulseLive,
		TaskProjectSearchLive,
		TaskDetailLive,
	],
	stores: [TaskCardStoreInMemory],
} as const satisfies Part
