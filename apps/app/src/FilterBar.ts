import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "./ui/uicontext/components/ChoicePicker.ts"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { tint } from "./ui/uicontext/components/tints.stylex.ts"
import { roundButton } from "./ListToolbar.ts"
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
	/** what the list does with archived issues: read with `archivedChoice` */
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

/** What a list does with archived issues: one choice of three, hiding them unless asked. */
export const ArchivedChoice = Schema.Literals(["hide", "show", "only"])
export type ArchivedChoice = typeof ArchivedChoice.Type

/**
 * Each archived choice's words, and what the filter holds for it: nothing for the list's own
 * (hide). "shown" is the word saved views and addresses have held for "show" since before "only".
 */
const ARCHIVED: Readonly<
	Record<ArchivedChoice, { readonly label: string; readonly picks: ReadonlyArray<string> }>
> = {
	hide: { label: "Hide archived", picks: [] },
	show: { label: "Show archived", picks: ["shown"] },
	only: { label: "Only archived", picks: ["only"] },
}

/** The archived choice the filter's values hold; anything else (none, ":none", unknown) is hide. */
export const archivedChoice = (picks: ReadonlyArray<string>): ArchivedChoice =>
	ArchivedChoice.literals.find((choice) => ARCHIVED[choice].picks[0] === picks[0]) ?? "hide"

/** What the filter holds for an archived choice. */
export const archivedPicks = (choice: ArchivedChoice): ReadonlyArray<string> =>
	ARCHIVED[choice].picks

const decodeArchived = Schema.decodeUnknownOption(ArchivedChoice)

/**
 * What a list keeps of the board's answer for the filter's archived values: with "Only archived",
 * the archived issues alone. The board reads archived ones too or none, so "only" narrows here.
 */
export const keptBy = <I extends { readonly archived: boolean }>(
	archived: ReadonlyArray<string>,
	issues: ReadonlyArray<I>,
): ReadonlyArray<I> =>
	archivedChoice(archived) === "only" ? issues.filter((issue) => issue.archived) : issues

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
		// a value found by typing, "status:todo": picked as it is in its own field, and the menu closes
		const at = value.indexOf(":")
		if (at > 0) {
			const found = Schema.decodeUnknownOption(FilterField)(value.slice(0, at))
			return found._tag === "Some"
				? {
						menu: null,
						chosen: picked({ step: found.value, query: "" }, chosen, value.slice(at + 1)).chosen,
					}
				: { menu, chosen }
		}
		const field = Schema.decodeUnknownOption(FilterField)(value)
		return field._tag === "Some"
			? { menu: { step: field.value, query: "" }, chosen }
			: { menu, chosen }
	}
	const field = menu.step
	if (field === "archived") {
		const choice = decodeArchived(value)
		return {
			menu: null,
			chosen:
				choice._tag === "Some" ? { ...chosen, archived: archivedPicks(choice.value) } : chosen,
		}
	}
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
		// the board answers archived ones too or not at all: "only" is narrowed by the list (`keptBy`)
		...(archivedChoice(chosen.archived) === "hide" ? {} : { archived: true }),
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
	// the trigger and its menu: one button in the toolbar
	bar: { display: "flex", alignItems: "center", gap: 6 },
	// What is chosen, a full-width bar of its own under the toolbar, only while a filter is set: a chip
	// per filter, a "+", and at the end Clear and Save. A chip is one round outlined pill split by
	// hairlines into its field, "is", its value and its remove: one height and one type size on
	// every list.
	row: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		paddingInline: 10,
		paddingBlock: space.sm,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		backgroundColor: color.raised,
		flexShrink: 0,
	},
	chips: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm, minWidth: 0 },
	ends: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		marginInlineStart: "auto",
		flexShrink: 0,
	},
	chip: {
		display: "inline-flex",
		alignItems: "stretch",
		height: 28,
		maxWidth: "100%",
		boxSizing: "border-box",
		overflow: "hidden",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.pill,
		backgroundColor: color.panel,
		fontSize: font.sm,
		whiteSpace: "nowrap",
	},
	part: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		paddingInline: space.md,
		borderWidth: 0,
		backgroundColor: "transparent",
		fontFamily: "inherit",
		fontSize: "inherit",
		color: color.fg,
	},
	apart: {
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	field: { color: color.muted },
	value: {
		fontWeight: weight.medium,
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": tint.fgWash },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	remove: {
		display: "grid",
		placeItems: "center",
		width: 28,
		padding: 0,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": tint.fgWash },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		flexShrink: 0,
	},
	add: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.pill,
		backgroundColor: { default: "transparent", ":hover": tint.fgWash },
		color: color.muted,
		cursor: "pointer",
	},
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

/** The mark each field wears on its chip. */
const FIELD_MARKS: Readonly<Record<FilterField, IconName>> = {
	status: "circle",
	priority: "flag",
	assignee: "person",
	delegate: "bot",
	project: "cube",
	archived: "archive",
	parent: "branch",
	outside: "plug",
	labels: "tag",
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

/** Archived issues are hidden unless the filter shows them too, or them alone. */
const archivedField: Property = {
	key: "archived",
	label: "Archived",
	kind: "select",
	required: true,
	options: ArchivedChoice.literals.map((choice) => ({
		value: choice,
		label: ARCHIVED[choice].label,
	})),
}

/** What a list's filter reads its fields and their values from. */
export interface FilterData {
	readonly chosen: Chosen
	readonly people: ReadonlyArray<Person>
	readonly projects: ReadonlyArray<Project>
	readonly bots: ReadonlyArray<BotChoice>
	/** the workspace's labels, archived ones too: a list can still be narrowed to one */
	readonly labels: ReadonlyArray<Label>
	/** issues with sub-issues, for the parent filter: "KIR-3 Draft the notes" */
	readonly parents: ReadonlyArray<{ readonly value: string; readonly label: string }>
	/** fields the list already decides, such as status on Triage */
	readonly fixed?: ReadonlyArray<FilterField>
}

/** The filter's fields as properties, each with the values it can keep. */
const fieldsOf = (options: FilterData): ReadonlyArray<Property> => [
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

/** The most values the menu lists for what is typed: past this, more typing narrows them. */
const FOUND = 12

/**
 * The values of every field that hold what is typed, each as "Field › Value" with its own pick
 * ("status:todo"), so the field menu finds a value without opening its field first.
 */
const valuesFound = (
	fields: ReadonlyArray<Property>,
	fixed: ReadonlySet<FilterField>,
	chosen: Chosen,
	query: string,
) => {
	const typed = query.trim().toLowerCase()
	return typed === ""
		? []
		: FilterField.literals
				.filter((key) => !fixed.has(key) && key !== "archived")
				.flatMap((key) => {
					const field = fields.find((f) => f.key === key)
					return field === undefined
						? []
						: choiceItems(
								{ ...field, required: MANY.has(key) || field.required === true },
								null,
								NONE,
							)
								.filter((item) => item.label.toLowerCase().includes(typed))
								.map((item) => ({
									value: `${key}:${item.value}`,
									label: `${LABELS[key]} › ${item.label}`,
									checked: chosen[key].includes(item.value),
								}))
				})
				.slice(0, FOUND)
}

/** What a chosen value reads as: its option's label, or the field's words for "none". */
const valueLabel = (fields: ReadonlyArray<Property>, key: FilterField, value: string) => {
	const field = fields.find((f) => f.key === key)
	return value === NONE
		? (field?.empty ?? "None")
		: (field?.options?.find((o) => o.value === value)?.label ?? value)
}

/**
 * What is chosen, as a bar of its own under the toolbar: a chip per filter (its field, "is", its
 * value, its remove), a "+" that adds another, and at the end Clear and Save. Nothing is drawn
 * while nothing narrows the list. The value reopens the filter's menu at that field.
 */
export const FilterChips = <M, R = never>(
	h: Html.H<M>,
	options: FilterData & {
		readonly removed: (field: FilterField) => M
		readonly reopened: (field: FilterField) => M
		readonly added: M
		readonly cleared: M
		/** Save, drawn by the saved views: it keeps this list's state as a view */
		readonly save: View.Content<M, R> | null
	},
) => {
	const { chosen } = options
	const fixed = new Set(options.fixed ?? [])
	const fields = fieldsOf(options)
	const shown = FilterField.literals.filter((key) => chosen[key].length > 0 && !fixed.has(key))
	return (
		shown.length > 0 &&
		h.div.attrs({ role: "group", "aria-label": "Filters", ...sx(styles.row) }).children(
			h.div.attrs(sx(styles.chips)).children(
				...shown.map((key) => {
					const words =
						key === "archived"
							? ARCHIVED[archivedChoice(chosen.archived)].label
							: chosen[key].map((value) => valueLabel(fields, key, value)).join(", ")
					return h.span
						.key(key)
						.attrs(sx(styles.chip))
						.children(
							h.span
								.attrs(sx(styles.part, styles.field))
								.children(FrameIcon(h, FIELD_MARKS[key], 14), LABELS[key]),
							// the only operator a filter has; an archived filter's value is its own sentence
							key !== "archived" &&
								h.span.attrs(sx(styles.part, styles.apart, styles.field)).children("is"),
							h.button
								.attrs({
									type: "button",
									"aria-label": `Change the ${LABELS[key].toLowerCase()} filter: ${words}`,
									...sx(styles.part, styles.apart, styles.value),
								})
								.on("click", options.reopened(key))
								.children(h.span.attrs(sx(styles.words)).children(words)),
							h.button
								.attrs({
									type: "button",
									"aria-label": `Remove the ${LABELS[key].toLowerCase()} filter`,
									title: `Remove the ${LABELS[key].toLowerCase()} filter`,
									...sx(styles.remove, styles.apart),
								})
								.on("click", options.removed(key))
								.children(FrameIcon(h, "close", 12)),
						)
				}),
				h.button
					.attrs({
						type: "button",
						"aria-label": "Add a filter",
						title: "Add a filter",
						...sx(styles.add),
					})
					.on("click", options.added)
					.children(FrameIcon(h, "plus", 14)),
			),
			h.div
				.attrs(sx(styles.ends))
				.children(
					Button(h, { size: "sm", emphasis: "outline" })
						.on("click", options.cleared)
						.children("Clear"),
					options.save,
				),
		)
	)
}

export const FilterBar = <M>(
	h: Html.H<M>,
	options: FilterData & {
		readonly menu: FilterMenu
		readonly messages: FilterMessages<M>
	},
) => {
	const { chosen, menu, messages } = options
	const fixed = new Set(options.fixed ?? [])
	const fields = fieldsOf(options)
	const fieldOf = (key: FilterField) => fields.find((f) => f.key === key)
	const picking = menu === null || menu.step === "fields" ? undefined : fieldOf(menu.step)
	const items =
		menu === null
			? []
			: menu.step === "fields"
				? [
						...FilterField.literals
							.filter((key) => !fixed.has(key))
							.map((key) => ({ value: key, label: LABELS[key], checked: chosen[key].length > 0 })),
						// typing finds a value of any field at once: "Status › Todo"
						...valuesFound(fields, fixed, chosen, menu.query),
					]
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
								checked:
									menu.step === "archived"
										? archivedChoice(chosen.archived) === item.value
										: chosen[menu.step === "fields" ? "status" : menu.step].includes(item.value),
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
			// lit while a filter is set, as a chip below it shows, and while its menu is open
			const set = FilterField.literals.some((key) => chosen[key].length > 0 && !fixed.has(key))
			// where focus comes back as the menu closes, by Escape or a pick: the menu looks for its
			// trigger, but the closing render has already made this a plain button again, so without the
			// mark focus stays in the leaving menu's field and the next key (C for New issue) is typed
			// there, lost
			const add = parts.finalFocus(h.button).attrs({
				type: "button",
				"aria-haspopup": "menu",
				"aria-label": "Filter",
				title: "Filter",
				"aria-keyshortcuts": "F",
				id: menu === null ? undefined : triggerId,
				// the toolbar's round button, one size with Display
				...sx(roundButton.base, (set || menu !== null) && roundButton.lit),
			})
			return h.div.attrs(sx(styles.bar)).children(
				(menu === null
					? add.on("click", messages.opened)
					: parts.trigger({ element: add })
				).children(FrameIcon(h, "filter", 16)),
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
									// the key that opens this menu, as the field list says
									shortcut: menu?.step === "fields" ? "F" : undefined,
									items,
									none: NONE,
									// the field list and the many-value fields stay open for the next pick
									multi: menu !== null && (menu.step === "fields" || MANY.has(menu.step)),
									// a field is opened, not ticked: only values draw a box
									marks: menu?.step !== "fields",
									empty: "No matches",
								}),
							),
					),
			)
		},
	})
}
