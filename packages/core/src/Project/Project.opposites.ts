import { cannotBeUndone, undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { ProjectId } from "./Project.id.ts"
import type { ProjectCreated } from "./ProjectCreate.command.ts"
import {
	ProjectArchive,
	ProjectDescribe,
	ProjectRename,
	ProjectRestore,
	ProjectSetLead,
	ProjectSetPriority,
	ProjectSetStart,
	ProjectSetStatus,
	ProjectSetTarget,
} from "./ProjectEdit.command.ts"
import type {
	ProjectArchived,
	ProjectDescribed,
	ProjectLeadSet,
	ProjectPrioritySet,
	ProjectPurged,
	ProjectRenamed,
	ProjectRestored,
	ProjectStartSet,
	ProjectStatusSet,
	ProjectTargetSet,
} from "./ProjectEdit.command.ts"

/** Each project event and what undoes it. A value goes back by the same command, from what it became to what was there. */
export const ProjectOpposites = {
	ProjectCreated: undoneBy(
		(_: ProjectCreated, project) => new ProjectArchive({ projectId: ProjectId.make(project) }),
	),
	ProjectArchived: undoneBy(
		(_: ProjectArchived, project) => new ProjectRestore({ projectId: ProjectId.make(project) }),
	),
	ProjectRestored: undoneBy(
		(_: ProjectRestored, project) => new ProjectArchive({ projectId: ProjectId.make(project) }),
	),
	ProjectPurged: cannotBeUndone(
		"A purged project is erased: only that it was there is kept, so nothing can bring it back.",
	),
	ProjectRenamed: undoneBy(
		(event: ProjectRenamed, project) =>
			new ProjectRename({
				projectId: ProjectId.make(project),
				was: event.to.box,
				title: event.from,
			}),
	),
	ProjectDescribed: undoneBy(
		(event: ProjectDescribed, project) =>
			new ProjectDescribe({
				projectId: ProjectId.make(project),
				was: event.to.box,
				description: event.from,
			}),
	),
	ProjectStatusSet: undoneBy(
		(event: ProjectStatusSet, project) =>
			new ProjectSetStatus({
				projectId: ProjectId.make(project),
				was: event.to,
				status: event.from,
			}),
	),
	ProjectPrioritySet: undoneBy(
		(event: ProjectPrioritySet, project) =>
			new ProjectSetPriority({
				projectId: ProjectId.make(project),
				was: event.to,
				priority: event.from,
			}),
	),
	ProjectStartSet: undoneBy(
		(event: ProjectStartSet, project) =>
			new ProjectSetStart({
				projectId: ProjectId.make(project),
				was: event.to,
				start: event.from,
			}),
	),
	ProjectTargetSet: undoneBy(
		(event: ProjectTargetSet, project) =>
			new ProjectSetTarget({
				projectId: ProjectId.make(project),
				was: event.to,
				target: event.from,
			}),
	),
	ProjectLeadSet: undoneBy(
		(event: ProjectLeadSet, project) =>
			new ProjectSetLead({
				projectId: ProjectId.make(project),
				was: event.to,
				lead: event.from,
			}),
	),
} satisfies Opposites<
	| ProjectCreated
	| ProjectArchived
	| ProjectRestored
	| ProjectPurged
	| ProjectRenamed
	| ProjectDescribed
	| ProjectStatusSet
	| ProjectPrioritySet
	| ProjectStartSet
	| ProjectTargetSet
	| ProjectLeadSet
>
