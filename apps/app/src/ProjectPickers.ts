import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Email } from "@kira/core/Email"
import type { Day } from "@kira/issues/Project.values"
import {
	ChoicePicker,
	choicePickerStyle,
	digitPick,
} from "./ui/uicontext/components/ChoicePicker.ts"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Person, Priority } from "./Issue.ts"
import { assigneeField, priorityField } from "./fields.ts"
import type { ProjectChange, ProjectStatus } from "./Project.ts"
import {
	dayFromInput,
	dayLabel,
	dayToInput,
	PROJECT_STATUSES,
	projectRing,
	projectStatusLabel,
} from "./Project.ts"

const NONE = ":none"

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

const decodeStatus = Schema.decodeUnknownOption(
	Schema.Literals(["backlog", "planned", "started", "paused", "completed", "canceled"]),
)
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
		return { lead: value === NONE ? null : Email.make(value) }
	}
	return undefined
}

export interface ProjectPickerMessages<M> {
	readonly opened: (key: ProjectPickerKey) => M
	readonly closed: M
	readonly typed: (query: string) => M
	readonly picked: (value: string) => M
	readonly dated: (key: "start" | "target", day: Day | null) => M
}

const styles = stylex.create({
	chips: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
	rows: { display: "flex", flexDirection: "column" },
	button: {
		display: "inline-flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: text.base,
		fontWeight: 500,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chip: {
		paddingInline: 10,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	row: {
		width: "100%",
		height: 32,
		paddingInline: space.sm,
		borderRadius: 6,
		textAlign: "start",
		fontSize: text.base,
	},
	empty: { color: color.muted },
	icon: { display: "grid", placeItems: "center" },
	date: { position: "relative", overflow: "hidden" },
	dateInput: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		opacity: 0,
		cursor: "pointer",
		border: "none",
		padding: 0,
		// Chrome opens its picker only from the calendar icon, so the icon covers the whole button
		"::-webkit-calendar-picker-indicator": {
			position: "absolute",
			inset: 0,
			width: "auto",
			height: "auto",
			margin: 0,
			padding: 0,
			cursor: "pointer",
		},
	},
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		color: "inherit",
	},
	popup: { outline: { default: "none", ":focus": "none", ":focus-visible": "none" } },
})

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
		readonly after?: View.Input<M, never> | undefined
	},
) => {
	const { state, messages, look } = options
	const fields = [projectStatusField, priorityField, leadField(options.people)]
	const field = (key: ProjectPickerKey) => fields.find((f) => f.key === key)
	const picking = state === null ? undefined : field(state.key)
	const current =
		state?.key === "status"
			? options.status
			: state?.key === "lead"
				? options.lead
				: options.priority === "none"
					? null
					: options.priority
	const items = picking === undefined ? [] : choiceItems(picking, current, NONE)
	const triggerId = h.id("project-picker")

	const dateButton = (key: "start" | "target", day: Day | null, empty: string) =>
		h.label
			.attrs({
				"aria-label": `${key === "start" ? "Start date" : "Target date"}: ${dayLabel(day) ?? empty}`,
				...sx(styles.button, look === "chips" ? styles.chip : styles.row, styles.date),
			})
			.children(
				h.span
					.attrs(sx(styles.icon, day === null && styles.empty))
					.children(FrameIcon(h, key === "start" ? "calendar" : "target", 14)),
				h.span.attrs(sx(day === null && styles.empty)).children(dayLabel(day) ?? empty),
				h.input
					.attrs({ type: "date", ...sx(styles.dateInput) })
					.value(dayToInput(day))
					.on("change", ({ value }) => messages.dated(key, dayFromInput(value))),
			)

	return Menu(h, {
		props: {
			open: picking !== undefined,
			triggerId: picking === undefined ? null : triggerId,
			items,
			query: state?.query ?? "",
			autoHighlight: "always",
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: only({
			RequestedClose: () => messages.closed,
			RequestedQuery: ({ query }) => {
				const value = digitPick(items, NONE, state?.query ?? "", query)
				return value === undefined ? messages.typed(query) : messages.picked(value)
			},
			Picked: ({ value }) => messages.picked(value),
		}),
		view: (menu) => {
			const trigger = (key: ProjectPickerKey, value: string, empty: string) => {
				const property = field(key)
				const option = property?.options?.find((o) => o.value === value)
				const button = h.button.attrs({
					type: "button",
					"aria-haspopup": "menu",
					"aria-label": `${property?.label ?? key}: ${option?.label ?? empty}`,
					id: state?.key === key ? triggerId : undefined,
					...sx(styles.button, look === "chips" ? styles.chip : styles.row),
				})
				return (
					state?.key === key
						? menu.trigger({ element: button })
						: button.on("click", messages.opened(key))
				).children(
					option?.glyph === undefined
						? key === "lead"
							? NoOne(h, empty)
							: h.span.attrs(sx(styles.empty)).children("---")
						: GlyphView(h, option.glyph, 14),
					h.span.attrs(sx(option === undefined && styles.empty)).children(option?.label ?? empty),
				)
			}
			return h.div.attrs(sx(look === "chips" ? styles.chips : styles.rows)).children(
				trigger("status", options.status, "Status"),
				trigger("priority", options.priority, "Priority"),
				trigger("lead", options.lead ?? "", "Lead"),
				dateButton("start", options.start, "Start date"),
				dateButton("target", options.target, "Target date"),
				menu
					.positioner(h.div)
					.attrs(sx(styles.positioner))
					.children(
						menu
							.popup(h.div)
							.attrs(sx(choicePickerStyle.popup, styles.popup))
							.children(
								...ChoicePicker(h, menu, {
									label: picking?.label ?? "",
									placeholder:
										picking === undefined ? "" : `Change ${picking.label.toLowerCase()}…`,
									items: items.map((item) => ({
										...item,
										glyph: picking?.options?.find((o) => o.value === item.value)?.glyph,
									})),
									none: NONE,
									empty: "No matches",
								}),
							),
					),
				options.after,
			)
		},
	})
}
