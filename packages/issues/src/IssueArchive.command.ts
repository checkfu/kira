import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Stamp } from "@kira/kit/Stamp"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

export class IssueArchived extends Domain.Event("IssueArchived", { stamp: Stamp }) {}

export class IssueRestored extends Domain.Event("IssueRestored", { stamp: Stamp }) {}

/** Put an issue away. Its number is retired, never reused. Sent again, it changes nothing. */
export class IssueArchive extends Domain.Command("IssueArchive", {
	middleware: [Session, Membership],
	input: { issueId: IssueId },
	events: [IssueArchived],
	rejects: [IssueNotFiled],
}) {}

/** Bring an archived issue back. Sent again, it changes nothing. */
export class IssueRestore extends Domain.Command("IssueRestore", {
	middleware: [Session, Membership],
	input: { issueId: IssueId },
	events: [IssueRestored],
	rejects: [IssueNotFiled],
}) {}
