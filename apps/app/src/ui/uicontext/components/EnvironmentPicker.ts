import type { Html } from "effect/ui/html"
import type { Device, Environment } from "./domain/Environment.ts"
import { Menu } from "./Menu.ts"
import { only } from "./Emit.ts"
import { labels } from "./Locale.ts"
import { environmentPickerLabels } from "./locale/en/environmentPicker.ts"
import {
	environmentEntries,
	environmentLabel,
	environmentPicked,
	NEW_ENVIRONMENT,
	FIND_FROM,
} from "./EnvironmentPicker.core.ts"

const { t } = labels(environmentPickerLabels)

// Environment Picker: where a coding session runs. The button names the environment; the menu lists
// each with its repository and where it runs (the cloud, or one of your devices), marks one still
// setting up, whose setup failed or whose device is offline, and can offer "No environment" for a
// session that only talks and "New environment…" to set one up. Sits beside the Agent Picker in a new
// session's footer. The choice is the caller's: `value` is the environment's id or null, `onChange`
// asks for another, `onCreate` asks to set up a new one (the app shows its own repository search).
//
//   EnvironmentPicker(h, { environments, value: model.env, onChange: (id) => Msg.PickedEnv({ id }), onCreate: Msg.NewEnv() })

export interface EnvironmentPickerOptions<M> {
	readonly key?: string
	readonly environments: ReadonlyArray<Environment>
	/** the devices environments run on, for their names and whether they're online */
	readonly devices?: ReadonlyArray<Device>
	/** the environment's id, or null for none */
	readonly value: string | null
	readonly onChange: (id: string | null) => M
	/** offers "No environment": the session only talks */
	readonly allowNone?: boolean
	/** offers "New environment…" */
	readonly onCreate?: M
	/** says where each one runs ("Cloud", "On Studio Mac mini"); off when all run in the same place */
	readonly showWhere?: boolean
	/** "sm" in a composer, "md" beside a title */
	readonly size?: "sm" | "md"
	readonly disabled?: boolean
}

export const EnvironmentPicker = <M>(h: Html.H<M>, o: EnvironmentPickerOptions<M>) => {
	const say = (key: Parameters<typeof t>[1], vars?: Readonly<Record<string, string>>) =>
		t(h, key, vars)
	return Menu(h, {
		...(o.key === undefined ? {} : { key: o.key }),
		props: {
			label: environmentLabel(o.environments, o.value, say),
			title: t(h, "environmentPicker.environment"),
			emphasis: "ghost",
			size: o.size ?? "sm",
			// one choice among them: taking it shuts the list
			closeOnPick: true,
			...(o.disabled === true ? { disabled: true } : {}),
			entries: environmentEntries(
				{
					environments: o.environments,
					devices: o.devices,
					value: o.value,
					allowNone: o.allowNone,
					canCreate: o.onCreate !== undefined,
					showWhere: o.showWhere,
				},
				say,
			),
			// a long list is found by typing
			...(o.environments.length >= FIND_FROM
				? {
						search: {
							placeholder: t(h, "environmentPicker.find"),
							empty: t(h, "environmentPicker.noMatch"),
						},
					}
				: {}),
		},
		onEmit: only({
			RequestedPickRadio: ({ value }) => {
				const id = environmentPicked(o, value)
				return id === undefined || id === o.value ? undefined : o.onChange(id)
			},
			RequestedPick: ({ value }) => (value === NEW_ENVIRONMENT ? o.onCreate : undefined),
		}),
	})
}
