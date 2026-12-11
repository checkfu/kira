import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import type { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import type { Email } from "@kira/core/Email"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Task } from "./Task.aggregate.ts"
import type { TaskId } from "./Task.id.ts"
import { TaskImport, TaskImported } from "./TaskImport.command.ts"
import { TaskAlreadyFiled } from "./TaskRejections.ts"
import { TaskProjectSet } from "./TaskSetProject.command.ts"
import { Project } from "@kira/core/Project/Project.aggregate"
import type { ProjectId } from "@kira/core/Project/Project.id"
import { liveProject } from "@kira/core/Project/ProjectRead"

interface FilingKeys {
	readonly counter: CounterKey
	readonly task: TaskId
	readonly assignee: ReadonlyArray<Email>
	readonly project: ReadonlyArray<ProjectId>
}

/** Importing, like filing, reads the counter, the task, the assignee and the project, and writes the counter and the task in one step. */
export class TaskImporting extends Domain.Decision(TaskImport, {
	reads: { counter: Counter, task: Task, assignee: Person, project: Project },
	keyOf: (command): FilingKeys => ({
		counter: TASKS,
		task: command.taskId,
		assignee: command.assignee === null ? [] : [command.assignee],
		project: command.project === null ? [] : [command.project],
	}),
	decide: Effect.fn(function* (
		{
			counter,
			task,
			assignee,
			project,
		}: {
			readonly counter: Domain.Decision.Read<typeof Counter>
			readonly task: Domain.Decision.Read<typeof Task>
			readonly assignee: ReadonlyArray<Domain.Decision.Read<typeof Person>>
			readonly project: ReadonlyArray<Domain.Decision.Read<typeof Project>>
		},
		command: TaskImport,
	) {
		if (task.state._tag !== "Absent") {
			return yield* new TaskAlreadyFiled()
		}
		for (const person of assignee) {
			if (person.state._tag !== "Active") {
				return yield* new NotActive({ email: person.id })
			}
		}
		yield* liveProject(project)
		const stamp = yield* CurrentStamp
		const number = counter.state.last + 1
		return [
			counter.record(new NumberTaken({ from: counter.state.last, to: number, stamp })),
			task.record(
				new TaskImported({
					counter: counter.id,
					number,
					title: command.title,
					description: command.description,
					status: command.status,
					priority: command.priority,
					assignee: command.assignee,
					source: command.source,
					author: command.author,
					at: command.at,
					stamp,
				}),
			),
			...(command.project === null
				? []
				: [task.record(new TaskProjectSet({ from: null, to: command.project, stamp }))]),
		]
	}),
	reply: ({ counter }) => ({ number: counter.last }),
	transitions: {
		AnImportedTaskTakesTheNextNumber: ({ before, after }) =>
			after.counter.last === before.counter.last + 1 &&
			after.task._tag === "Live" &&
			after.task.number === after.counter.last,
		OnlyANewTaskIsImported: ({ before }) => before.task._tag === "Absent",
	},
}) {}
