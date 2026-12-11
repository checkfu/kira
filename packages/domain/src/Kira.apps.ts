import { CodeSession } from "../../code/src/CodeSession.aggregate.ts"
import { CodeSessionOpposites } from "../../code/src/CodeSession.opposites.ts"
import { Agent } from "../../core/src/Agent/Agent.aggregate.ts"
import { CoreOpposites } from "../../core/src/Core.opposites.ts"
import { Counter } from "../../core/src/Counter/Counter.aggregate.ts"
import { Person } from "../../core/src/Person/Person.aggregate.ts"
import { Project } from "../../core/src/Project/Project.aggregate.ts"
import { ProjectOpposites } from "../../core/src/Project/Project.opposites.ts"
import { WorkspaceSettings } from "../../core/src/Workspace/WorkspaceSettings.aggregate.ts"
import { Task } from "../../tasks/src/Task.aggregate.ts"
import { TaskOpposites } from "../../tasks/src/Task.opposites.ts"

/**
 * The core's records and every app's, in one list: the model holds these, and
 * the core's generated parts (History's sources) are made from it. An app
 * added here is in History with nothing else to write.
 */
export const KiraAggregates = [
	WorkspaceSettings,
	Counter,
	Person,
	Agent,
	Task,
	Project,
	CodeSession,
] as const

/** Every event's opposite, from the core and every app. */
export const KiraOpposites = {
	...CoreOpposites,
	...TaskOpposites,
	...ProjectOpposites,
	...CodeSessionOpposites,
}
