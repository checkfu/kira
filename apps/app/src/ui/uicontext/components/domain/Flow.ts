import { Schema } from "effect"

// The kinds of step a workflow is made of, for the flow diagram and for any host that lists a
// workflow's steps.

/** What a step is: the trigger, an app's action or search, or one of the product's own tools. */
export const FlowStepKind = /* @__PURE__ */ Schema.Literals([
	"trigger",
	"action",
	"search",
	"filter",
	"paths",
	"loop",
	"delay",
	"formatter",
	"code",
	"approval",
	"ai",
])
export type FlowStepKind = typeof FlowStepKind.Type

/**
 * Steps that call out and can fail: an app's action or search, code, AI. Each may carry one error
 * handler, a path that runs in place of the steps after it when it fails. The run ends there, handled.
 */
export const handlesErrors = (kind: FlowStepKind) =>
	kind === "action" || kind === "search" || kind === "code" || kind === "ai"

/** The sequence a step lives in: the main column, or a path by its id. */
export const ROOT = "root"
