import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { TeamKey } from "../Team/Team.id.ts"
import { IssueId } from "./Issue.id.ts"
import { Priority, Status, Title } from "./Issue.values.ts"

export const IssueCard = Schema.Struct({
	id: IssueId,
	team: TeamKey,
	number: Schema.Int,
	title: Title,
	description: Schema.String,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	filedAt: Schema.DateTimeUtc,
	updatedAt: Schema.DateTimeUtc,
})
export type IssueCard = typeof IssueCard.Type

export const issueKey = (issue: Pick<IssueCard, "team" | "number">) =>
	`${issue.team}-${issue.number}`
