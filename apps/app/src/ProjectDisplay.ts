import type { Property, Sort } from "./ui/uicontext/components/domain/Record.ts"
import { TITLE } from "./ui/uicontext/components/domain/RecordQuery.ts"

// How the Projects list shows its rows: the groupings and orders its Display offers, and the
// properties a row can show. The panel is the issues' (DisplayPanel.ts); these are the choices it
// is given. The projects are all in the page, so the list groups and sorts them itself.

/** The projects as rows, or over time (ProjectTimeline.ts). */
export const PROJECT_LAYOUTS = [
	{ value: "list", label: "List" },
	{ value: "timeline", label: "Timeline" },
] as const

export const PROJECT_GROUPINGS: ReadonlyArray<{ readonly value: string; readonly label: string }> =
	[
		{ value: "none", label: "No grouping" },
		{ value: "status", label: "Status" },
		{ value: "priority", label: "Priority" },
		{ value: "lead", label: "Lead" },
	]

export const PROJECT_ORDERINGS: ReadonlyArray<{ readonly value: string; readonly label: string }> =
	[
		{ value: "priority", label: "Priority" },
		{ value: "name", label: "Name" },
		{ value: "target", label: "Target date" },
		{ value: "progress", label: "Progress" },
		{ value: "issues", label: "Most issues" },
	]

/** What a row can show, each named for the column that draws it. */
export const PROJECT_PROPERTIES: ReadonlyArray<{ readonly key: string; readonly label: string }> = [
	{ key: "priority", label: "Priority" },
	{ key: "status", label: "Status" },
	{ key: "target", label: "Target date" },
	{ key: "issues", label: "Issues" },
	{ key: "progress", label: "Progress" },
	{ key: "lead", label: "Lead" },
]

/** A grouping the menu still offers: one kept from before that it no longer does is none chosen. */
const offered = (grouping: string | null): string | null =>
	PROJECT_GROUPINGS.some(({ value }) => value === grouping) ? grouping : null

/** The field a grouping keeps rows together by. */
const groupField = (grouping: string): string | null => (grouping === "none" ? null : grouping)

const sortOf = (ordering: string): ReadonlyArray<Sort> => {
	switch (ordering) {
		case "name":
			return [{ key: TITLE, direction: "asc" }]
		// the day, not the words a row shows: those sort as letters
		case "target":
			return [{ key: "targetDay", direction: "asc" }]
		case "progress":
			return [{ key: "progress", direction: "desc" }]
		case "issues":
			return [{ key: "issues", direction: "desc" }]
		default:
			return [{ key: "priority", direction: "asc" }]
	}
}

/** The list's view for the Display choices: its groups, a second grouping, its order. */
export const projectViewOf = (display: {
	readonly grouping: string | null
	readonly subGrouping: string | null
	readonly ordering: string | null
	readonly emptyGroups: boolean
}) => {
	const by = offered(display.grouping) ?? "status"
	const under = offered(display.subGrouping)
	const second =
		under === null || under === "none" || by === "none" || under === by ? null : groupField(under)
	return {
		groupBy: groupField(by),
		...(second === null ? {} : { subGroupBy: second }),
		...(display.emptyGroups ? { emptyGroups: true } : {}),
		sort: sortOf(display.ordering ?? "priority"),
	}
}

/** The target day as a field a list can sort by, hidden from every row. */
export const targetDayField: Property = {
	key: "targetDay",
	label: "Target date",
	kind: "date",
	empty: "No target",
	readOnly: "Set on the project's page",
}
