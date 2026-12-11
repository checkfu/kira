import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Membership } from "../Person/Membership.middleware.ts"
import { NotActive } from "../Person/NotActive.rejection.ts"
import { Session } from "../Session.middleware.ts"
import { Stamp } from "@kira/kit/Stamp"
import { Priority } from "../Values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"
import { ProjectAlreadyCreated, TaskTargetBeforeStart } from "./ProjectRejections.ts"

export class ProjectCreated extends Domain.Event("ProjectCreated", {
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
export class ProjectCreate extends Domain.Command("ProjectCreate", {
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
	events: [ProjectCreated],
	rejects: [ProjectAlreadyCreated, NotActive, TaskTargetBeforeStart],
}) {}
