import { undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { ProjectId } from "./Project.id.ts"
import type { IssueProjectCreated } from "./IssueProjectCreate.command.ts"
import {
	IssueProjectArchive,
	IssueProjectDescribe,
	IssueProjectRename,
	IssueProjectRestore,
	IssueProjectSetLead,
	IssueProjectSetPriority,
	IssueProjectSetStart,
	IssueProjectSetStatus,
	IssueProjectSetTarget,
} from "./IssueProjectEdit.command.ts"
import type {
	IssueProjectArchived,
	IssueProjectDescribed,
	IssueProjectLeadSet,
	IssueProjectPrioritySet,
	IssueProjectRenamed,
	IssueProjectRestored,
	IssueProjectStartSet,
	IssueProjectStatusSet,
	IssueProjectTargetSet,
} from "./IssueProjectEdit.command.ts"

/** Each project event and what undoes it. A value goes back by the same command, from what it became to what was there. */
export const IssueProjectOpposites = {
	IssueProjectCreated: undoneBy(
		(_: IssueProjectCreated, project) =>
			new IssueProjectArchive({ projectId: ProjectId.make(project) }),
	),
	IssueProjectArchived: undoneBy(
		(_: IssueProjectArchived, project) =>
			new IssueProjectRestore({ projectId: ProjectId.make(project) }),
	),
	IssueProjectRestored: undoneBy(
		(_: IssueProjectRestored, project) =>
			new IssueProjectArchive({ projectId: ProjectId.make(project) }),
	),
	IssueProjectRenamed: undoneBy(
		(event: IssueProjectRenamed, project) =>
			new IssueProjectRename({
				projectId: ProjectId.make(project),
				was: event.to.box,
				title: event.from,
			}),
	),
	IssueProjectDescribed: undoneBy(
		(event: IssueProjectDescribed, project) =>
			new IssueProjectDescribe({
				projectId: ProjectId.make(project),
				was: event.to.box,
				description: event.from,
			}),
	),
	IssueProjectStatusSet: undoneBy(
		(event: IssueProjectStatusSet, project) =>
			new IssueProjectSetStatus({
				projectId: ProjectId.make(project),
				was: event.to,
				status: event.from,
			}),
	),
	IssueProjectPrioritySet: undoneBy(
		(event: IssueProjectPrioritySet, project) =>
			new IssueProjectSetPriority({
				projectId: ProjectId.make(project),
				was: event.to,
				priority: event.from,
			}),
	),
	IssueProjectStartSet: undoneBy(
		(event: IssueProjectStartSet, project) =>
			new IssueProjectSetStart({
				projectId: ProjectId.make(project),
				was: event.to,
				start: event.from,
			}),
	),
	IssueProjectTargetSet: undoneBy(
		(event: IssueProjectTargetSet, project) =>
			new IssueProjectSetTarget({
				projectId: ProjectId.make(project),
				was: event.to,
				target: event.from,
			}),
	),
	IssueProjectLeadSet: undoneBy(
		(event: IssueProjectLeadSet, project) =>
			new IssueProjectSetLead({
				projectId: ProjectId.make(project),
				was: event.to,
				lead: event.from,
			}),
	),
} satisfies Opposites<
	| IssueProjectCreated
	| IssueProjectArchived
	| IssueProjectRestored
	| IssueProjectRenamed
	| IssueProjectDescribed
	| IssueProjectStatusSet
	| IssueProjectPrioritySet
	| IssueProjectStartSet
	| IssueProjectTargetSet
	| IssueProjectLeadSet
>
