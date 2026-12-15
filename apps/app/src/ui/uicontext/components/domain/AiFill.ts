import { Schema } from "effect"

// How an AI property fills its cells: the schema alone, so every record piece can carry it without
// the rest of domain/AiProperty.ts.

export const AiPreset = /* @__PURE__ */ Schema.Literals([
	"summary",
	"keywords",
	"translate",
	"custom",
])
export type AiPreset = typeof AiPreset.Type

/** How an AI property fills its cells. On `Property.ai`; a property without it is typed by people. */
export const AiFill = /* @__PURE__ */ Schema.Struct({
	preset: AiPreset,
	/** custom: what to write ("One line on the risk"); translate: the language ("Spanish") */
	prompt: Schema.optional(Schema.String),
	/** paused: a changed input marks the cell outdated instead of writing it again */
	paused: Schema.optional(Schema.Boolean),
	/** the property keys it reads ("title" for the title); the title and every typed property by default */
	inputs: Schema.optional(Schema.Array(Schema.String)),
})
export type AiFill = typeof AiFill.Type
