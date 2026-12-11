import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Membership } from "../Person/Membership.middleware.ts"
import { NotActive } from "../Person/NotActive.rejection.ts"
import { Session } from "../Session.middleware.ts"
import { Archived, Changed, NotAllowedHere, NotFound } from "@kira/kit/Refusal"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { Priority } from "../Values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"

const edits = [NotFound, Archived, Changed] as const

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
	rejects: [NotFound, Archived, NotActive, Changed],
}) {}

export class ProjectArchived extends Domain.Event("ProjectArchived", { stamp: Stamp }) {}

export class ProjectRestored extends Domain.Event("ProjectRestored", { stamp: Stamp }) {}

export class ProjectPurged extends Domain.Event("ProjectPurged", { stamp: Stamp }) {}

/**
 * A version of the project's stream: the command writes nothing if the project
 * changed after it (UnlessChangedSinceGuards). Left out, it is not held to one.
 */
const unlessChangedSince = Schema.optionalKey(Schema.Int)

/** Put a project away. Its tasks stay where they are. Sent again, it changes nothing. */
export class ProjectArchive extends Domain.Command("ProjectArchive", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, unlessChangedSince },
	events: [ProjectArchived],
	rejects: [NotFound, Archived, Changed],
}) {}

/** Bring an archived project back. Sent again, it changes nothing. */
export class ProjectRestore extends Domain.Command("ProjectRestore", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, unlessChangedSince },
	events: [ProjectRestored],
	rejects: [NotFound, Archived, Changed],
}) {}

/**
 * Erase an archived project: only that it was there is kept, and it cannot
 * come back. A live project is archived first. Sent again, it changes nothing.
 */
export class ProjectPurge extends Domain.Command("ProjectPurge", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId },
	events: [ProjectPurged],
	rejects: [NotFound, NotAllowedHere],
}) {}
