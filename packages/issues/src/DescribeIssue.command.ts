import { TextReference } from "@kira/kit/Text"
import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "@kira/kit/Changed.rejection"
import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/kernel/Member/Membership.middleware"
import { Session } from "@kira/kernel/Session.middleware"
import { IssueId } from "./Issue.id.ts"
import { IssueDescription } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueDescribed extends Domain.Event("IssueDescribed", {
	from: IssueDescription,
	to: IssueDescription,
	stamp: Stamp,
}) {}

export class DescribeIssue extends Domain.Command("DescribeIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: TextReference, description: IssueDescription },
	events: [IssueDescribed],
	rejects: [NotFiled, Changed],
}) {}
