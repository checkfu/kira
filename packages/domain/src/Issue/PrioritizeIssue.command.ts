import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "../Changed.rejection.ts"
import * as Domain from "@alchemy.run/domain"
import { Membership } from "../Member/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { Priority } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssuePrioritized extends Domain.Event("IssuePrioritized", {
	from: Priority,
	to: Priority,
	stamp: Stamp,
}) {}

export class PrioritizeIssue extends Domain.Command("PrioritizeIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Priority, priority: Priority },
	events: [IssuePrioritized],
	rejects: [NotFiled, Changed],
}) {}
