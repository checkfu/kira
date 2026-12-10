import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { Status } from "./Issue.values.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

export class IssueStatusSet extends Domain.Event("IssueStatusSet", {
	from: Status,
	to: Status,
	stamp: Stamp,
}) {}

export class IssueSetStatus extends Domain.Command("IssueSetStatus", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Status, status: Status },
	events: [IssueStatusSet],
	rejects: [IssueNotFiled, Archived, Changed],
}) {}
