import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import type { Project } from "../../../core/src/Project/Project.aggregate.ts"
import { CoreParts } from "../../../core/src/Core.parts.ts"
import { listsOf } from "../../../core/src/Part.ts"

/** The core alone: the counter, people, agents and projects, and nothing of any app. */
export const lists = listsOf(CoreParts)

const live = (project: { readonly state: Domain.Aggregate.StateOf<typeof Project> }) =>
	project.state._tag === "Live" ? project.state : undefined

export class Core extends Domain.Model("Core", {
	aggregates: lists.aggregates,
	decisions: lists.decisions,
	views: lists.views,
	projections: lists.projections,
	queries: lists.queries,
	sometimes: {
		APersonIsActive: (core) => core.Person.some((person) => person.state._tag === "Active"),
		AnAgentIsConnected: (core) => core.Agent.some((agent) => agent.state._tag === "Connected"),
		AnAgentIsDisconnected: (core) =>
			core.Agent.some((agent) => agent.state._tag === "Disconnected"),
		AProjectIsLive: (core) => core.Project.some((project) => project.state._tag === "Live"),
		AProjectIsArchived: (core) => core.Project.some((project) => project.state._tag === "Archived"),
		AProjectIsPurged: (core) => core.Project.some((project) => project.state._tag === "Purged"),
		AProjectIsLed: (core) => core.Project.some((project) => (live(project)?.lead ?? null) !== null),
		AProjectIsInBacklog: (core) =>
			core.Project.some((project) => live(project)?.status === "backlog"),
		AProjectIsPlanned: (core) =>
			core.Project.some((project) => live(project)?.status === "planned"),
		AProjectIsStarted: (core) =>
			core.Project.some((project) => live(project)?.status === "started"),
		AProjectIsPaused: (core) => core.Project.some((project) => live(project)?.status === "paused"),
		AProjectIsCompleted: (core) =>
			core.Project.some((project) => live(project)?.status === "completed"),
		AProjectIsCanceled: (core) =>
			core.Project.some((project) => live(project)?.status === "canceled"),
	},
}) {}

/** What callers reach in the slice: the core's commands, and every view and query. */
export class CoreApi extends Domain.Api("CoreApi", {
	model: Core,
	commands: lists.commands,
}) {}

/** The slice's handlers, with its stores in memory. */
export const CoreInMemory = Layer.mergeAll(...lists.handlers).pipe(
	Layer.provide(Layer.mergeAll(...lists.stores)),
)

export const story = Story.make(Core, { layer: CoreInMemory })
