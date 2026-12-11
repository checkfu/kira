import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { NotActive } from "../Person/NotActive.rejection.ts"
import { Person } from "../Person/Person.aggregate.ts"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Project } from "./Project.aggregate.ts"
import { ProjectLeadSet, ProjectSetLead } from "./ProjectEdit.command.ts"
import { ProjectNotCreated } from "./ProjectRejections.ts"

/** Naming a lead reads the project and the person, who must have joined (LeadsArePeople). */
export class ProjectLeading extends Domain.Decision(ProjectSetLead, {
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
		command: ProjectSetLead,
	) {
		if (project.state._tag === "Absent") {
			return yield* new ProjectNotCreated()
		}
		if (project.state._tag === "Archived") {
			return yield* new Archived()
		}
		for (const person of lead) {
			if (person.state._tag !== "Active") {
				return yield* new NotActive({ email: person.id })
			}
		}
		if (project.state.lead !== command.was) {
			return yield* new Changed({ found: project.state.lead })
		}
		if (project.state.lead === command.lead) {
			return []
		}
		const stamp = yield* CurrentStamp
		return [
			project.record(new ProjectLeadSet({ from: project.state.lead, to: command.lead, stamp })),
		]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			(before.project._tag === "Live" && before.project.lead === command.was),
	},
}) {}
