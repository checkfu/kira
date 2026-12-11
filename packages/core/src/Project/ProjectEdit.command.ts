import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Membership } from "../Person/Membership.middleware.ts"
import { NotActive } from "../Person/NotActive.rejection.ts"
import { Session } from "../Session.middleware.ts"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { Priority } from "../Values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"
import { ProjectNotCreated } from "./ProjectRejections.ts"

const edits = [ProjectNotCreated, Archived, Changed] as const

export class ProjectRenamed extends Domain.Event("ProjectRenamed", {
	from: ProjectTitle,
	to: ProjectTitle,
	stamp: Stamp,
}) {}

export class ProjectRename extends Domain.Command("ProjectRename", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: TextReference, title: ProjectTitle },
	events: [ProjectRenamed],
	rejects: edits,
}) {}

export class ProjectDescribed extends Domain.Event("ProjectDescribed", {
	from: ProjectDescription,
	to: ProjectDescription,
	stamp: Stamp,
}) {}

export class ProjectDescribe extends Domain.Command("ProjectDescribe", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: TextReference, description: ProjectDescription },
	events: [ProjectDescribed],
	rejects: edits,
}) {}

export class ProjectStatusSet extends Domain.Event("ProjectStatusSet", {
	from: ProjectStatus,
	to: ProjectStatus,
	stamp: Stamp,
}) {}

export class ProjectSetStatus extends Domain.Command("ProjectSetStatus", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: ProjectStatus, status: ProjectStatus },
	events: [ProjectStatusSet],
	rejects: edits,
}) {}

export class ProjectPrioritySet extends Domain.Event("ProjectPrioritySet", {
	from: Priority,
	to: Priority,
	stamp: Stamp,
}) {}

export class ProjectSetPriority extends Domain.Command("ProjectSetPriority", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Priority, priority: Priority },
	events: [ProjectPrioritySet],
	rejects: edits,
}) {}

export class ProjectStartSet extends Domain.Event("ProjectStartSet", {
	from: Schema.NullOr(Day),
	to: Schema.NullOr(Day),
	stamp: Stamp,
}) {}

export class ProjectTargetSet extends Domain.Event("ProjectTargetSet", {
	from: Schema.NullOr(Day),
	to: Schema.NullOr(Day),
	stamp: Stamp,
}) {}

export class ProjectSetStart extends Domain.Command("ProjectSetStart", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Schema.NullOr(Day), start: Schema.NullOr(Day) },
	// A start after the target moves the target with it.
	events: [ProjectStartSet, ProjectTargetSet],
	rejects: edits,
}) {}

export class ProjectSetTarget extends Domain.Command("ProjectSetTarget", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Schema.NullOr(Day), target: Schema.NullOr(Day) },
	// A target before the start moves the start with it.
	events: [ProjectTargetSet, ProjectStartSet],
	rejects: edits,
}) {}

export class ProjectLeadSet extends Domain.Event("ProjectLeadSet", {
	from: Schema.NullOr(Email),
	to: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

/** Name the person who leads the project, or no one. A lead is a person who has joined (LeadsArePeople). */
export class ProjectSetLead extends Domain.Command("ProjectSetLead", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Schema.NullOr(Email), lead: Schema.NullOr(Email) },
	events: [ProjectLeadSet],
	rejects: [ProjectNotCreated, Archived, NotActive, Changed],
}) {}

export class ProjectArchived extends Domain.Event("ProjectArchived", { stamp: Stamp }) {}

export class ProjectRestored extends Domain.Event("ProjectRestored", { stamp: Stamp }) {}

/** Put a project away. Its tasks stay where they are. Sent again, it changes nothing. */
export class ProjectArchive extends Domain.Command("ProjectArchive", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId },
	events: [ProjectArchived],
	rejects: [ProjectNotCreated],
}) {}

/** Bring an archived project back. Sent again, it changes nothing. */
export class ProjectRestore extends Domain.Command("ProjectRestore", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId },
	events: [ProjectRestored],
	rejects: [ProjectNotCreated],
}) {}
