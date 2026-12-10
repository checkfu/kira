import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { IssueTitle } from "./Issue.values.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

export class IssueRenamed extends Domain.Event("IssueRenamed", {
	from: IssueTitle,
	to: IssueTitle,
	stamp: Stamp,
}) {}

export class IssueRename extends Domain.Command("IssueRename", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: TextReference, title: IssueTitle },
	events: [IssueRenamed],
	rejects: [IssueNotFiled, Archived, Changed],
}) {}
