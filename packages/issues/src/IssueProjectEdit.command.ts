import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { Priority } from "./Issue.values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"
import { IssueProjectNotCreated } from "./IssueProjectRejections.ts"

const edits = [IssueProjectNotCreated, Archived, Changed] as const

export class IssueProjectRenamed extends Domain.Event("IssueProjectRenamed", {
	from: ProjectTitle,
	to: ProjectTitle,
	stamp: Stamp,
}) {}

export class IssueProjectRename extends Domain.Command("IssueProjectRename", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: TextReference, title: ProjectTitle },
	events: [IssueProjectRenamed],
	rejects: edits,
}) {}

export class IssueProjectDescribed extends Domain.Event("IssueProjectDescribed", {
	from: ProjectDescription,
	to: ProjectDescription,
	stamp: Stamp,
}) {}

export class IssueProjectDescribe extends Domain.Command("IssueProjectDescribe", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: TextReference, description: ProjectDescription },
	events: [IssueProjectDescribed],
	rejects: edits,
}) {}

export class IssueProjectStatusSet extends Domain.Event("IssueProjectStatusSet", {
	from: ProjectStatus,
	to: ProjectStatus,
	stamp: Stamp,
}) {}

export class IssueProjectSetStatus extends Domain.Command("IssueProjectSetStatus", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: ProjectStatus, status: ProjectStatus },
	events: [IssueProjectStatusSet],
	rejects: edits,
}) {}

export class IssueProjectPrioritySet extends Domain.Event("IssueProjectPrioritySet", {
	from: Priority,
	to: Priority,
	stamp: Stamp,
}) {}

export class IssueProjectSetPriority extends Domain.Command("IssueProjectSetPriority", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Priority, priority: Priority },
	events: [IssueProjectPrioritySet],
	rejects: edits,
}) {}

export class IssueProjectStartSet extends Domain.Event("IssueProjectStartSet", {
	from: Schema.NullOr(Day),
	to: Schema.NullOr(Day),
	stamp: Stamp,
}) {}

export class IssueProjectTargetSet extends Domain.Event("IssueProjectTargetSet", {
	from: Schema.NullOr(Day),
	to: Schema.NullOr(Day),
	stamp: Stamp,
}) {}

export class IssueProjectSetStart extends Domain.Command("IssueProjectSetStart", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Schema.NullOr(Day), start: Schema.NullOr(Day) },
	// A start after the target moves the target with it.
	events: [IssueProjectStartSet, IssueProjectTargetSet],
	rejects: edits,
}) {}

export class IssueProjectSetTarget extends Domain.Command("IssueProjectSetTarget", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Schema.NullOr(Day), target: Schema.NullOr(Day) },
	// A target before the start moves the start with it.
	events: [IssueProjectTargetSet, IssueProjectStartSet],
	rejects: edits,
}) {}

export class IssueProjectLeadSet extends Domain.Event("IssueProjectLeadSet", {
	from: Schema.NullOr(Email),
	to: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

/** Name the person who leads the project, or no one. A lead is a person who has joined (LeadsArePeople). */
export class IssueProjectSetLead extends Domain.Command("IssueProjectSetLead", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId, was: Schema.NullOr(Email), lead: Schema.NullOr(Email) },
	events: [IssueProjectLeadSet],
	rejects: [IssueProjectNotCreated, Archived, NotActive, Changed],
}) {}

export class IssueProjectArchived extends Domain.Event("IssueProjectArchived", { stamp: Stamp }) {}

export class IssueProjectRestored extends Domain.Event("IssueProjectRestored", { stamp: Stamp }) {}

/** Put a project away. Its issues stay where they are. Sent again, it changes nothing. */
export class IssueProjectArchive extends Domain.Command("IssueProjectArchive", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId },
	events: [IssueProjectArchived],
	rejects: [IssueProjectNotCreated],
}) {}

/** Bring an archived project back. Sent again, it changes nothing. */
export class IssueProjectRestore extends Domain.Command("IssueProjectRestore", {
	middleware: [Session, Membership],
	input: { projectId: ProjectId },
	events: [IssueProjectRestored],
	rejects: [IssueProjectNotCreated],
}) {}
