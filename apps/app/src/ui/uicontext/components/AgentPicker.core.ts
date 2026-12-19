import { effortsOf, hasFast, tuned } from "./domain/AgentDefault.ts"
import type { AgentChoice, Effort, ModelTuning } from "./domain/AgentDefault.ts"
import type { MenuEntry } from "./Menu.core.ts"
import type { agentPickerLabels } from "./locale/en/agentPicker.ts"

// Agent Picker's core, on any host: the menu a coding session's agent, model, effort and fast mode
// are picked from, the button's words, and the choice a pick asks for. A model lists only the effort
// levels it takes and shows Fast mode only when it has one; changing the model keeps what the new one
// takes and drops the rest (`tuned`). The browser (./AgentPicker.ts) and a phone (./native/AgentPicker.ts)
// draw it with their own Menu.

/** A model to pick: what it takes (`efforts`, `fast`), its name and a line on what it's for or costs. */
export interface AgentPickerModel extends ModelTuning {
	readonly name: string
	readonly description?: string | undefined
}

/** An agent (a harness) to pick: "Studio agent", "Terminal agent". */
export interface AgentPickerAgent {
	readonly id: string
	readonly name: string
	readonly description?: string | undefined
}

export type AgentPickerKey = keyof typeof agentPickerLabels
type Say = (key: AgentPickerKey, vars?: Readonly<Record<string, string>>) => string

export const effortKey = (e: Effort): AgentPickerKey => `agentPicker.effort.${e}`

/** The button's words: "Quill 4 · High effort · Fast"; `short` (a phone's narrow row) drops "effort": "Quill 4 · High · Fast". */
export const agentPickerLabel = (
	models: ReadonlyArray<AgentPickerModel>,
	value: AgentChoice,
	say: Say,
	short = false,
): string =>
	[
		models.find((m) => m.id === value.model)?.name ?? value.model,
		value.effort === "default"
			? null
			: short
				? say(effortKey(value.effort))
				: say("agentPicker.effortOf", { effort: say(effortKey(value.effort)) }),
		value.fast && hasFast(models, value.model) ? say("agentPicker.fastShort") : null,
	]
		.filter((w): w is string => w !== null && w !== "")
		.join(" · ")

/** The menu: the agent (when there's a choice and it may change), the model, its efforts, its fast mode. */
export const agentPickerEntries = (
	o: {
		readonly models: ReadonlyArray<AgentPickerModel>
		readonly agents?: ReadonlyArray<AgentPickerAgent> | undefined
		readonly value: AgentChoice
	},
	say: Say,
): ReadonlyArray<MenuEntry> => {
	const efforts = effortsOf(o.models, o.value.model)
	const agents = o.agents ?? []
	return [
		...(agents.length > 1
			? [
					{
						_tag: "Radio" as const,
						group: "agent",
						label: say("agentPicker.agent"),
						value: o.value.harness,
						options: agents.map((a) => ({
							value: a.id,
							label: a.name,
							...(a.description === undefined ? {} : { description: a.description }),
						})),
					},
					{ _tag: "Separator" as const },
				]
			: []),
		{
			_tag: "Radio" as const,
			group: "model",
			label: say("agentPicker.model"),
			value: o.value.model,
			options: o.models.map((m) => ({
				value: m.id,
				label: m.name,
				...(m.description === undefined ? {} : { description: m.description }),
			})),
		},
		...(efforts.length > 1
			? [
					{ _tag: "Separator" as const },
					{
						_tag: "Radio" as const,
						group: "effort",
						label: say("agentPicker.effort"),
						value: o.value.effort,
						options: efforts.map((e) => ({ value: e, label: say(effortKey(e)) })),
					},
				]
			: []),
		...(hasFast(o.models, o.value.model)
			? [
					{ _tag: "Separator" as const },
					{
						_tag: "Checkbox" as const,
						value: "fast",
						label: say("agentPicker.fast"),
						description: say("agentPicker.fastHint"),
						checked: o.value.fast,
					},
				]
			: []),
	]
}

/** The choice with the effort picked, when the model offers it; else as it was. */
const effortPicked = (value: AgentChoice, offered: ReadonlyArray<Effort>, picked: string) => {
	const effort = offered.find((each) => each === picked)
	return effort === undefined ? value : { ...value, effort }
}

/** The choice a pick asks for, kept to what its model takes; null when the pick changes nothing. */
export const agentPicked = (
	models: ReadonlyArray<AgentPickerModel>,
	value: AgentChoice,
	pick: { readonly group: string; readonly value: string } | { readonly fast: boolean },
): AgentChoice | null => {
	const next: AgentChoice =
		"fast" in pick
			? { ...value, fast: pick.fast }
			: pick.group === "agent"
				? { ...value, harness: pick.value }
				: pick.group === "model" && models.some((m) => m.id === pick.value)
					? { ...value, model: pick.value }
					: pick.group === "effort"
						? effortPicked(value, effortsOf(models, value.model), pick.value)
						: value
	const kept = { ...next, ...tuned(models, next.model, next.effort, next.fast) }
	return kept.harness === value.harness &&
		kept.model === value.model &&
		kept.effort === value.effort &&
		kept.fast === value.fast
		? null
		: kept
}
