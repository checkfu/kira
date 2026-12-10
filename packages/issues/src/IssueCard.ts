import * as Schema from "effect/Schema"
import { Email } from "@kira/kernel/Email"
import { TeamKey } from "@kira/kernel/Team/Team.id"
import { IssueId } from "./Issue.id.ts"
import { IssueDescription, IssueTitle, Priority, Status } from "./Issue.values.ts"

export const IssueCard = Schema.Struct({
	id: IssueId,
	team: TeamKey,
	number: Schema.Int,
	title: IssueTitle,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	filedAt: Schema.DateTimeUtc,
	updatedAt: Schema.DateTimeUtc,
})
export type IssueCard = typeof IssueCard.Type

export const IssueDetails = Schema.Struct({ ...IssueCard.fields, description: IssueDescription })
export type IssueDetails = typeof IssueDetails.Type

export const issueKey = (issue: Pick<IssueCard, "team" | "number">) =>
	`${issue.team}-${issue.number}`
