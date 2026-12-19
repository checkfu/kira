import { Schema } from "effect"

// Where a new agent session starts: the agent, its model, how hard it thinks (effort) and whether it
// runs in fast mode. A person sets their own default and an admin sets each repository's; a new session
// starts on the person's, else the repository's, else the first model listed. A model says which effort
// levels it takes and whether it has a fast mode; a choice keeps only what its model takes. No host.

/** How hard the agent thinks before it acts. "default" leaves it to the agent. */
export const Effort = /* @__PURE__ */ Schema.Literals([
	"default",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
])
export type Effort = typeof Effort.Type
export const effortName: Record<Effort, string> = {
	default: "Default",
	low: "Low",
	medium: "Medium",
	high: "High",
	xhigh: "Extra high",
	max: "Max",
}

/** What a model takes: its effort levels (none listed: only Default) and whether it has a fast mode. */
export interface ModelTuning {
	readonly id: string
	readonly efforts?: ReadonlyArray<Effort> | undefined
	readonly fast?: boolean | undefined
}

/** An agent and model with its effort and fast mode: what a session runs with. */
export const AgentChoice = /* @__PURE__ */ Schema.Struct({
	harness: Schema.String,
	model: Schema.String,
	effort: Effort,
	fast: Schema.Boolean,
})
export type AgentChoice = typeof AgentChoice.Type

/** A default: the person's own, or a repository's. */
export const DefaultAgent = /* @__PURE__ */ Schema.Struct({
	scope: Schema.Literals(["person", "repo"]),
	repo: Schema.optional(Schema.String),
	harness: Schema.String,
	model: Schema.String,
	effort: Effort,
	fast: Schema.Boolean,
})
export type DefaultAgent = typeof DefaultAgent.Type

/** The levels a picker offers for a model: Default always, then what the model takes. */
export const effortsOf = (
	list: ReadonlyArray<ModelTuning>,
	model: string,
): ReadonlyArray<Effort> => [
	"default",
	...(list.find((m) => m.id === model)?.efforts ?? []).filter((e) => e !== "default"),
]

export const hasFast = (list: ReadonlyArray<ModelTuning>, model: string): boolean =>
	list.find((m) => m.id === model)?.fast === true

/** An effort and speed a model can take. */
interface Tuning {
	readonly effort: Effort
	readonly fast: boolean
}

/** The effort and fast mode kept when the model changes: what the new model takes, else Default and off. */
export const tuned = (
	list: ReadonlyArray<ModelTuning>,
	model: string,
	effort: Effort,
	fast: boolean,
): Tuning => ({
	effort: effortsOf(list, model).includes(effort) ? effort : "default",
	fast: fast && hasFast(list, model),
})

/** Where a default came from: the person's, the repository's, or none (the first model). */
export type ChoiceSource = "person" | "repo" | "first"

/** A person's default, or a repository's. */
export const defaultOf = (
	defaults: ReadonlyArray<DefaultAgent>,
	scope: "person" | "repo",
	repo?: string,
): DefaultAgent | undefined =>
	defaults.find((d) => d.scope === scope && (scope === "person" || d.repo === repo))

/** A choice in words: "Studio agent · Quill 4 · High effort · Fast". The agent is left out when there's only one. */
export const choiceWords = (
	choice: AgentChoice,
	names: {
		readonly model: (id: string) => string
		readonly harness?: ((id: string) => string) | undefined
	},
): string =>
	[
		names.harness?.(choice.harness),
		names.model(choice.model),
		choice.effort === "default" ? null : `${effortName[choice.effort]} effort`,
		choice.fast ? "Fast" : null,
	]
		.filter((w): w is string => w !== undefined && w !== null && w !== "")
		.join(" · ")
