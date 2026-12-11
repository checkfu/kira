import { CodeApp } from "../../code/src/Code.app.ts"
import { CoreParts } from "../../core/src/Core.parts.ts"
import { listsOf } from "../../core/src/Part.ts"
import { TasksApp } from "../../tasks/src/Tasks.app.ts"

/**
 * Every app, in one list. Each gets a slice of its own to be proved on
 * (EveryAppHasASlice, in test/slices).
 */
export const KiraApps = [TasksApp, CodeApp] as const

/**
 * The core's types and every app: the model is made from this list, and so
 * are the core's generated parts (History's sources, undo's opposites). An
 * app added here is in the model and in History with nothing else to write.
 */
export const KiraParts = [...CoreParts, ...KiraApps] as const

/** The lists of the whole model. */
export const KiraLists = listsOf(KiraParts)

/** Every record of the model, the core's first. */
export const KiraAggregates = KiraLists.aggregates

/** Every event's opposite, from the core and every app. */
export const KiraOpposites = KiraLists.opposites
