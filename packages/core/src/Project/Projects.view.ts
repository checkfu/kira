import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import { Session } from "../Session.middleware.ts"
import { Workspace, WORKSPACE } from "../Workspace.ts"
import { Project } from "./Project.aggregate.ts"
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
export class Projects extends Domain.View("Projects", {
	from: [Project],
	key: Workspace,
	middleware: [Session],
	keyOf: { Project: () => WORKSPACE },
	state: ProjectsState,
	initial: { projects: {} },
	evolve: {
		ProjectCreated: fold,
		ProjectRenamed: fold,
		ProjectDescribed: fold,
		ProjectStatusSet: fold,
		ProjectPrioritySet: fold,
		ProjectStartSet: fold,
		ProjectTargetSet: fold,
		ProjectLeadSet: fold,
		ProjectArchived: fold,
		ProjectRestored: fold,
		ProjectPurged: (list, _, { source }) => ({
			projects: Object.fromEntries(
				Object.entries(list.projects).filter(([id]) => id !== source.id),
			),
		}),
	},
}) {}

export const ProjectsLive = Projects.toLayer(Effect.succeed(Effect.fn(function* () {})))
