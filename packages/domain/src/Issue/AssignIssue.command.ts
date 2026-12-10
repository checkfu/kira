import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { NotAMember } from "../Member/NotAMember.rejection.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueAssigned extends Domain.Event("IssueAssigned", {
	from: Schema.NullOr(Email),
	to: Schema.NullOr(Email),
	by: Email,
}) {}

export class AssignIssue extends Domain.Command("AssignIssue", {
	middleware: [Session],
	input: { issueId: IssueId, assignee: Schema.NullOr(Email) },
	events: [IssueAssigned],
	rejects: [NotFiled, NotAMember],
}) {}
