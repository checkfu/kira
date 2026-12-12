import { todayIso, dayLabel } from "./Dates.ts"
import type { Html } from "effect/ui/html"
import { Schema } from "effect"
import type { Day } from "@kira/board/Values"
import { DatePicker, datePickerTrigger } from "./ui/uicontext/components/DatePicker.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { NONE, pickerEmpty, pickerIcon, pickerTrigger, PropertyPickers } from "./PropertyPickers.ts"
import type { PickerMessages } from "./PropertyPickers.ts"
import type { Person, Priority } from "./Issue.ts"
import { assigneeField, priorityField } from "./fields.ts"
import { ProjectStatus } from "@kira/board/Projects"
import type { ProjectChange } from "./Project.ts"
import {
	dayFromIso,
	dayToIso,
	PROJECT_STATUSES,
	projectRing,
	projectStatusLabel,
} from "./Project.ts"

export const ProjectPickerKey = Schema.Literals(["status", "priority", "lead"])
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

const decodeStatus = Schema.decodeUnknownOption(ProjectStatus)
const decodePriority = Schema.decodeUnknownOption(
	Schema.Literals(["urgent", "high", "medium", "low", "none"]),
)

export const pickedProjectChange = (
	picking: ProjectPickerKey | null,
	value: string,
): ProjectChange | undefined => {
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
		readonly start: Day | null
		readonly target: Day | null
		readonly people: ReadonlyArray<Person>
		readonly state: ProjectPickerState
		readonly messages: ProjectPickerMessages<M>
		readonly look: "chips" | "rows"
	},
) => {
	const { messages, look } = options
	const today = todayIso()
	const dateButton = (key: "start" | "target", day: Day | null, empty: string) => {
		const label = key === "start" ? "Start date" : "Target date"
		const id = h.id(`project-${key}`)
		return DatePicker(h, {
			key,
			props: { label, id, look: "trigger", value: dayToIso(day), today },
			onEmit: { Picked: ({ value }) => messages.dated(key, dayFromIso(value)) },
			slots: {
				trigger: h.button
					.attrs({
						...datePickerTrigger(id),
						"aria-label": `${label}: ${dayLabel(day) ?? empty}`,
						...pickerTrigger(look),
					})
					.children(
						h.span
							.attrs(pickerIcon(day === null))
							.children(FrameIcon(h, key === "start" ? "calendar" : "target", 14)),
						h.span.attrs(pickerEmpty(day === null)).children(dayLabel(day) ?? empty),
					),
			},
		})
	}

	return PropertyPickers(h, {
		rows: [
			{
				key: "status",
				field: projectStatusField,
				value: options.status,
				empty: "Status",
				unset: { _tag: "Dashes" },
			},
			{
				key: "priority",
				field: priorityField,
				value: options.priority,
				current: options.priority === "none" ? null : options.priority,
				empty: "Priority",
				unset: { _tag: "Dashes" },
			},
			{
				key: "lead",
				field: leadField(options.people),
				value: options.lead ?? "",
				empty: "Lead",
				unset: { _tag: "Person" },
			},
		],
		state: options.state,
		messages,
		look,
		after: [
			dateButton("start", options.start, "Start date"),
			dateButton("target", options.target, "Target date"),
		],
	})
}
