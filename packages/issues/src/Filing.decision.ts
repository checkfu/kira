import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type { Email } from "@kira/kernel/Email"
import type { TeamKey } from "@kira/kernel/Team/Team.id"
import type { IssueId } from "./Issue.id.ts"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Member } from "@kira/kernel/Member/Member.aggregate"
import { NotAMember } from "@kira/kernel/Member/NotAMember.rejection"
import { Team } from "@kira/kernel/Team/Team.aggregate"
import { AlreadyFiled, FileIssue, IssueFiled, IssueNumbered } from "./FileIssue.command.ts"
import { Issue } from "./Issue.aggregate.ts"

interface FilingKeys {
	readonly team: TeamKey
	readonly issue: IssueId
	readonly assignee: ReadonlyArray<Email>
}

export class Filing extends Domain.Decision(FileIssue, {
	reads: { team: Team, issue: Issue, assignee: Member },
	keyOf: (command): FilingKeys => ({
		team: command.team,
		issue: command.issueId,
		assignee: command.assignee === null ? [] : [command.assignee],
	}),
	decide: Effect.fn(function* (
		{
			team,
			issue,
			assignee,
		}: {
			readonly team: Domain.Decision.Read<typeof Team>
			readonly issue: Domain.Decision.Read<typeof Issue>
			readonly assignee: ReadonlyArray<Domain.Decision.Read<typeof Member>>
		},
		command: FileIssue,
	) {
		if (issue.state._tag === "Filed") {
			return yield* new AlreadyFiled()
		}
		for (const member of assignee) {
			if (member.state._tag !== "Joined") {
				return yield* new NotAMember({ email: member.id })
			}
		}
		const stamp = yield* CurrentStamp
		const number = team.state.lastNumber + 1
		return [
			team.record(new IssueNumbered({ number, stamp })),
			issue.record(
				new IssueFiled({
					team: team.id,
					number,
					title: command.title,
					description: command.description,
					status: command.status,
					priority: command.priority,
					assignee: command.assignee,
					stamp,
				}),
			),
		]
	}),
	reply: ({ team }) => ({ number: team.lastNumber }),
	transitions: {
		TheIssueTakesTheNextNumber: ({ before, after }) =>
			after.team.lastNumber === before.team.lastNumber + 1 &&
			after.issue._tag === "Filed" &&
			after.issue.number === after.team.lastNumber,
		OnlyANewIssueIsFiled: ({ before }) => before.issue._tag === "Unfiled",
	},
}) {}
