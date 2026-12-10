import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "@kira/kit/Changed.rejection"
import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/kernel/Email"
import { NotAMember } from "@kira/kernel/Member/NotAMember.rejection"
import { Membership } from "@kira/kernel/Member/Membership.middleware"
import { Session } from "@kira/kernel/Session.middleware"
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
