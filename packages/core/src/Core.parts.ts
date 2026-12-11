import { Agent } from "./Agent/Agent.aggregate.ts"
import { Agents, AgentsLive } from "./Agent/Agents.view.ts"
import { CoreOpposites } from "./Core.opposites.ts"
import { Counter } from "./Counter/Counter.aggregate.ts"
import { OpenTexts, OpenTextsLive } from "./OpenTexts.query.ts"
import type { Part } from "./Part.ts"
import { Directory, DirectoryLive } from "./Person/Directory.view.ts"
import { Person } from "./Person/Person.aggregate.ts"
import { Project } from "./Project/Project.aggregate.ts"
import { ProjectOpposites } from "./Project/Project.opposites.ts"
import {
	ProjectCards,
	ProjectCardsLive,
	ProjectCardStoreInMemory,
} from "./Project/ProjectCards.projection.ts"
import { ProjectCreation } from "./Project/ProjectCreation.decision.ts"
import { ProjectDetail, ProjectDetailLive } from "./Project/ProjectDetail.view.ts"
import { ProjectLeading } from "./Project/ProjectLeading.decision.ts"
import { Projects, ProjectsLive } from "./Project/Projects.view.ts"
import { WorkspaceProfile, WorkspaceProfileLive } from "./Workspace/WorkspaceProfile.view.ts"
import { WorkspaceSettings } from "./Workspace/WorkspaceSettings.aggregate.ts"

/** The settings of the whole install: who claimed it, and the prefix of task numbers. */
export const WorkspacePart = {
	name: "Workspace",
	aggregates: [WorkspaceSettings],
	opposites: { WorkspaceClaimed: CoreOpposites.WorkspaceClaimed },
	decisions: [],
	views: [WorkspaceProfile],
	projections: [],
	queries: [],
	commands: [],
	handlers: [WorkspaceProfileLive],
	stores: [],
} as const satisfies Part

/** The counter that hands out task numbers. Only decisions write it. */
export const CounterPart = {
	name: "Counter",
	aggregates: [Counter],
	opposites: { NumberTaken: CoreOpposites.NumberTaken },
	decisions: [],
	views: [],
	projections: [],
	queries: [],
	commands: [],
	handlers: [],
	stores: [],
} as const satisfies Part

/** The people of the workspace. */
export const PersonPart = {
	name: "Person",
	aggregates: [Person],
	opposites: { PersonJoined: CoreOpposites.PersonJoined },
	decisions: [],
	views: [Directory],
	projections: [],
	queries: [],
	commands: ["JoinWorkspace"],
	handlers: [DirectoryLive],
	stores: [],
} as const satisfies Part

/** The agents people connect. */
export const AgentPart = {
	name: "Agent",
	aggregates: [Agent],
	opposites: {
		AgentConnected: CoreOpposites.AgentConnected,
		AgentDisconnected: CoreOpposites.AgentDisconnected,
	},
	decisions: [],
	views: [Agents],
	projections: [],
	queries: [],
	commands: ["AgentConnect", "AgentDisconnect"],
	handlers: [AgentsLive],
	stores: [],
} as const satisfies Part

/** Projects, which any app's records may be in. */
export const ProjectPart = {
	name: "Project",
	aggregates: [Project],
	opposites: ProjectOpposites,
	decisions: [ProjectCreation, ProjectLeading],
	views: [Projects, ProjectDetail],
	projections: [ProjectCards],
	queries: [],
	commands: [
		"ProjectCreate",
		"ProjectRename",
		"ProjectDescribe",
		"ProjectSetStatus",
		"ProjectSetPriority",
		"ProjectSetLead",
		"ProjectSetStart",
		"ProjectSetTarget",
		"ProjectArchive",
		"ProjectRestore",
		"ProjectPurge",
	],
	handlers: [ProjectCardsLive, ProjectsLive, ProjectDetailLive],
	stores: [ProjectCardStoreInMemory],
} as const satisfies Part

/** Opening stored texts, for every record's sealed texts. */
export const TextsPart = {
	name: "Texts",
	aggregates: [],
	opposites: {},
	decisions: [],
	views: [],
	projections: [],
	queries: [OpenTexts],
	commands: [],
	handlers: [OpenTextsLive],
	stores: [],
} as const satisfies Part

/** The core, type by type: the first parts of every model. */
export const CoreParts = [
	WorkspacePart,
	CounterPart,
	PersonPart,
	AgentPart,
	ProjectPart,
	TextsPart,
] as const
