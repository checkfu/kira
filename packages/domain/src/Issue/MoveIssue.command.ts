import * as Domain from "@alchemy.run/domain"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { Status } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueMoved extends Domain.Event("IssueMoved", {
	from: Status,
	to: Status,
	by: Email,
}) {}

export class MoveIssue extends Domain.Command("MoveIssue", {
	middleware: [Session],
	input: { issueId: IssueId, status: Status },
	events: [IssueMoved],
	rejects: [NotFiled],
}) {}
