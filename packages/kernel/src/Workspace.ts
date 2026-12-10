import * as Schema from "effect/Schema"

export const Workspace = Schema.Literal("workspace")
export type Workspace = typeof Workspace.Type
export const WORKSPACE: Workspace = "workspace"
