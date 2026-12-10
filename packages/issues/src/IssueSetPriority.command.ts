import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { Priority } from "./Issue.values.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

export class IssuePrioritySet extends Domain.Event("IssuePrioritySet", {
	from: Priority,
	to: Priority,
	stamp: Stamp,
}) {}

export class IssueSetPriority extends Domain.Command("IssueSetPriority", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Priority, priority: Priority },
	events: [IssuePrioritySet],
	rejects: [IssueNotFiled, Archived, Changed],
}) {}
