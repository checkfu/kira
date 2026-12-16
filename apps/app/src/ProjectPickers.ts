import type { HostThing } from "./CodeRun.ts"
import type { Html } from "effect/ui/html"
import { Schema } from "effect"
import type { Day } from "@kira/board/Values"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { dayPicker, NONE, PropertyPickers } from "./PropertyPickers.ts"
import type { PickerMessages, PickersAccess } from "./PropertyPickers.ts"
import type { Person, Priority } from "./Issue.ts"
import { assigneeField, priorityField } from "./fields.ts"
import { membersOf, ProjectStatus, reviewBotsOf, vaultsOf } from "@kira/board/Projects"
import { MergeMethod, STANDARD_MERGE } from "@kira/board/PullMerge"
import type { ProjectChange } from "./Project.ts"
import { PROJECT_STATUSES, projectRing, projectStatusLabel } from "./Project.ts"
import { plural } from "./Plural.ts"

const isMergeMethod = Schema.is(MergeMethod)

export const ProjectPickerKey = Schema.Literals([
	"status",
	"priority",
	"lead",
	"members",
	"environment",
	"vaults",
	"session_hours",
	"review_tells",
	"review_bots",
	"merge_method",
])
export type ProjectPickerKey = typeof ProjectPickerKey.Type

export const ProjectPickerState = Schema.NullOr(
	Schema.Struct({ key: ProjectPickerKey, query: Schema.String }),
)
export type ProjectPickerState = typeof ProjectPickerState.Type
export const closedProjectPicker: ProjectPickerState = null
export const openProjectPicker = (key: ProjectPickerKey): ProjectPickerState => ({ key, query: "" })

export const projectStatusField: Property = {
	key: "status",
	label: "Status",
	kind: "select",
	required: true,
	options: PROJECT_STATUSES.map((status) => ({
		value: status,
		label: projectStatusLabel[status],
		glyph: projectRing(status),
	})),
}

export const leadField = (people: ReadonlyArray<Person>): Property => ({
	...assigneeField(people),
	key: "lead",
	label: "Lead",
	empty: "No lead",
})

/** The people in a project beside its lead, as its field: one is added from the people, and picked again to leave. */
export const membersField = (people: ReadonlyArray<Person>): Property => ({
	...assigneeField(people),
	key: "members",
	label: "Members",
	kind: "multiSelect",
	empty: "No members",
})

const decodeStatus = Schema.decodeUnknownOption(ProjectStatus)
const decodePriority = Schema.decodeUnknownOption(
	Schema.Literals(["urgent", "high", "medium", "low", "none"]),
)

/** The host's environments, as a project's field: none is Kira's own. */
export const environmentField = (environments: ReadonlyArray<HostThing>): Property => ({
	key: "environment",
	label: "Code runs on",
	kind: "select",
	empty: "The standard set-up",
	options: environments.map((environment) => ({ value: environment.id, label: environment.name })),
})

/** The host's vaults, as a project's field: the secrets its sessions get. */
export const vaultsField = (vaults: ReadonlyArray<HostThing>): Property => ({
	key: "vaults",
	label: "Passwords and keys",
	kind: "multiSelect",
	empty: "None",
	options: vaults.map((vault) => ({ value: vault.id, label: vault.name })),
})

/** The hours a coding session may work, as a project's field: none picked is the standard hour. */
export const SESSION_HOURS_CHOICES = [1, 2, 4, 8, 24, 72] as const
export const hoursWords = (hours: number): string =>
	hours % 24 === 0 && hours >= 24
		? `${hours / 24} ${hours === 24 ? "day" : "days"}`
		: plural(hours, "hour")
export const sessionHoursField: Property = {
	key: "session_hours",
	label: "Time limit",
	kind: "select",
	empty: "1 hour",
	options: SESSION_HOURS_CHOICES.map((hours) => ({
		value: String(hours),
		label: hoursWords(hours),
	})),
}

/** What happens when a review asks for changes or checks fail, as a project's field: none picked asks. */
export const reviewTellsField: Property = {
	key: "review_tells",
	label: "Reviews and failed checks",
	kind: "select",
	empty: "Ask me",
	options: [
		{ value: "ask", label: "Ask me" },
		{ value: "agent", label: "Tell the agent" },
	],
}

/** How a project's pull requests are merged from Kira, as its field: none picked is squash. */
export const mergeMethodField: Property = {
	key: "merge_method",
	label: "Merge method",
	kind: "select",
	empty: "Squash",
	options: [
		{ value: "squash", label: "Squash" },
		{ value: "merge", label: "Merge commit" },
		{ value: "rebase", label: "Rebase" },
	],
}

/** The bots a project listens to, as its field: one is added from what it wrote, and picked here to take it away. */
export const reviewBotsField = (bots: ReadonlyArray<string>): Property => ({
	key: "review_bots",
	label: "Bots it listens to",
	kind: "multiSelect",
	empty: "None",
	options: bots.map((bot) => ({ value: bot, label: bot })),
})

/**
 * A pick, as the change it makes. `vaults` is what the project holds now: a
 * vault picked is added to them, or taken away when it was there. `bots` is those it listens to.
 */
export const pickedProjectChange = (
	picking: ProjectPickerKey | null,
	value: string,
	vaults: string | null = null,
	bots: string | null = null,
	members: string | null = null,
): ProjectChange | undefined => {
	if (picking === "members") {
		const held = membersOf(members)
		const next = held.includes(value) ? held.filter((each) => each !== value) : [...held, value]
		return { members: next.length === 0 ? null : next.join(" ") }
	}
	if (picking === "review_tells") {
		return { review_tells: value === "agent" ? "agent" : null }
	}
	if (picking === "merge_method") {
		return isMergeMethod(value)
			? { merge_method: value === STANDARD_MERGE ? null : value }
			: undefined
	}
	if (picking === "review_bots") {
		const left = reviewBotsOf(bots).filter((each) => each !== value)
		return { review_bots: left.length === 0 ? null : left.join(" ") }
	}
	if (picking === "environment") {
		return { environment: value === NONE ? null : value }
	}
	if (picking === "session_hours") {
		const hours = Number(value)
		return value === NONE
			? { session_hours: null }
			: SESSION_HOURS_CHOICES.some((each) => each === hours)
				? { session_hours: hours === 1 ? null : hours }
				: undefined
	}
	if (picking === "vaults") {
		const held = vaultsOf(vaults)
		const next = held.includes(value) ? held.filter((each) => each !== value) : [...held, value]
		return { vaults: next.length === 0 ? null : next.join(" ") }
	}
	if (picking === "status") {
		const status = decodeStatus(value)
		return status._tag === "Some" ? { status: status.value } : undefined
	}
	if (picking === "priority") {
		const priority = decodePriority(value === NONE ? "none" : value)
		return priority._tag === "Some" ? { priority: priority.value } : undefined
	}
	if (picking === "lead") {
		return { lead: value === NONE ? null : value }
	}
	return undefined
}

export interface ProjectPickerMessages<M> extends PickerMessages<ProjectPickerKey, M> {
	readonly dated: (key: "start" | "target", day: Day | null) => M
}

/** A project's status, priority and lead as menus, and its start and target as day pickers. */
export const ProjectPickers = <M>(
	h: Html.H<M>,
	options: {
		readonly status: ProjectStatus
		readonly priority: Priority
		readonly lead: string | null
		/** who is in it beside its lead: their emails, a space between each */
		readonly members?: string | null
		readonly start: Day | null
		readonly target: Day | null
		readonly people: ReadonlyArray<Person>
		readonly state: ProjectPickerState
		readonly messages: ProjectPickerMessages<M>
		readonly look: "chips" | "rows"
		/**
		 * Where its sessions run on the agents' host and the secrets they get,
		 * with what the host has to pick from; left out where no host is set up.
		 */
		readonly host?: {
			readonly environment: string | null
			readonly vaults: string | null
			/** how long a session may work before it is ended; null is the standard hour */
			readonly sessionHours?: number | null
			readonly reviewTells?: "agent" | null
			readonly reviewBots?: string | null
			readonly mergeMethod?: MergeMethod | null
			readonly environments: ReadonlyArray<HostThing>
			readonly vaultsToPick: ReadonlyArray<HostThing>
		}
		/** left out, they take a change; an archived project's only read, until Restore */
		readonly access?: PickersAccess
		/** which of them this is, on a page that draws them in two places */
		readonly place?: string
		/**
		 * Which rows it draws: the project's own properties, the settings its coding sessions run by
		 * (the host's), or both. A page keeps the settings apart from the properties.
		 */
		readonly parts?: "all" | "properties" | "host"
	},
) => {
	const { messages, look, host, access, place } = options
	const parts = options.parts ?? "all"
	const dateButton = (key: "start" | "target", day: Day | null, empty: string) =>
		dayPicker(h, {
			key: place === undefined ? key : `${key}-${place}`,
			label: key === "start" ? "Start date" : "Target date",
			icon: key === "start" ? "calendar" : "target",
			day,
			empty,
			look,
			picked: (picked) => messages.dated(key, picked),
			...(access === undefined ? {} : { access }),
		})

	const properties = [
		{
			key: "status" as const,
			field: projectStatusField,
			value: options.status,
			empty: "Status",
			unset: { _tag: "Dashes" } as const,
		},
		{
			key: "priority" as const,
			field: priorityField,
			value: options.priority,
			current: options.priority === "none" ? null : options.priority,
			empty: "Priority",
			// none reads as an issue's does
			unset: { _tag: "Bars" } as const,
		},
		{
			key: "lead" as const,
			field: leadField(options.people),
			value: options.lead ?? "",
			empty: "Lead",
			unset: { _tag: "Person" } as const,
		},
		{
			key: "members" as const,
			field: membersField(options.people),
			value: options.members ?? "",
			values: membersOf(options.members),
			empty: "none",
			// said in front of them, so the lead's pill and the members' are told apart
			lead: "Members",
			unset: { _tag: "Person" } as const,
		},
	]
	const settings =
		host === undefined
			? []
			: [
					{
						key: "environment" as const,
						field: environmentField(host.environments),
						value: host.environment ?? "",
						empty: "the standard set-up",
						lead: "Code runs on",
						tip: "Where bots run this project's code: the set-up its coding sessions start in",
						unset: { _tag: "Icon", name: "terminal" } as const,
					},
					{
						key: "session_hours" as const,
						field: sessionHoursField,
						value: String(host.sessionHours ?? 1),
						empty: "1 hour",
						lead: "Time limit",
						tip: "How long a coding session of this project may work before it is ended",
						unset: { _tag: "Icon", name: "clock" } as const,
					},
					{
						key: "review_tells" as const,
						field: reviewTellsField,
						value: host.reviewTells ?? "ask",
						empty: "ask me",
						lead: "Reviews and failed checks",
						tip: "When a review asks for changes or checks fail on a session's pull request",
						unset: { _tag: "Icon", name: "branch" } as const,
					},
					{
						key: "merge_method" as const,
						field: mergeMethodField,
						value: host.mergeMethod ?? STANDARD_MERGE,
						empty: "squash",
						lead: "Merge method",
						tip: "How a session's pull request is merged when its person presses Merge",
						unset: { _tag: "Icon", name: "branch" } as const,
					},
					...(reviewBotsOf(host.reviewBots).length === 0
						? []
						: [
								{
									key: "review_bots" as const,
									field: reviewBotsField(reviewBotsOf(host.reviewBots)),
									value: host.reviewBots ?? "",
									values: reviewBotsOf(host.reviewBots),
									empty: "none",
									lead: "Bots it listens to",
									tip: "Bots whose comments on a pull request are sent to the session's agent",
									unset: { _tag: "Icon", name: "bot" } as const,
								},
							]),
					{
						key: "vaults" as const,
						field: vaultsField(host.vaultsToPick),
						value: host.vaults ?? "",
						values: vaultsOf(host.vaults),
						empty: "none",
						lead: "Passwords and keys",
						tip: "The passwords and keys this project's coding sessions may use",
						unset: { _tag: "Icon", name: "lock" } as const,
					},
				]
	return PropertyPickers(h, {
		rows: [...(parts === "host" ? [] : properties), ...(parts === "properties" ? [] : settings)],
		state: options.state,
		messages,
		look,
		...(access === undefined ? {} : { access }),
		...(place === undefined ? {} : { place }),
		after:
			parts === "host"
				? []
				: [
						dateButton("start", options.start, "Start date"),
						dateButton("target", options.target, "Target date"),
					],
	})
}
