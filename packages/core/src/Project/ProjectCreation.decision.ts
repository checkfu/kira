import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { NotActive } from "../Person/NotActive.rejection.ts"
import { Person } from "../Person/Person.aggregate.ts"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Project } from "./Project.aggregate.ts"
import { ProjectCreate, ProjectCreated } from "./ProjectCreate.command.ts"
import { ProjectAlreadyCreated, TaskTargetBeforeStart } from "./ProjectRejections.ts"

/** Creating a project reads the project and its lead, who must have joined (LeadsArePeople). */
export class ProjectCreation extends Domain.Decision(ProjectCreate, {
	reads: { project: Project, lead: Person },
	keyOf: (command) => ({
		project: command.projectId,
		lead: command.lead === null ? [] : [command.lead],
	}),
	decide: Effect.fn(function* (
		{
			project,
			lead,
		}: {
			readonly project: Domain.Decision.Read<typeof Project>
			readonly lead: ReadonlyArray<Domain.Decision.Read<typeof Person>>
		},
		command: ProjectCreate,
	) {
		if (project.state._tag !== "Absent") {
			return yield* new ProjectAlreadyCreated()
		}
		for (const person of lead) {
			if (person.state._tag !== "Active") {
				return yield* new NotActive({ email: person.id })
			}
		}
		if (command.start !== null && command.target !== null && command.start > command.target) {
			return yield* new TaskTargetBeforeStart()
		}
		const stamp = yield* CurrentStamp
		return [
			project.record(
				new ProjectCreated({
					title: command.title,
					description: command.description,
					status: command.status,
					priority: command.priority,
					lead: command.lead,
					start: command.start,
					target: command.target,
					stamp,
				}),
			),
		]
	}),
	transitions: {
		OnlyANewProjectIsCreated: ({ before }) => before.project._tag === "Absent",
	},
}) {}
