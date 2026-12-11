import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { Counter } from "../../../core/src/Counter/Counter.aggregate.ts"
import { CounterPart, PersonPart, ProjectPart } from "../../../core/src/Core.parts.ts"
import { listsOf } from "../../../core/src/Part.ts"
import { Task } from "../../../tasks/src/Task.aggregate.ts"
import { TasksApp } from "../../../tasks/src/Tasks.app.ts"

/** Tasks, and the core types they read: the counter, people and projects. */
export const lists = listsOf([CounterPart, PersonPart, ProjectPart, TasksApp])

const live = (task: { readonly state: Domain.Aggregate.StateOf<typeof Task> }) =>
	task.state._tag === "Live" ? task.state : undefined

export class Tasks extends Domain.Model("Tasks", {
	aggregates: lists.aggregates,
	decisions: lists.decisions,
	views: lists.views,
	projections: lists.projections,
	queries: lists.queries,
	relations: {
		ATasksNumberWasGivenOut: Domain.Relation({
			over: { counter: Counter, task: Task },
			holds: ({ counter, task }) =>
				task.state._tag === "Absent" ||
				task.state.counter !== counter.id ||
				task.state.number <= counter.state.last,
		}),
		TwoTasksNeverShareANumber: Domain.Relation({
			over: { first: Task, second: Task },
			holds: ({ first, second }) =>
				first.state._tag === "Absent" ||
				second.state._tag === "Absent" ||
				first.state.counter !== second.state.counter ||
				first.state.number !== second.state.number,
		}),
	},
	sometimes: {
		ATaskIsLive: (tasks) => tasks.Task.some((task) => task.state._tag === "Live"),
		ATaskIsArchived: (tasks) => tasks.Task.some((task) => task.state._tag === "Archived"),
		ATaskIsAssigned: (tasks) => tasks.Task.some((task) => (live(task)?.assignee ?? null) !== null),
		ATaskIsInAProject: (tasks) => tasks.Task.some((task) => (live(task)?.project ?? null) !== null),
		ATaskIsInTriage: (tasks) => tasks.Task.some((task) => live(task)?.status === "triage"),
		ATaskIsInBacklog: (tasks) => tasks.Task.some((task) => live(task)?.status === "backlog"),
		ATaskIsToDo: (tasks) => tasks.Task.some((task) => live(task)?.status === "todo"),
		ATaskIsInProgress: (tasks) => tasks.Task.some((task) => live(task)?.status === "in_progress"),
		ATaskIsInReview: (tasks) => tasks.Task.some((task) => live(task)?.status === "in_review"),
		ATaskIsDone: (tasks) => tasks.Task.some((task) => live(task)?.status === "done"),
		ATaskIsCanceled: (tasks) => tasks.Task.some((task) => live(task)?.status === "canceled"),
		ATaskIsADuplicate: (tasks) => tasks.Task.some((task) => live(task)?.status === "duplicate"),
	},
}) {}

/** What callers reach in the slice: the commands of its parts, and every view and query. */
export class TasksApi extends Domain.Api("TasksApi", {
	model: Tasks,
	commands: lists.commands,
}) {}

/** The slice's handlers, with its stores in memory. */
export const TasksInMemory = Layer.mergeAll(...lists.handlers).pipe(
	Layer.provide(Layer.mergeAll(...lists.stores)),
)

export const story = Story.make(Tasks, { layer: TasksInMemory })
