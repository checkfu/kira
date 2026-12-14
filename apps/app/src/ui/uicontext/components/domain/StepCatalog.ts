import { Schema } from "effect"
import { AgentPicture } from "./AgentOption.ts"

// The apps a workflow step can use, and what each can do: the catalog a step is chosen from, on any host.

export const StepPickerEventKind = /* @__PURE__ */ Schema.Literals(["trigger", "action", "search"])
export type StepPickerEventKind = typeof StepPickerEventKind.Type

export const StepPickerEvent = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** what it does, as a person says it: "New form response", "Send message" */
	label: Schema.String,
	kind: StepPickerEventKind,
	/** a line under it: "Starts when someone submits the form." */
	description: Schema.optional(Schema.String),
	/** why it can't be used here: "Your plan doesn't include premium apps" */
	disabled: Schema.optional(Schema.String),
})
export type StepPickerEvent = typeof StepPickerEvent.Type

export const StepPickerApp = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** where it's listed: "Communication", "Sales and CRM" */
	category: Schema.String,
	description: Schema.optional(Schema.String),
	picture: Schema.optional(AgentPicture),
	/** a step the product provides (filter, paths, delay), listed first as a built-in tool */
	builtIn: Schema.optional(Schema.Boolean),
	/** why the whole app can't be used: "Blocked by your admin" */
	disabled: Schema.optional(Schema.String),
	events: Schema.Array(StepPickerEvent),
})
export type StepPickerApp = typeof StepPickerApp.Type
