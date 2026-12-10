import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "../Changed.rejection.ts"
import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { NotAMember } from "../Member/NotAMember.rejection.ts"
import { Membership } from "../Member/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueAssigned extends Domain.Event("IssueAssigned", {
	from: Schema.NullOr(Email),
	to: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

export class AssignIssue extends Domain.Command("AssignIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Schema.NullOr(Email), assignee: Schema.NullOr(Email) },
	events: [IssueAssigned],
	rejects: [NotFiled, NotAMember, Changed],
}) {}
