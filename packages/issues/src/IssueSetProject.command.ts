import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { IssueId } from "./Issue.id.ts"
import { IssueNotFiled } from "./IssueRejections.ts"
import { ProjectId } from "./Project.id.ts"
import { IssueProjectIsArchived, IssueProjectNotCreated } from "./IssueProjectRejections.ts"

export class IssueProjectSet extends Domain.Event("IssueProjectSet", {
	from: Schema.NullOr(ProjectId),
	to: Schema.NullOr(ProjectId),
	stamp: Stamp,
}) {}

/** Put an issue in a project, or take it out of one. */
export class IssueSetProject extends Domain.Command("IssueSetProject", {
	middleware: [Session, Membership],
	input: { issueId: IssueId, was: Schema.NullOr(ProjectId), project: Schema.NullOr(ProjectId) },
	events: [IssueProjectSet],
	rejects: [IssueNotFiled, Archived, IssueProjectNotCreated, IssueProjectIsArchived, Changed],
}) {}
