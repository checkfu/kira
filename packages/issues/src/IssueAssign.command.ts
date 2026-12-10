import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"

export class IssueAssigned extends Domain.Event("IssueAssigned", {
	from: Schema.NullOr(Email),
	to: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

export class IssueAssign extends Domain.Command("IssueAssign", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Schema.NullOr(Email), assignee: Schema.NullOr(Email) },
	events: [IssueAssigned],
	rejects: [IssueNotFiled, Archived, NotActive, Changed],
}) {}
