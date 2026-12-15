import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Effect, Schema } from "effect"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import type { Filter, Property } from "./ui/uicontext/components/domain/Record.ts"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"
import { FilterButton, FilterChipRow } from "./FilterParts.ts"
import type { FilterButtonMessages } from "./FilterParts.ts"
import { healthField, priorityField } from "./fields.ts"
import type { Person } from "./Issue.ts"
import { leadField, projectStatusField } from "./ProjectPickers.ts"

// The Projects list's filter: the same button, menu and chips as the issues' (FilterParts.ts), over
// the fields a project has. A field keeps any of several values, one, or words typed; each may be
// turned round, "is not". The projects are all in the page, so the list narrows them itself: what is
// chosen becomes the list's own filter, with no board in between.

const NONE = ":none"
/** The menu item that turns a field round, "is not": picked, it leaves the menu where it is. */
const NOT = ":not"

/** The fields, in the order the menu offers them. */
export const PROJECT_FILTER_FIELDS = ["status", "priority", "lead", "health", "name"] as const
export const ProjectFilterField = Schema.Literals(PROJECT_FILTER_FIELDS)
export type ProjectFilterField = typeof ProjectFilterField.Type

const LABELS = {
	status: "Status",
	priority: "Priority",
	lead: "Lead",
	health: "Health",
	name: "Name",
} as const satisfies Readonly<Record<ProjectFilterField, string>>

/** What each field keeps: any of several values, one value or none, or words typed. */
const TAKES = {
	status: "many",
	priority: "many",
	lead: "one",
	health: "many",
	name: "typed",
} as const satisfies Readonly<Record<ProjectFilterField, "many" | "one" | "typed">>

const MARKS = {
	status: "circle",
	priority: "flag",
	lead: "person",
	health: "pulse",
	name: "type",
} as const satisfies Readonly<Record<ProjectFilterField, IconName>>

const nothing = Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))

/** What the filter keeps: each field's values, empty when the field does not narrow the list. */
export const ProjectChosen = Schema.Struct({
	status: nothing,
	priority: nothing,
	lead: nothing,
	health: nothing,
	/** words every one of which the name holds */
	name: nothing,
	/** the fields turned round: "is not" */
	not: nothing,
})
export type ProjectChosen = typeof ProjectChosen.Type

export const nothingChosenProjects: ProjectChosen = {
	status: [],
	priority: [],
	lead: [],
	health: [],
	name: [],
	not: [],
}

/** Whether the filter narrows the list at all. */
export const anyProjectChosen = (chosen: ProjectChosen): boolean =>
	PROJECT_FILTER_FIELDS.some((field) => chosen[field].length > 0)

/** The filter with one field taken off, and its "is not" with it. */
export const withoutProjectField = (
	chosen: ProjectChosen,
	field: ProjectFilterField,
): ProjectChosen => ({ ...chosen, [field]: [], not: chosen.not.filter((each) => each !== field) })

/** The menu: closed, choosing a field, or choosing that field's values. */
export const ProjectFilterMenu = Schema.NullOr(
	Schema.Struct({
		step: Schema.Union([Schema.Literal("fields"), ProjectFilterField]),
		query: Schema.String,
	}),
)
export type ProjectFilterMenu = typeof ProjectFilterMenu.Type

/** What a pick does: the next step of the menu, and what is chosen then. */
interface ProjectPicked {
	readonly menu: ProjectFilterMenu
	readonly chosen: ProjectChosen
}

export const pickedProject = (
	menu: ProjectFilterMenu,
	chosen: ProjectChosen,
	value: string,
): ProjectPicked => {
	if (menu === null) {
		return { menu, chosen }
	}
	if (menu.step === "fields") {
		// a value found by typing, "status:started": picked in its own field, and the menu closes
		const at = value.indexOf(":")
		if (at > 0) {
			const found = Schema.decodeUnknownOption(ProjectFilterField)(value.slice(0, at))
			return found._tag === "Some"
				? {
						menu: null,
						chosen: pickedProject({ step: found.value, query: "" }, chosen, value.slice(at + 1))
							.chosen,
					}
				: { menu, chosen }
		}
		const field = Schema.decodeUnknownOption(ProjectFilterField)(value)
		return field._tag === "Some"
			? { menu: { step: field.value, query: "" }, chosen }
			: { menu, chosen }
	}
	const field = menu.step
	if (value === NOT) {
		return {
			menu,
			chosen: {
				...chosen,
				not: chosen.not.includes(field)
					? chosen.not.filter((each) => each !== field)
					: [...chosen.not, field],
			},
		}
	}
	if (TAKES[field] === "many") {
		const now = chosen[field]
		return {
			menu: { ...menu, query: "" },
			chosen: {
				...chosen,
				[field]: now.includes(value) ? now.filter((each) => each !== value) : [...now, value],
			},
		}
	}
	return { menu: null, chosen: { ...chosen, [field]: chosen[field][0] === value ? [] : [value] } }
}

/** The list's own filter for what is chosen: every field must hold. */
export const projectFilterOf = (chosen: ProjectChosen): Filter => {
	const turned = (field: ProjectFilterField) => chosen.not.includes(field)
	const conditions: Array<Filter["conditions"][number]> = []
	for (const field of ["status", "priority", "health"] as const) {
		if (chosen[field].length > 0) {
			conditions.push({ key: field, op: turned(field) ? "isNot" : "is", value: chosen[field] })
		}
	}
	const lead = chosen.lead[0]
	if (lead !== undefined) {
		conditions.push(
			lead === NONE
				? { key: "lead", op: turned("lead") ? "isNotEmpty" : "isEmpty", value: null }
				: { key: "lead", op: turned("lead") ? "isNot" : "is", value: [lead] },
		)
	}
	const words = chosen.name[0]?.trim() ?? ""
	if (words !== "") {
		conditions.push({ key: "title", op: turned("name") ? "notContains" : "contains", value: words })
	}
	return { conditions, match: "all" }
}

/** The fields as properties, each with the values it can keep. */
const fieldsOf = (
	people: ReadonlyArray<Person>,
): Readonly<Record<ProjectFilterField, Property>> => ({
	status: projectStatusField,
	priority: priorityField,
	lead: leadField(people),
	health: healthField,
	name: { key: "name", label: LABELS.name, kind: "text" },
})

/** What a chosen value reads as: its option's label, or the field's words for "none". */
const valueLabel = (field: Property, value: string) =>
	value === NONE
		? (field.empty ?? "None")
		: (field.options?.find((option) => option.value === value)?.label ?? value)

export interface ProjectFilterData {
	readonly chosen: ProjectChosen
	readonly people: ReadonlyArray<Person>
}

/** What is chosen, as a bar of its own under the toolbar: a chip per filter, a "+", Clear. */
export const ProjectFilterChips = <M, R = never>(
	h: Html.H<M>,
	options: ProjectFilterData & {
		readonly removed: (field: ProjectFilterField) => M
		readonly reopened: (field: ProjectFilterField) => M
		readonly added: M
		readonly cleared: M
		readonly end?: View.Content<M, R> | null
	},
) => {
	const { chosen } = options
	const fields = fieldsOf(options.people)
	return FilterChipRow(h, {
		chips: PROJECT_FILTER_FIELDS.flatMap((key) =>
			chosen[key].length === 0
				? []
				: [
						{
							key,
							label: LABELS[key],
							icon: MARKS[key],
							words:
								key === "name"
									? `${chosen.not.includes(key) ? "doesn't contain" : "contains"} “${chosen.name[0] ?? ""}”`
									: chosen[key].map((value) => valueLabel(fields[key], value)).join(", "),
							is: key !== "name",
							not: chosen.not.includes(key),
						},
					],
		),
		removed: options.removed,
		reopened: options.reopened,
		added: options.added,
		cleared: options.cleared,
		end: options.end ?? null,
	})
}

/** The toolbar's Filter button and its menu: the fields, or one field's values. */
export const ProjectFilterButton = <M>(
	h: Html.H<M>,
	options: ProjectFilterData & {
		readonly menu: ProjectFilterMenu
		readonly messages: FilterButtonMessages<M>
	},
) => {
	const { chosen, menu } = options
	const fields = fieldsOf(options.people)
	const turn = (field: ProjectFilterField) => [
		{ value: NOT, label: "Is not", checked: chosen.not.includes(field) },
	]
	const typed = menu?.query.trim() ?? ""
	/** the field whose values are offered; null while the fields are */
	const step = menu === null || menu.step === "fields" ? null : menu.step
	const items =
		menu === null
			? []
			: step === null
				? [
						...PROJECT_FILTER_FIELDS.flatMap((key) =>
							TAKES[key] === "typed"
								? []
								: [
										{
											value: key,
											label: LABELS[key],
											checked: chosen[key].length > 0,
										},
									],
						),
						// words typed are the name's
						...(typed === ""
							? []
							: [{ value: `name:${typed}`, label: `Name contains “${typed}”`, checked: false }]),
						// typing finds a value of any field at once: "Status › Started"
						...(typed === ""
							? []
							: PROJECT_FILTER_FIELDS.filter((key) => TAKES[key] !== "typed").flatMap((key) =>
									choiceItems({ ...fields[key], required: true }, null, NONE)
										.filter((item) => item.label.toLowerCase().includes(typed.toLowerCase()))
										.map((item) => ({
											value: `${key}:${item.value}`,
											label: `${LABELS[key]} › ${item.label}`,
											checked: chosen[key].includes(item.value),
										})),
								)),
					].slice(0, 20)
				: TAKES[step] === "typed"
					? turn(step)
					: [
							...turn(step),
							...(TAKES[step] === "many" || fields[step].required === true
								? []
								: [
										{
											value: NONE,
											label: fields[step].empty ?? "None",
											checked: chosen[step][0] === NONE,
										},
									]),
							...choiceItems({ ...fields[step], required: true }, null, NONE).map((item) => ({
								...item,
								checked: chosen[step].includes(item.value),
							})),
						]
	return FilterButton(h, {
		open: menu !== null,
		lit: anyProjectChosen(chosen),
		query: menu?.query ?? "",
		items,
		none: NONE,
		field: step === null ? undefined : LABELS[step],
		multi: menu !== null && (step === null || TAKES[step] === "many"),
		shortcut: "F",
		messages: options.messages,
	})
}
