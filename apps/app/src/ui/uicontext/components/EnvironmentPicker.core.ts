import { environmentBlock } from "./domain/Environment.ts"
import type { Device, Environment } from "./domain/Environment.ts"
import type { MenuEntry } from "./Menu.core.ts"
import type { environmentPickerLabels } from "./locale/en/environmentPicker.ts"

// Environment Picker's core, on any host: the menu a coding session's environment is picked from,
// its button's words, and what a pick asks for. Each environment says its repository and where it
// runs (the cloud or one of the person's devices); one still setting up, whose setup failed or whose
// device is offline shows why and can't be picked. "No environment" is offered when a session may
// only talk, and "New environment…" when the app can set one up. The browser (./EnvironmentPicker.ts)
// and a phone (./native/EnvironmentPicker.ts) draw it with their own Menu.

export type EnvironmentPickerKey = keyof typeof environmentPickerLabels
type Say = (key: EnvironmentPickerKey, vars?: Readonly<Record<string, string>>) => string

/** How many choices before the menu offers to find one by typing. */
export const FIND_FROM = 8

/** The radio value that stands for no environment. */
export const NO_ENVIRONMENT = "none"
/** The item that asks to set up a new one. */
export const NEW_ENVIRONMENT = "new"

const blockKey = {
	setting_up: "environmentPicker.settingUp",
	failed: "environmentPicker.failed",
	offline: "environmentPicker.offline",
} as const

/** Where it runs, in the reader's words: "Cloud", "On Studio Mac mini". */
export const whereWords = (
	env: Pick<Environment, "location" | "device">,
	devices: ReadonlyArray<Device>,
	say: Say,
): string =>
	env.location === "cloud"
		? say("environmentPicker.cloud")
		: say("environmentPicker.onDevice", {
				device: devices.find((d) => d.id === env.device)?.name ?? say("environmentPicker.aDevice"),
			})

/** The button's words: the environment's name, or "No environment". */
export const environmentLabel = (
	environments: ReadonlyArray<Environment>,
	value: string | null,
	say: Say,
): string =>
	(value === null ? undefined : environments.find((e) => e.id === value)?.name) ??
	say("environmentPicker.none")

export const environmentEntries = (
	o: {
		readonly environments: ReadonlyArray<Environment>
		readonly devices?: ReadonlyArray<Device> | undefined
		readonly value: string | null
		readonly allowNone?: boolean | undefined
		readonly canCreate?: boolean | undefined
		/** says where each one runs; off when all run in the same place */
		readonly showWhere?: boolean | undefined
	},
	say: Say,
): ReadonlyArray<MenuEntry> => {
	const devices = o.devices ?? []
	return [
		{
			_tag: "Radio",
			group: "environment",
			label: say("environmentPicker.environment"),
			value: o.value ?? NO_ENVIRONMENT,
			options: [
				...(o.allowNone === true
					? [
							{
								value: NO_ENVIRONMENT,
								label: say("environmentPicker.none"),
								description: say("environmentPicker.noneHint"),
							},
						]
					: []),
				...o.environments.map((env) => {
					const block = environmentBlock(env, devices)
					return {
						value: env.id,
						label: env.name,
						description: [
							env.name === env.repo ? null : env.repo,
							o.showWhere === false ? null : whereWords(env, devices, say),
							block === null ? null : say(blockKey[block]),
						]
							.filter((w): w is string => w !== null)
							.join(" · "),
						...(block === null ? {} : { disabled: true }),
					}
				}),
			],
		},
		...(o.canCreate === true
			? [
					{ _tag: "Separator" as const },
					{ _tag: "Item" as const, value: NEW_ENVIRONMENT, label: say("environmentPicker.new") },
				]
			: []),
	]
}

/** What a radio pick asks for: an environment's id, null for none, or undefined when it can't be picked. */
export const environmentPicked = (
	o: {
		readonly environments: ReadonlyArray<Environment>
		readonly devices?: ReadonlyArray<Device> | undefined
	},
	value: string,
): string | null | undefined => {
	if (value === NO_ENVIRONMENT) {
		return null
	}
	const env = o.environments.find((e) => e.id === value)
	return env === undefined || environmentBlock(env, o.devices ?? []) !== null ? undefined : env.id
}
