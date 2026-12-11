import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { Counter, ISSUES, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import type { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import type { Email } from "@kira/core/Email"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Issue } from "./Issue.aggregate.ts"
import type { IssueId } from "./Issue.id.ts"
import { IssueFile, IssueFiled } from "./IssueFile.command.ts"
import { IssueAlreadyFiled } from "./IssueRejections.ts"
import { IssueProjectSet } from "./IssueSetProject.command.ts"
import { IssueProject } from "./IssueProject.aggregate.ts"
import type { ProjectId } from "./Project.id.ts"
import { liveProject } from "./ProjectRead.ts"

interface FilingKeys {
	readonly counter: CounterKey
	readonly issue: IssueId
	readonly assignee: ReadonlyArray<Email>
	readonly project: ReadonlyArray<ProjectId>
}

/** Filing reads the counter, the issue, the assignee and the project, and writes the counter and the issue in one step. */
export class IssueFiling extends Domain.Decision(IssueFile, {
	reads: { counter: Counter, issue: Issue, assignee: Person, project: IssueProject },
	keyOf: (command): FilingKeys => ({
		counter: ISSUES,
		issue: command.issueId,
		assignee: command.assignee === null ? [] : [command.assignee],
		project: command.project === null ? [] : [command.project],
	}),
	decide: Effect.fn(function* (
		{
			counter,
			issue,
			assignee,
			project,
		}: {
			readonly counter: Domain.Decision.Read<typeof Counter>
			readonly issue: Domain.Decision.Read<typeof Issue>
			readonly assignee: ReadonlyArray<Domain.Decision.Read<typeof Person>>
			readonly project: ReadonlyArray<Domain.Decision.Read<typeof IssueProject>>
		},
		command: IssueFile,
	) {
		if (issue.state._tag !== "Absent") {
			return yield* new IssueAlreadyFiled()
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
			issue.record(
				new IssueFiled({
					counter: counter.id,
					number,
					title: command.title,
					description: command.description,
					status: command.status,
					priority: command.priority,
					assignee: command.assignee,
					stamp,
				}),
			),
			...(command.project === null
				? []
				: [issue.record(new IssueProjectSet({ from: null, to: command.project, stamp }))]),
		]
	}),
	reply: ({ counter }) => ({ number: counter.last }),
	transitions: {
		AFiledIssueTakesTheNextNumber: ({ before, after }) =>
			after.counter.last === before.counter.last + 1 &&
			after.issue._tag === "Live" &&
			after.issue.number === after.counter.last,
		OnlyANewIssueIsFiled: ({ before }) => before.issue._tag === "Absent",
	},
}) {}
