import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { Changed } from "../Changed.rejection.ts"
import { CurrentActor } from "../CurrentActor.context.ts"
import { Member } from "../Member/Member.aggregate.ts"
import { NotAMember } from "../Member/NotAMember.rejection.ts"
import { AssignIssue, IssueAssigned } from "./AssignIssue.command.ts"
import { Issue } from "./Issue.aggregate.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class Assignment extends Domain.Decision(AssignIssue, {
	reads: { issue: Issue, assignee: Member },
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
			readonly assignee: ReadonlyArray<Domain.Decision.Read<typeof Member>>
		},
		command: AssignIssue,
	) {
		if (issue.state._tag !== "Filed") {
			return yield* new NotFiled()
		}
		for (const member of assignee) {
			if (member.state._tag !== "Joined") {
				return yield* new NotAMember({ email: member.id })
			}
		}
		if (issue.state.assignee !== command.was) {
			return yield* new Changed({ found: issue.state.assignee })
		}
		if (issue.state.assignee === command.assignee) {
			return []
		}
		const { email } = yield* CurrentActor
		return [
			issue.record(
				new IssueAssigned({ from: issue.state.assignee, to: command.assignee, by: email }),
			),
		]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			(before.issue._tag === "Filed" && before.issue.assignee === command.was),
	},
}) {}
