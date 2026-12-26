import type { Html } from "effect/ui/html"
import type { AgentChoice } from "./domain/AgentDefault.ts"
import { Menu } from "./Menu.ts"
import { only } from "./Emit.ts"
import { labels } from "./Locale.ts"
import { agentPickerLabels } from "./locale/en/agentPicker.ts"
import { agentPicked, agentPickerEntries, agentPickerLabel } from "./AgentPicker.core.ts"
import type { AgentPickerAgent, AgentPickerModel } from "./AgentPicker.core.ts"

export type { AgentPickerAgent, AgentPickerModel } from "./AgentPicker.core.ts"

const { t } = labels(agentPickerLabels)

// Agent Picker: what a coding session runs on, in one button: the agent, the model, how hard it
// thinks (only the levels that model takes) and its fast mode (only where it has one). The button
// reads "Quill 4 · High effort · Fast"; the menu ticks each. Put it in the Composer's `tools` slot or
// a new session's footer. The choice is the caller's: `value` is the current one, `onChange` asks for
// the next, already kept to what its model takes. Leave `agents` out (or give one) once a session has
// started and its agent can't change.
//
//   AgentPicker(h, { models, agents, value: model.choice, onChange: (choice) => Msg.PickedAgent({ choice }) })

export interface AgentPickerOptions<M> {
	/** names the picker among others in the same view */
	readonly key?: string
	readonly models: ReadonlyArray<AgentPickerModel>
	readonly agents?: ReadonlyArray<AgentPickerAgent>
	readonly value: AgentChoice
	readonly onChange: (choice: AgentChoice) => M
	/** "sm" in a composer, "md" beside a title */
	readonly size?: "sm" | "md"
	readonly disabled?: boolean
}

export const AgentPicker = <M>(h: Html.H<M>, o: AgentPickerOptions<M>) => {
	const say = (key: Parameters<typeof t>[1], vars?: Readonly<Record<string, string>>) =>
		t(h, key, vars)
	const changed = (pick: Parameters<typeof agentPicked>[2]) => {
		const next = agentPicked(o.models, o.value, pick)
		return next === null ? undefined : o.onChange(next)
	}
	const entries = agentPickerEntries({ models: o.models, agents: o.agents, value: o.value }, say)
	return Menu(h, {
		...(o.key === undefined ? {} : { key: o.key }),
		props: {
			label: agentPickerLabel(o.models, o.value, say),
			title: t(h, "agentPicker.model"),
			emphasis: "ghost",
			size: o.size ?? "sm",
			...(o.disabled === true ? { disabled: true } : {}),
			// one list is one pick; with more of them it stays open for the next
			closeOnPick: entries.length === 1,
			entries,
		},
		onEmit: only({
			RequestedPickRadio: ({ group, value }) => changed({ group, value }),
			RequestedToggle: ({ value, checked }) =>
				value === "fast" ? changed({ fast: checked }) : undefined,
		}),
	})
}
