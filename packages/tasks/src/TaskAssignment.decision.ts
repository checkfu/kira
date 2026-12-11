import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Task } from "./Task.aggregate.ts"
import { TaskAssign, TaskAssigned } from "./TaskAssign.command.ts"
import { TaskNotFiled } from "./TaskRejections.ts"

/** Assigning reads the task and the person, who must be active (AssigneeIsAPerson). */
export class TaskAssignment extends Domain.Decision(TaskAssign, {
	reads: { task: Task, assignee: Person },
	keyOf: (command) => ({
		task: command.taskId,
		assignee: command.assignee === null ? [] : [command.assignee],
	}),
	decide: Effect.fn(function* (
		{
			task,
			assignee,
		}: {
			readonly task: Domain.Decision.Read<typeof Task>
			readonly assignee: ReadonlyArray<Domain.Decision.Read<typeof Person>>
		},
		command: TaskAssign,
	) {
		if (task.state._tag === "Absent") {
			return yield* new TaskNotFiled()
		}
		if (task.state._tag === "Archived") {
			return yield* new Archived()
		}
		for (const person of assignee) {
			if (person.state._tag !== "Active") {
				return yield* new NotActive({ email: person.id })
			}
		}
		if (task.state.assignee !== command.was) {
			return yield* new Changed({ found: task.state.assignee })
		}
		if (task.state.assignee === command.assignee) {
			return []
		}
		const stamp = yield* CurrentStamp
		return [
			task.record(new TaskAssigned({ from: task.state.assignee, to: command.assignee, stamp })),
		]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 || (before.task._tag === "Live" && before.task.assignee === command.was),
	},
}) {}
