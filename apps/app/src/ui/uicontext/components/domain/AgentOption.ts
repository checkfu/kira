import { Schema } from "effect"

// What an agent or a step is shown with, and the choices a setting offers: host-free, for every view.

/** An agent's picture: an image, an emoji, or (when neither is given) its initials on a hue fixed by its id. */
export const AgentPicture = /* @__PURE__ */ Schema.Struct({
	src: Schema.optional(Schema.String),
	emoji: Schema.optional(Schema.String),
})
export type AgentPicture = typeof AgentPicture.Type

export const AgentOption = /* @__PURE__ */ Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	/** shown beside it: "3x tasks", "Fast" */
	note: Schema.optional(Schema.String),
	/** a line under a radio: what choosing it does */
	description: Schema.optional(Schema.String),
	/** why it can't be chosen: "Restricted by your admin" */
	disabled: Schema.optional(Schema.String),
})
export type AgentOption = typeof AgentOption.Type
