import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { ProjectId } from "./Project.id.ts"
import { ProjectCard } from "./ProjectCard.ts"
import { foldProjectCard } from "./ProjectCard.fold.ts"
import type { ProjectCardEvent } from "./ProjectCard.fold.ts"

const ProjectsState = Schema.Struct({ projects: Schema.Record(ProjectId, ProjectCard) })
type ProjectsState = typeof ProjectsState.Type

/** The list after one of a project's events: its card folded as every list folds it. */
const fold = (
	list: ProjectsState,
	event: ProjectCardEvent,
	{ source, at }: { readonly source: { readonly id: ProjectId }; readonly at: DateTime.Utc },
): ProjectsState => {
	const card = foldProjectCard(list.projects[source.id], source.id, event, at)
	return card === undefined ? list : { projects: { ...list.projects, [source.id]: card } }
}

/** Every project in the workspace, archived ones included. */
export class IssueProjects extends Domain.View("IssueProjects", {
	from: [IssueProject],
	key: Workspace,
	middleware: [Session],
	keyOf: { IssueProject: () => WORKSPACE },
	state: ProjectsState,
	initial: { projects: {} },
	evolve: {
		IssueProjectCreated: fold,
		IssueProjectRenamed: fold,
		IssueProjectDescribed: fold,
		IssueProjectStatusSet: fold,
		IssueProjectPrioritySet: fold,
		IssueProjectStartSet: fold,
		IssueProjectTargetSet: fold,
		IssueProjectLeadSet: fold,
		IssueProjectArchived: fold,
		IssueProjectRestored: fold,
	},
}) {}

export const IssueProjectsLive = IssueProjects.toLayer(Effect.succeed(Effect.fn(function* () {})))
