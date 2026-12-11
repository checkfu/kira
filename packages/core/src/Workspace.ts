import * as Schema from "effect/Schema"

export const Workspace = Schema.Literal("workspace")
export type Workspace = typeof Workspace.Type
export const WORKSPACE: Workspace = "workspace"

/** The prefix shown before a task's number. Chosen at claim once Workspace settings is built. */
export const TASK_PREFIX = "KIR"
