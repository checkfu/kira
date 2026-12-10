import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { IssueDescription } from "./Issue.values.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

export class IssueDescribed extends Domain.Event("IssueDescribed", {
	from: IssueDescription,
	to: IssueDescription,
	stamp: Stamp,
}) {}

export class IssueDescribe extends Domain.Command("IssueDescribe", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: TextReference, description: IssueDescription },
	events: [IssueDescribed],
	rejects: [IssueNotFiled, Archived, Changed],
}) {}
