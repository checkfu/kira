import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "@kira/kit/Changed.rejection"
import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/kernel/Member/Membership.middleware"
import { Session } from "@kira/kernel/Session.middleware"
import { IssueId } from "./Issue.id.ts"
import { Status } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueMoved extends Domain.Event("IssueMoved", {
	from: Status,
	to: Status,
	stamp: Stamp,
}) {}

export class MoveIssue extends Domain.Command("MoveIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Status, status: Status },
	events: [IssueMoved],
	rejects: [NotFiled, Changed],
}) {}
