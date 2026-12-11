import * as Schema from "effect/Schema"
import { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { ISSUE_PREFIX } from "@kira/core/Workspace"
import { IssueId } from "./Issue.id.ts"
import { IssueDescription, IssueTitle, Priority, Status } from "./Issue.values.ts"
import { ProjectId } from "./Project.id.ts"

export const IssueCard = Schema.Struct({
	id: IssueId,
	counter: CounterKey,
	number: Schema.Int,
	title: IssueTitle,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	project: Schema.NullOr(ProjectId),
	archived: Schema.Boolean,
	filedAt: Schema.DateTimeUtc,
	updatedAt: Schema.DateTimeUtc,
})
export type IssueCard = typeof IssueCard.Type

/** A card as a list shows it: with its title opened. */
export const IssueListed = Schema.Struct({ ...IssueCard.fields, titleText: Schema.String })
export type IssueListed = typeof IssueListed.Type

export const IssueDetails = Schema.Struct({ ...IssueCard.fields, description: IssueDescription })
export type IssueDetails = typeof IssueDetails.Type

/** How people name an issue: the counter's prefix and the number, such as KIR-12. */
export const issueKey = (issue: Pick<IssueCard, "number">) => `${ISSUE_PREFIX}-${issue.number}`
