import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Session } from "@kira/core/Session.middleware"
import { Stamp } from "@kira/kit/Stamp"
import { Priority } from "./Issue.values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"
import { IssueProjectAlreadyCreated, IssueTargetBeforeStart } from "./IssueProjectRejections.ts"

export class IssueProjectCreated extends Domain.Event("IssueProjectCreated", {
	title: ProjectTitle,
	description: ProjectDescription,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	start: Schema.NullOr(Day),
	target: Schema.NullOr(Day),
	stamp: Stamp,
}) {}

/** Start a project. Sent again with the same id, it changes nothing. */
export class IssueProjectCreate extends Domain.Command("IssueProjectCreate", {
	middleware: [Session, Membership],
	input: {
		projectId: ProjectId,
		title: ProjectTitle,
		description: ProjectDescription,
		status: ProjectStatus,
		priority: Priority,
		lead: Schema.NullOr(Email),
		start: Schema.NullOr(Day),
		target: Schema.NullOr(Day),
	},
	events: [IssueProjectCreated],
	rejects: [IssueProjectAlreadyCreated, NotActive, IssueTargetBeforeStart],
}) {}
