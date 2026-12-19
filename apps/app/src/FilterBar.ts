import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Effect, Schema } from "effect"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"
import { FilterButton, FilterChipRow } from "./FilterParts.ts"
import type { FilterButtonMessages } from "./FilterParts.ts"
import {
	assigneeField,
	delegateField,
	labelsField,
	milestonesField,
	projectField,
	issueFields,
} from "./fields.ts"
import type { BotChoice, Label, MilestoneListed } from "./Kira.ts"
import { canBeNot, FILTER_LABELS, FILTER_TAKES, FilterField } from "@kira/board/IssueFilters"
import type { DUE_PRESETS, WHEN_PRESETS } from "@kira/board/IssueFilters"
import { Status } from "@kira/board/Issues"
import { dueSpan, timeSpan } from "./FilterWhen.ts"
import type { Person, Priority } from "./Issue.ts"
import type { Project } from "./Project.ts"

// A list's filter: the fields picked one by one from a menu, each shown as a chip that says what
// it keeps and takes itself off. Status and priority keep any of several values; assignee and
// project keep one, or none ("No one", "No project").

const NONE = ":none"

// The fields, their words and what each takes are one table the address and saved views read too.
export { FilterField } from "@kira/board/IssueFilters"

/** What the filter keeps: each field's values, empty when the field doesn't narrow the list. */
export const Chosen = Schema.Struct({
	status: Schema.Array(Schema.String),
	priority: Schema.Array(Schema.String),
	assignee: Schema.Array(Schema.String),
	delegate: Schema.Array(Schema.String),
	project: Schema.Array(Schema.String),
	/** a milestone's id, or "none": the milestone of the issue's own project */
	milestone: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** what the list does with archived issues: read with `archivedChoice` */
	archived: Schema.Array(Schema.String),
	parent: Schema.Array(Schema.String),
	/** "yes" for issues holding words from outside, "no" for those holding none */
	outside: Schema.Array(Schema.String),
	/** label ids: issues carrying any of them */
	labels: Schema.Array(Schema.String),
	/** who filed it, by email */
	creator: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** a member of the issue's project, by email */
	member: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** "overdue", "week" or "none" */
	due: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** "today", "week" or "month": when it was filed, and when it last changed */
	created: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	updated: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** words every one of which the title holds */
	title: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the fields turned round: "is not" */
	not: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type Chosen = typeof Chosen.Type
export const nothingChosen: Chosen = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	milestone: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
	creator: [],
	member: [],
	due: [],
	created: [],
	updated: [],
	title: [],
	not: [],
}

/** The filter with one field taken off, and its "is not" with it. */
export const withoutField = (chosen: Chosen, field: FilterField): Chosen => ({
	...chosen,
	[field]: [],
	not: chosen.not.filter((each) => each !== field),
})

/** Whether a field is turned round: "is not". */
export const isNot = (chosen: Chosen, field: FilterField): boolean => chosen.not.includes(field)

/** What a list does with archived issues: one choice of three, hiding them unless asked. */
const ArchivedChoice = Schema.Literals(["hide", "show", "only"])
type ArchivedChoice = typeof ArchivedChoice.Type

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

const MANY: ReadonlySet<FilterField> = new Set(
	FilterField.literals.filter((field) => FILTER_TAKES[field] === "many"),
)

/** The value a field of several keeps for having none, ticked beside its others: a priority's "none". */
const NOTHING: Partial<Record<FilterField, string>> = { priority: "none" }

/** The menu item that turns a field round, "is not": picked, it leaves the menu where it is. */
const NOT = ":not"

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
	if (value === NOT) {
		return canBeNot(field)
			? {
					menu,
					chosen: {
						...chosen,
						not: chosen.not.includes(field)
							? chosen.not.filter((each) => each !== field)
							: [...chosen.not, field],
					},
				}
			: { menu, chosen }
	}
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

/**
 * The board's filter for what is chosen: statuses and priorities, an assignee, a project, the dates
 * and words. A field turned round ("is not") goes in `without`, or flips its span. `now` is the
 * clock the ready-made date spans are worked from.
 */
export const filterOf = (chosen: Chosen, now: Date = new Date()) => {
	const statuses = decodeStatuses(chosen.status)
	const priorities = decodePriorities(chosen.priority)
	const not = (field: FilterField) => chosen.not.includes(field) && canBeNot(field)
	const hasStatuses = chosen.status.length > 0 && statuses._tag === "Some"
	const hasPriorities = chosen.priority.length > 0 && priorities._tag === "Some"
	const due = chosen.due[0] === undefined ? undefined : dueSpan(chosen.due[0], now)
	const created = chosen.created[0] === undefined ? undefined : timeSpan(chosen.created[0], now)
	const updated = chosen.updated[0] === undefined ? undefined : timeSpan(chosen.updated[0], now)
	const words = chosen.title[0]?.trim() ?? ""
	const without = {
		...(hasStatuses && not("status") && statuses._tag === "Some"
			? { statuses: statuses.value satisfies ReadonlyArray<Status> }
			: {}),
		...(hasPriorities && not("priority") && priorities._tag === "Some"
			? { priorities: priorities.value satisfies ReadonlyArray<Priority> }
			: {}),
		...(chosen.assignee.length > 0 && not("assignee")
			? { assignees: [one(chosen.assignee) ?? null] }
			: {}),
		...(chosen.delegate.length > 0 && not("delegate")
			? { delegates: [one(chosen.delegate) ?? null] }
			: {}),
		...(chosen.project.length > 0 && not("project")
			? { projects: [one(chosen.project) ?? null] }
			: {}),
		...(chosen.milestone.length > 0 && not("milestone")
			? { milestones: [one(chosen.milestone) ?? null] }
			: {}),
		...(chosen.parent.length > 0 && not("parent") ? { parents: [one(chosen.parent) ?? null] } : {}),
		...(chosen.labels.length > 0 && not("labels") ? { labels: chosen.labels } : {}),
		...(chosen.creator.length > 0 && not("creator") && one(chosen.creator) !== null
			? { creators: [one(chosen.creator) ?? ""] }
			: {}),
	}
	return {
		...(hasStatuses && !not("status") && statuses._tag === "Some"
			? { statuses: statuses.value satisfies ReadonlyArray<Status> }
			: {}),
		...(hasPriorities && !not("priority") && priorities._tag === "Some"
			? { priorities: priorities.value satisfies ReadonlyArray<Priority> }
			: {}),
		...(chosen.assignee.length > 0 && !not("assignee")
			? { assignee: one(chosen.assignee) ?? null }
			: {}),
		...(chosen.delegate.length > 0 && !not("delegate")
			? { delegate: one(chosen.delegate) ?? null }
			: {}),
		...(chosen.project.length > 0 && !not("project")
			? { project: one(chosen.project) ?? null }
			: {}),
		...(chosen.milestone.length > 0 && !not("milestone")
			? { milestone: one(chosen.milestone) ?? null }
			: {}),
		...(chosen.creator.length > 0 && !not("creator") && one(chosen.creator) !== null
			? { createdBy: one(chosen.creator) ?? "" }
			: {}),
		...(chosen.member.length > 0 && one(chosen.member) !== null
			? { projectMember: one(chosen.member) ?? "" }
			: {}),
		...(Object.keys(without).length > 0 ? { without } : {}),
		...(due === undefined
			? {}
			: { due: { ...due, ...(not("due") ? { not: true as const } : {}) } }),
		...(created === undefined
			? {}
			: { created: { ...created, ...(not("created") ? { not: true as const } : {}) } }),
		...(updated === undefined
			? {}
			: { updated: { ...updated, ...(not("updated") ? { not: true as const } : {}) } }),
		...(words === ""
			? {}
			: { title: { text: words, ...(not("title") ? { not: true as const } : {}) } }),
		// the board answers archived ones too or not at all: "only" is narrowed by the list (`keptBy`)
		...(archivedChoice(chosen.archived) === "hide" ? {} : { archived: true }),
		...(chosen.parent.length > 0 && !not("parent") ? { parent: one(chosen.parent) ?? null } : {}),
		...(chosen.outside[0] === "yes" || chosen.outside[0] === "no"
			? { outside: chosen.outside[0] === "yes" }
			: {}),
		// read by the board, so the filter holds past the first page
		...(chosen.labels.length > 0 && !not("labels") ? { labels: chosen.labels } : {}),
	}
}

interface FilterMessages<M> extends FilterButtonMessages<M> {
	readonly removed: (field: FilterField) => M
}

const LABELS = FILTER_LABELS

/** The mark each field wears on its chip. */
const FIELD_MARKS: Readonly<Record<FilterField, IconName>> = {
	status: "circle",
	priority: "flag",
	assignee: "person",
	delegate: "bot",
	project: "cube",
	milestone: "target",
	archived: "archive",
	parent: "branch",
	outside: "plug",
	labels: "tag",
	creator: "person",
	member: "cube",
	due: "calendar",
	created: "clock",
	updated: "clock",
	title: "type",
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

/** The ready-made choices of a due-date, filed or changed field, in the words a chip and menu use. */
const DUE_WORDS: Readonly<Record<(typeof DUE_PRESETS)[number], string>> = {
	overdue: "Overdue",
	week: "This week",
	none: "No due date",
}
const WHEN_WORDS: Readonly<Record<(typeof WHEN_PRESETS)[number], string>> = {
	today: "Today",
	week: "This week",
	month: "This month",
}
const presetField = (
	key: "due" | "created" | "updated",
	words: Readonly<Record<string, string>>,
): Property => ({
	key,
	label: LABELS[key],
	kind: "select",
	required: true,
	options: Object.entries(words).map(([value, label]) => ({ value, label })),
})

/** The one menu item that turns a field round: ticked when it is. */
const notItems = (chosen: Chosen, field: FilterField) =>
	canBeNot(field) ? [{ value: NOT, label: "Is not", checked: isNot(chosen, field) }] : []

/** What a list's filter reads its fields and their values from. */
interface FilterData {
	readonly chosen: Chosen
	readonly people: ReadonlyArray<Person>
	readonly projects: ReadonlyArray<Project>
	/** every project's milestones: a list can be narrowed to one */
	readonly milestones?: ReadonlyArray<MilestoneListed>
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
	(({ readOnly: _, ...field }) => field)(
		milestonesField(options.milestones ?? [], options.projects),
	),
	// every label, archived too, in the filter: none is made from here
	(({ create: _, ...field }) => field)(
		labelsField(options.labels.map((label) => ({ ...label, archived: false }))),
	),
	archivedField,
	outsideField,
	// who filed it: the people, as the assignee's are
	{ ...assigneeField(options.people), key: "creator", label: LABELS.creator },
	// the people in the issue's project, as the assignee's are
	{ ...assigneeField(options.people), key: "member", label: LABELS.member, empty: "Anyone" },
	presetField("due", DUE_WORDS),
	presetField("created", WHEN_WORDS),
	presetField("updated", WHEN_WORDS),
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
				.filter((key) => !fixed.has(key) && key !== "archived" && FILTER_TAKES[key] !== "typed")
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

/** A field's "none" in its menu: a value of its own beside the others, or the one-value NONE. */
const noneItems = (step: FilterField, picking: Property, chosen: Chosen) => {
	const nothing = NOTHING[step]
	if (nothing !== undefined) {
		return [
			{ value: nothing, label: picking.empty ?? "None", checked: chosen[step].includes(nothing) },
		]
	}
	return MANY.has(step) || picking.required === true
		? []
		: [{ value: NONE, label: picking.empty ?? "None", checked: chosen[step][0] === NONE }]
}

/** What a chosen value reads as: its option's label, or the field's words for "none". */
const valueLabel = (fields: ReadonlyArray<Property>, key: FilterField, value: string) => {
	const field = fields.find((f) => f.key === key)
	return value === NONE || value === NOTHING[key]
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
		/** the filters of the saved view the list was opened as: while it had some, the row stays */
		readonly saved?: Chosen | undefined
	},
) => {
	const { chosen, saved } = options
	const fixed = new Set(options.fixed ?? [])
	const fields = fieldsOf(options)
	return FilterChipRow(h, {
		chips: FilterField.literals
			.filter((key) => chosen[key].length > 0 && !fixed.has(key))
			.map((key) => ({
				key,
				label: LABELS[key],
				icon: FIELD_MARKS[key],
				words:
					key === "archived"
						? ARCHIVED[archivedChoice(chosen.archived)].label
						: key === "title"
							? `${isNot(chosen, key) ? "doesn't contain" : "contains"} “${chosen.title[0] ?? ""}”`
							: chosen[key].map((value) => valueLabel(fields, key, value)).join(", "),
				// "is" or "is not" between the field and what it keeps; an archived filter's value, and
				// the words of a title, are a sentence of their own
				is: key !== "archived" && key !== "title",
				not: isNot(chosen, key) && canBeNot(key),
			})),
		removed: options.removed,
		reopened: options.reopened,
		added: options.added,
		cleared: options.cleared,
		end: options.save,
		kept:
			saved !== undefined &&
			FilterField.literals.some((key) => saved[key].length > 0 && !fixed.has(key)),
	})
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
							// the title is typed, not opened: its words are offered below once there are some
							.filter((key) => !fixed.has(key) && FILTER_TAKES[key] !== "typed")
							.map((key) => ({ value: key, label: LABELS[key], checked: chosen[key].length > 0 })),
						...(menu.query.trim() === "" || fixed.has("title")
							? []
							: [
									{
										value: `title:${menu.query.trim()}`,
										label: `Title contains “${menu.query.trim()}”`,
										checked: false,
									},
								]),
						// typing finds a value of any field at once: "Status › Todo"
						...valuesFound(fields, fixed, chosen, menu.query),
					]
				: picking === undefined
					? // the title has no values to list: only whether its words are meant or ruled out
						notItems(chosen, menu.step)
					: [
							// turned round, "is not": ticked, it keeps what the values do not
							...notItems(chosen, menu.step),
							// a field that is always something offers no "none"; one of several ticks its own
							...noneItems(menu.step, picking, chosen),
							...choiceItems({ ...picking, required: true }, null, NONE).map((item) => ({
								...item,
								checked:
									menu.step === "archived"
										? archivedChoice(chosen.archived) === item.value
										: chosen[menu.step === "fields" ? "status" : menu.step].includes(item.value),
							})),
						]
	return FilterButton(h, {
		open: menu !== null,
		// lit while a filter is set, as a chip below it shows
		lit: FilterField.literals.some((key) => chosen[key].length > 0 && !fixed.has(key)),
		query: menu?.query ?? "",
		items,
		none: NONE,
		field:
			picking?.label ?? (menu === null || menu.step === "fields" ? undefined : LABELS[menu.step]),
		// the field list and the many-value fields stay open for the next pick
		multi: menu !== null && (menu.step === "fields" || MANY.has(menu.step)),
		shortcut: "F",
		messages,
	})
}
