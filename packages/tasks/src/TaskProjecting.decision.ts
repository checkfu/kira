import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Task } from "./Task.aggregate.ts"
import { TaskNotFiled } from "./TaskRejections.ts"
import { TaskProjectSet, TaskSetProject } from "./TaskSetProject.command.ts"
import { Project } from "@kira/core/Project/Project.aggregate"
import { liveProject } from "@kira/core/Project/ProjectRead"

/** Putting a task in a project reads the task and the project, which must be live (ProjectIsAProject). */
export class TaskProjecting extends Domain.Decision(TaskSetProject, {
	reads: { task: Task, project: Project },
	keyOf: (command) => ({
		task: command.taskId,
		project: command.project === null ? [] : [command.project],
	}),
	decide: Effect.fn(function* (
		{
			task,
			project,
		}: {
			readonly task: Domain.Decision.Read<typeof Task>
			readonly project: ReadonlyArray<Domain.Decision.Read<typeof Project>>
		},
		command: TaskSetProject,
	) {
		if (task.state._tag === "Absent") {
			return yield* new TaskNotFiled()
		}
		if (task.state._tag === "Archived") {
			return yield* new Archived()
		}
		yield* liveProject(project)
		const was = task.state.project ?? null
		if (was !== command.was) {
			return yield* new Changed({ found: was })
		}
		if (was === command.project) {
			return []
		}
		const stamp = yield* CurrentStamp
		return [task.record(new TaskProjectSet({ from: was, to: command.project, stamp }))]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			(before.task._tag === "Live" && (before.task.project ?? null) === command.was),
		ProjectIsAProject: ({ before, command, events }) =>
			events.length === 0 ||
			command.project === null ||
			before.project.every((project) => project._tag === "Live"),
	},
}) {}
