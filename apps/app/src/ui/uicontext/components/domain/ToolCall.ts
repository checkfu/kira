import { Schema } from "effect"
import { RunStatus } from "./Run.ts"

// One step an agent took with a tool, with no host: what it did, to what, and how it went.

export const ToolCallKind = /* @__PURE__ */ Schema.Literals([
	"read",
	"search",
	"list",
	"edit",
	"create",
	"delete",
	"run",
	"fetch",
	"browse",
	"think",
	"helper",
	"other",
])
export type ToolCallKind = typeof ToolCallKind.Type

const Step = {
	id: Schema.String,
	kind: ToolCallKind,
	/** what it acted on: a path, a command, a query, a URL */
	target: Schema.String,
	status: RunStatus,
	/** for an edit or a new file: lines added and removed */
	additions: Schema.optional(Schema.Finite),
	deletions: Schema.optional(Schema.Finite),
	/** milliseconds it took */
	duration: Schema.optional(Schema.Finite),
	/** what it printed or returned, shown under a failed call and when the row opens */
	output: Schema.optional(Schema.String),
	/** words in place of the kind's own, past tense: "Took a screenshot" */
	label: Schema.optional(Schema.String),
	/** what is said at the row's end once it is over, in place of how long it took */
	note: Schema.optional(Schema.String),
}
export const ToolCall = /* @__PURE__ */ Schema.Struct({
	...Step,
	/** for a helper the agent started: what the helper did, in order */
	steps: Schema.optional(Schema.Array(Schema.Struct(Step))),
})
export type ToolCall = typeof ToolCall.Type
