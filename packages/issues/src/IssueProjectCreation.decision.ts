import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { CurrentStamp } from "@kira/kit/Stamp"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { IssueProjectCreate, IssueProjectCreated } from "./IssueProjectCreate.command.ts"
import { IssueProjectAlreadyCreated, IssueTargetBeforeStart } from "./IssueProjectRejections.ts"

/** Creating a project reads the project and its lead, who must have joined (LeadsArePeople). */
export class IssueProjectCreation extends Domain.Decision(IssueProjectCreate, {
	reads: { project: IssueProject, lead: Person },
	keyOf: (command) => ({
		project: command.projectId,
		lead: command.lead === null ? [] : [command.lead],
	}),
	decide: Effect.fn(function* (
		{
			project,
			lead,
		}: {
			readonly project: Domain.Decision.Read<typeof IssueProject>
			readonly lead: ReadonlyArray<Domain.Decision.Read<typeof Person>>
		},
		command: IssueProjectCreate,
	) {
		if (project.state._tag !== "Absent") {
			return yield* new IssueProjectAlreadyCreated()
		}
		for (const person of lead) {
			if (person.state._tag !== "Active") {
				return yield* new NotActive({ email: person.id })
			}
		}
		if (command.start !== null && command.target !== null && command.start > command.target) {
			return yield* new IssueTargetBeforeStart()
		}
		const stamp = yield* CurrentStamp
		return [
			project.record(
				new IssueProjectCreated({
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
