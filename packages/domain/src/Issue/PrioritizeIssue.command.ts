import * as Domain from "@alchemy.run/domain"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { Priority } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssuePrioritized extends Domain.Event("IssuePrioritized", {
	from: Priority,
	to: Priority,
	by: Email,
}) {}

export class PrioritizeIssue extends Domain.Command("PrioritizeIssue", {
	middleware: [Session],
	input: { issueId: IssueId, priority: Priority },
	events: [IssuePrioritized],
	rejects: [NotFiled],
}) {}
