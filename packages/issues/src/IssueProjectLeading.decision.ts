import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { IssueProjectLeadSet, IssueProjectSetLead } from "./IssueProjectEdit.command.ts"
import { IssueProjectNotCreated } from "./IssueProjectRejections.ts"

/** Naming a lead reads the project and the person, who must have joined (LeadsArePeople). */
export class IssueProjectLeading extends Domain.Decision(IssueProjectSetLead, {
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
		command: IssueProjectSetLead,
	) {
		if (project.state._tag === "Absent") {
			return yield* new IssueProjectNotCreated()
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
			project.record(
				new IssueProjectLeadSet({ from: project.state.lead, to: command.lead, stamp }),
			),
		]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			(before.project._tag === "Live" && before.project.lead === command.was),
	},
}) {}
