import { Changed } from "../Changed.rejection.ts"
import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Membership } from "../Member/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueDescribed extends Domain.Event("IssueDescribed", {
	description: Schema.String,
	by: Email,
}) {}

export class DescribeIssue extends Domain.Command("DescribeIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Schema.String, description: Schema.String },
	events: [IssueDescribed],
	rejects: [NotFiled, Changed],
}) {}
