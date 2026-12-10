import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Issue } from "./Issue.aggregate.ts"
import { IssueAssign, IssueAssigned } from "./IssueAssign.command.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

/** Assigning reads the issue and the person, who must be active (AssigneeIsAPerson). */
export class IssueAssignment extends Domain.Decision(IssueAssign, {
	reads: { issue: Issue, assignee: Person },
	keyOf: (command) => ({
		issue: command.issueId,
		assignee: command.assignee === null ? [] : [command.assignee],
	}),
	decide: Effect.fn(function* (
		{
			issue,
			assignee,
		}: {
			readonly issue: Domain.Decision.Read<typeof Issue>
			readonly assignee: ReadonlyArray<Domain.Decision.Read<typeof Person>>
		},
		command: IssueAssign,
	) {
		if (issue.state._tag === "Absent") {
			return yield* new IssueNotFiled()
		}
		if (issue.state._tag === "Archived") {
			return yield* new Archived()
		}
		for (const person of assignee) {
			if (person.state._tag !== "Active") {
				return yield* new NotActive({ email: person.id })
			}
		}
		if (issue.state.assignee !== command.was) {
			return yield* new Changed({ found: issue.state.assignee })
		}
		if (issue.state.assignee === command.assignee) {
			return []
		}
		const stamp = yield* CurrentStamp
		return [
			issue.record(new IssueAssigned({ from: issue.state.assignee, to: command.assignee, stamp })),
		]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			(before.issue._tag === "Live" && before.issue.assignee === command.was),
	},
}) {}
