import { Stamp } from "@kira/kit/Stamp"
import { Changed } from "../Changed.rejection.ts"
import * as Domain from "@alchemy.run/domain"
import { Membership } from "../Member/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { IssueId } from "./Issue.id.ts"
import { Title } from "./Issue.values.ts"
import { NotFiled } from "./NotFiled.rejection.ts"

export class IssueRenamed extends Domain.Event("IssueRenamed", {
	from: Title,
	to: Title,
	stamp: Stamp,
}) {}

export class RenameIssue extends Domain.Command("RenameIssue", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Title, title: Title },
	events: [IssueRenamed],
	rejects: [NotFiled, Changed],
}) {}
