import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { ProjectId } from "./Project.id.ts"
import { ProjectCard } from "./ProjectCard.ts"

const ProjectsState = Schema.Struct({ projects: Schema.Record(ProjectId, ProjectCard) })
type ProjectsState = typeof ProjectsState.Type

const card = (id: ProjectId) => Optic.id<ProjectsState>().key("projects").at(id)

/** Every project in the workspace, archived ones included. */
export class IssueProjects extends Domain.View("IssueProjects", {
	from: [IssueProject],
	key: Workspace,
	middleware: [Session],
	keyOf: { IssueProject: () => WORKSPACE },
	state: ProjectsState,
	initial: { projects: {} },
	evolve: {
		IssueProjectCreated: (list, event, { source, at }) => ({
			projects: {
				...list.projects,
				[source.id]: {
					id: source.id,
					title: event.title,
					status: event.status,
					priority: event.priority,
					lead: event.lead,
					start: event.start,
					target: event.target,
					archived: false,
					createdAt: at,
					updatedAt: at,
				},
			},
		}),
		IssueProjectRenamed: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, title: event.to, updatedAt: at }))(list),
		IssueProjectDescribed: (list, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, updatedAt: at }))(list),
		IssueProjectStatusSet: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, status: event.to, updatedAt: at }))(list),
		IssueProjectPrioritySet: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, priority: event.to, updatedAt: at }))(list),
		IssueProjectStartSet: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, start: event.to, updatedAt: at }))(list),
		IssueProjectTargetSet: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, target: event.to, updatedAt: at }))(list),
		IssueProjectLeadSet: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, lead: event.to, updatedAt: at }))(list),
		IssueProjectArchived: (list, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, archived: true, updatedAt: at }))(list),
		IssueProjectRestored: (list, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, archived: false, updatedAt: at }))(list),
	},
}) {}

export const IssueProjectsLive = IssueProjects.toLayer(Effect.succeed(Effect.fn(function* () {})))
