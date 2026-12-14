import type { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { buttonStyle } from "./ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "./ui/uicontext/components/ChoicePicker.ts"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { toolbarTrigger } from "./ListToolbar.ts"
import { assigneeField, delegateField, labelsField, projectField, issueFields } from "./fields.ts"
import type { BotChoice, Label } from "./Kira.ts"
import { Status } from "@kira/board/Issues"
import type { Person, Priority } from "./Issue.ts"
import type { Project } from "./Project.ts"

// A list's filter: the fields picked one by one from a menu, each shown as a chip that says what
// it keeps and takes itself off. Status and priority keep any of several values; assignee and
// project keep one, or none ("No one", "No project").

const NONE = ":none"

export const FilterField = Schema.Literals([
	"status",
	"priority",
	"assignee",
	"delegate",
	"project",
	"archived",
	"parent",
	"outside",
	"labels",
])
export type FilterField = typeof FilterField.Type

/** What the filter keeps: each field's values, empty when the field doesn't narrow the list. */
export const Chosen = Schema.Struct({
	status: Schema.Array(Schema.String),
	priority: Schema.Array(Schema.String),
	assignee: Schema.Array(Schema.String),
	delegate: Schema.Array(Schema.String),
	project: Schema.Array(Schema.String),
	/** "shown" to list archived issues too */
	archived: Schema.Array(Schema.String),
	parent: Schema.Array(Schema.String),
	/** "yes" for issues holding words from outside, "no" for those holding none */
	outside: Schema.Array(Schema.String),
	/** label ids: issues carrying any of them */
	labels: Schema.Array(Schema.String),
})
export type Chosen = typeof Chosen.Type
export const nothingChosen: Chosen = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
}

/** Whether the filter narrows the list at all: any field holds a value. */
export const anyChosen = (chosen: Chosen): boolean =>
	FilterField.literals.some((field) => chosen[field].length > 0)

/** The menu: closed, choosing a field, or choosing that field's values. */
export const FilterMenu = Schema.NullOr(
	Schema.Struct({
		step: Schema.Union([Schema.Literal("fields"), FilterField]),
		query: Schema.String,
	}),
)
export type FilterMenu = typeof FilterMenu.Type

const MANY: ReadonlySet<FilterField> = new Set(["status", "priority", "labels"])

/** The menu and what is chosen, after a pick. */
interface Picked {
	readonly menu: FilterMenu
	readonly chosen: Chosen
}

/** What the menu does with a pick: the next step, and what is chosen then. */
export const picked = (menu: FilterMenu, chosen: Chosen, value: string): Picked => {
	if (menu === null) {
		return { menu, chosen }
	}
	if (menu.step === "fields") {
		const field = Schema.decodeUnknownOption(FilterField)(value)
		return field._tag === "Some"
			? { menu: { step: field.value, query: "" }, chosen }
			: { menu, chosen }
	}
	const field = menu.step
	if (MANY.has(field)) {
		const now = chosen[field]
		return {
			menu: { ...menu, query: "" },
			chosen: {
				...chosen,
				[field]: now.includes(value) ? now.filter((v) => v !== value) : [...now, value],
			},
		}
	}
	return { menu: null, chosen: { ...chosen, [field]: chosen[field][0] === value ? [] : [value] } }
}

const decodeStatuses = Schema.decodeUnknownOption(Schema.Array(Status))
const decodePriorities = Schema.decodeUnknownOption(
	Schema.Array(Schema.Literals(["urgent", "high", "medium", "low", "none"])),
)

/** A one-value field's choice: its value, or null for "no one" or "no project". */
const one = (values: ReadonlyArray<string>) => (values[0] === NONE ? null : values[0])

/** The board's filter for what is chosen: statuses and priorities, an assignee, a project. */
export const filterOf = (chosen: Chosen) => {
	const statuses = decodeStatuses(chosen.status)
	const priorities = decodePriorities(chosen.priority)
	return {
		...(chosen.status.length > 0 && statuses._tag === "Some"
			? { statuses: statuses.value satisfies ReadonlyArray<Status> }
			: {}),
		...(chosen.priority.length > 0 && priorities._tag === "Some"
			? { priorities: priorities.value satisfies ReadonlyArray<Priority> }
			: {}),
		...(chosen.assignee.length > 0 ? { assignee: one(chosen.assignee) ?? null } : {}),
		...(chosen.delegate.length > 0 ? { delegate: one(chosen.delegate) ?? null } : {}),
		...(chosen.project.length > 0 ? { project: one(chosen.project) ?? null } : {}),
		...(one(chosen.archived) === "shown" ? { archived: true } : {}),
		...(chosen.parent.length > 0 ? { parent: one(chosen.parent) ?? null } : {}),
		...(chosen.outside[0] === "yes" || chosen.outside[0] === "no"
			? { outside: chosen.outside[0] === "yes" }
			: {}),
		// read by the board, so the filter holds past the first page
		...(chosen.labels.length > 0 ? { labels: chosen.labels } : {}),
	}
}

export interface FilterMessages<M> {
	readonly opened: M
	readonly closed: M
	readonly typed: (query: string) => M
	readonly picked: (value: string) => M
	readonly removed: (field: FilterField) => M
}

const styles = stylex.create({
	bar: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: 4,
		height: 26,
		paddingInlineStart: 10,
		paddingInlineEnd: 4,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: text.base,
	},
	field: { color: color.muted },
	remove: {
		display: "grid",
		placeItems: "center",
		width: 18,
		height: 18,
		padding: 0,
		borderWidth: 0,
		borderRadius: 999,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		cursor: "pointer",
	},
	add: {
		display: "inline-flex",
		alignItems: "center",
		gap: 6,
		height: 26,
		paddingInline: 8,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: text.base,
		cursor: "pointer",
	},
	// open, as a menu's trigger stays while its menu shows
	open: { backgroundColor: color.hover },
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
	},
	popup: { outline: { default: "none", ":focus": "none", ":focus-visible": "none" } },
})

const LABELS: Readonly<Record<FilterField, string>> = {
	status: "Status",
	priority: "Priority",
	assignee: "Assignee",
	delegate: "Handed to a bot",
	project: "Project",
	archived: "Archived",
	parent: "Sub-issue of",
	outside: "Written by a connected app",
	labels: "Labels",
}

/** How a chosen filter's chip begins, before what it holds: "Status is Todo", "Sub-issue of KIR-3". */
const CHIP_SAYS: Readonly<Record<FilterField, string>> = {
	status: "Status is",
	priority: "Priority is",
	assignee: "Assignee is",
	delegate: "Handed to",
	project: "Project is",
	archived: "Archived is",
	parent: "Sub-issue of",
	outside: "Written by a connected app:",
	labels: "Labels is",
}

/** Words from a bot its person doesn't trust: any of them, or none. */
const outsideField: Property = {
	key: "outside",
	label: LABELS.outside,
	kind: "select",
	required: true,
	options: [
		{ value: "yes", label: "Yes" },
		{ value: "no", label: "No" },
	],
}

/** Archived issues are left out unless the filter shows them too. */
const archivedField: Property = {
	key: "archived",
	label: "Archived",
	kind: "select",
	empty: "Left out",
	options: [{ value: "shown", label: "Shown too" }],
}

export const FilterBar = <M>(
	h: Html.H<M>,
	options: {
		readonly chosen: Chosen
		readonly people: ReadonlyArray<Person>
		readonly projects: ReadonlyArray<Project>
		readonly bots: ReadonlyArray<BotChoice>
		/** the workspace's labels, archived ones too: a list can still be narrowed to one */
		readonly labels: ReadonlyArray<Label>
		/** issues with sub-issues, for the parent filter: "KIR-3 Draft the notes" */
		readonly parents: ReadonlyArray<{ readonly value: string; readonly label: string }>
		readonly menu: FilterMenu
		readonly messages: FilterMessages<M>
		/** fields the list already decides, such as status on Triage */
		readonly fixed?: ReadonlyArray<FilterField>
		/** its button is its icon alone, named Filter: a narrow frame's toolbar */
		readonly iconOnly?: boolean
	},
) => {
	const { chosen, menu, messages } = options
	const fixed = new Set(options.fixed ?? [])
	const fields: ReadonlyArray<Property> = [
		...issueFields,
		assigneeField(options.people),
		// the issue's own field says Delegate; asked of a list, it reads as what it means
		{ ...delegateField(options.bots, "all"), label: LABELS.delegate },
		projectField(options.projects),
		// every label, archived too, in the filter: none is made from here
		(({ create: _, ...field }) => field)(
			labelsField(options.labels.map((label) => ({ ...label, archived: false }))),
		),
		archivedField,
		outsideField,
		{
			key: "parent",
			label: LABELS.parent,
			kind: "select",
			empty: "No parent",
			options: options.parents,
		},
	]
	const fieldOf = (key: FilterField) => fields.find((f) => f.key === key)
	const labelOf = (key: FilterField, value: string) =>
		value === NONE
			? (fieldOf(key)?.empty ?? "None")
			: (fieldOf(key)?.options?.find((o) => o.value === value)?.label ?? value)
	const picking = menu === null || menu.step === "fields" ? undefined : fieldOf(menu.step)
	const items =
		menu === null
			? []
			: menu.step === "fields"
				? FilterField.literals
						.filter((key) => !fixed.has(key))
						.map((key) => ({ value: key, label: LABELS[key], checked: chosen[key].length > 0 }))
				: picking === undefined
					? []
					: [
							// a field that is always something offers no "none"
							...(MANY.has(menu.step) || picking.required === true
								? []
								: [
										{
											value: NONE,
											label: picking.empty ?? "None",
											checked: chosen[menu.step][0] === NONE,
										},
									]),
							...choiceItems({ ...picking, required: true }, null, NONE).map((item) => ({
								...item,
								checked: chosen[menu.step === "fields" ? "status" : menu.step].includes(item.value),
							})),
						]
	const triggerId = h.id("filter")
	return Menu(h, {
		props: {
			open: menu !== null,
			triggerId: menu === null ? null : triggerId,
			items,
			query: menu?.query ?? "",
			autoHighlight: "always",
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: only({
			RequestedClose: () => messages.closed,
			RequestedQuery: ({ query }) => messages.typed(query),
			Picked: ({ value }) => messages.picked(value),
		}),
		view: (parts) => {
			const add = h.button.attrs({
				type: "button",
				"aria-haspopup": "menu",
				...(options.iconOnly === true && { "aria-label": "Filter", title: "Filter" }),
				id: menu === null ? undefined : triggerId,
				// wide, the toolbar's one trigger, as Views and Display are; narrow, an icon (Narrow.ts)
				...(options.iconOnly === true
					? sx(styles.add)
					: sx(...buttonStyle(toolbarTrigger), menu !== null && styles.open)),
			})
			return h.div.attrs({ role: "group", "aria-label": "Filter", ...sx(styles.bar) }).children(
				...FilterField.literals
					.filter((key) => chosen[key].length > 0 && !fixed.has(key))
					.map((key) =>
						h.span
							.key(key)
							.attrs(sx(styles.chip))
							.children(
								h.span.attrs(sx(styles.field)).children(CHIP_SAYS[key]),
								chosen[key].map((value) => labelOf(key, value)).join(", "),
								h.button
									.attrs({
										type: "button",
										"aria-label": `Remove the ${LABELS[key].toLowerCase()} filter`,
										...sx(styles.remove),
									})
									.on("click", messages.removed(key))
									.children("×"),
							),
					),
				(menu === null
					? add.on("click", messages.opened)
					: parts.trigger({ element: add })
				).children(FrameIcon(h, "plus"), options.iconOnly !== true && "Filter"),
				parts
					.positioner(h.div)
					.attrs(sx(styles.positioner))
					.children(
						parts
							.popup(h.div)
							.attrs(sx(choicePickerStyle.popup, styles.popup))
							.children(
								...ChoicePicker(h, parts, {
									label: picking?.label ?? "Filter",
									placeholder: picking === undefined ? "Filter by…" : `${picking.label} is…`,
									items,
									none: NONE,
									// the field list and the many-value fields stay open for the next pick
									multi: menu !== null && (menu.step === "fields" || MANY.has(menu.step)),
									empty: "No matches",
								}),
							),
					),
			)
		},
	})
}
