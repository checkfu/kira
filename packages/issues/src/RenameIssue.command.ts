import { TextReference } from "@kira/kit/Text"
import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "@kira/kit/Changed.rejection"
import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/kernel/Member/Membership.middleware"
import { Session } from "@kira/kernel/Session.middleware"
import { IssueId } from "./Issue.id.ts"
import { IssueTitle } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueRenamed extends Domain.Event("IssueRenamed", {
	from: IssueTitle,
	to: IssueTitle,
	stamp: Stamp,
}) {}

export class RenameIssue extends Domain.Command("RenameIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: TextReference, title: IssueTitle },
	events: [IssueRenamed],
	rejects: [NotFiled, Changed],
}) {}
