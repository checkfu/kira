import * as Schema from "effect/Schema"

export const Workspace = Schema.Literal("workspace")
export type Workspace = typeof Workspace.Type
export const WORKSPACE: Workspace = "workspace"

/** The letters before a task's number, such as KIR in KIR-12: chosen when the workspace is claimed. */
export const TaskPrefix = Schema.String.check(Schema.isPattern(/^[A-Z]{1,5}$/u))
export type TaskPrefix = typeof TaskPrefix.Type

/** The prefix of a workspace claimed before it could choose one. */
export const FIRST_PREFIX: TaskPrefix = "KIR"

/** How people name a task: the workspace's prefix and the task's number, such as KIR-12. */
export const keyOfTask = (prefix: TaskPrefix, number: number) => `${prefix}-${number}`

/** The number a key names: "KIR-12", or "12" alone. Any prefix is read, so an old link still finds its task. */
export const numberOfKey = (key: string) => {
	const digits = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key.trim())?.[1]
	return digits === undefined ? undefined : Number(digits)
}
