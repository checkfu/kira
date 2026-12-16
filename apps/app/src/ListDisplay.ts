import { ISSUE_GROUP_KEYS, ISSUE_GROUP_LABELS } from "@kira/board/IssueGroups"
import { ISSUE_LAYOUT_KEYS, LAYOUT_LABELS } from "@kira/board/IssueLayouts"
import type { ViewLayout } from "@kira/board/IssueLayouts"
import { ORDER_LABELS, VIEW_ORDER_KEYS } from "@kira/board/IssueOrders"
import type { IssueGroup, IssueOrder } from "@kira/board/Issues"
import { PLAIN_DISPLAY } from "@kira/board/Views"
import type { ViewDisplay, ViewGrouping, ViewOrdering } from "@kira/board/Views"
import type { Html } from "effect/ui/html"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Schema } from "effect"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import type { MenuEntry } from "./ui/uicontext/components/Menu.ts"
import { toolbarTrigger } from "./ListToolbar.ts"

// How a list shows its rows: what keeps them together (grouping) and their order. Null is the
// list's own: grouped by status, by priority then number. The board reads in the same order, so
// a group's rows come in together as the reader scrolls.

export const GROUPINGS: ReadonlyArray<{ readonly value: ViewGrouping; readonly label: string }> = [
	{ value: "none", label: "No grouping" },
	// every grouping the board knows, by the one table of them
	...ISSUE_GROUP_KEYS.map((value) => ({ value, label: ISSUE_GROUP_LABELS[value] })),
]
export const ORDERINGS: ReadonlyArray<{ readonly value: ViewOrdering; readonly label: string }> =
	VIEW_ORDER_KEYS.map((value) => ({ value, label: ORDER_LABELS[value] }))

/** A list's layouts: rows, a column per status, or a month by due day (the table is IssueLayouts.ts). */
export type Layout = ViewLayout
export const LAYOUTS: ReadonlyArray<{ readonly value: Layout; readonly label: string }> =
	ISSUE_LAYOUT_KEYS.map((value) => ({ value, label: LAYOUT_LABELS[value] }))

export const groupingOf = (value: string): ViewGrouping | undefined =>
	GROUPINGS.find((each) => each.value === value)?.value
export const orderingOf = (value: string): ViewOrdering | undefined =>
	ORDERINGS.find((each) => each.value === value)?.value

/** What the board is asked for: the order its pages come in, and the group kept together. */
export interface ListRead {
	readonly order: IssueOrder
	readonly group?: IssueGroup
}

export const readOf = (grouping: ViewGrouping | null, ordering: ViewOrdering | null): ListRead => {
	const by = grouping ?? "status"
	const order = ordering ?? "priority"
	// the list's own: the board's order, status then priority
	if (by === "status" && order === "priority") {
		return { order: "board" }
	}
	return by === "none" ? { order } : { order, group: by }
}

/** The field of a row a grouping keeps together: most are the column of that name. */
const groupField = (grouping: IssueGroup): string =>
	grouping === "due" ? "dueDay" : grouping === "created" ? "createdMonth" : grouping

/** How the list draws what it holds: the field its groups are by, and the sort within them. */
export const shownOf = (
	grouping: ViewGrouping | null,
	ordering: ViewOrdering | null,
	display: Pick<ViewDisplay, "subGrouping" | "emptyGroups" | "subIssues"> = PLAIN_DISPLAY,
) => ({
	groupBy: grouping === "none" ? null : groupField(grouping ?? "status"),
	// a second grouping inside each group, and the groups that have no rows drawn all the same
	...(display.subGrouping === null ||
	display.subGrouping === "none" ||
	grouping === "none" ||
	display.subGrouping === (grouping ?? "status")
		? {}
		: { subGroupBy: groupField(display.subGrouping) }),
	...(display.emptyGroups ? { emptyGroups: true } : {}),
	// a sub-issue listed sits under its parent, where the parent is listed too
	...(display.subIssues ? { subItems: "parent" } : {}),
	// newest, oldest, last updated and due are the board's order as it came; priority is sorted
	// again as rows move
	sort:
		(ordering ?? "priority") === "priority" ? [{ key: "priority", direction: "asc" as const }] : [],
})

/** What Display's choices are named in a menu's picks: each is a radio group of its own. */
export const DisplayChoice = Schema.Literals(["layout", "grouping", "ordering"])
export type DisplayChoice = typeof DisplayChoice.Type

/**
 * What Display offers, as a menu's entries: the List and Board switch where asked (a narrow
 * frame has no room for it beside the menu), the grouping where the list has groups (a board's
 * columns are its groups), and the order.
 */
export const displayEntries = (
	shown: {
		readonly layout?: Layout | undefined
		readonly grouping: ViewGrouping | null
		readonly ordering: ViewOrdering | null
	},
	groups: boolean,
): ReadonlyArray<MenuEntry> => [
	...(shown.layout === undefined
		? []
		: [
				{
					_tag: "Radio" as const,
					group: "layout",
					label: "Layout",
					value: shown.layout,
					options: LAYOUTS,
				},
				{ _tag: "Separator" as const },
			]),
	...(groups
		? [
				{
					_tag: "Radio" as const,
					group: "grouping",
					label: "Grouping",
					value: shown.grouping ?? "status",
					options: GROUPINGS,
				},
				{ _tag: "Separator" as const },
			]
		: []),
	{
		_tag: "Radio" as const,
		group: "ordering",
		label: "Ordering",
		value: shown.ordering ?? "priority",
		options: ORDERINGS,
	},
]

/**
 * The list toolbar's Display menu: Grouping and Ordering, each one choice among a few. A board's
 * columns are its groups: without `picked.grouping` the menu offers the ordering alone. On a
 * narrow frame the saved views' menu is Display (SavedViews), with the same entries.
 */
export const DisplayMenu = <M>(
	h: Html.H<M>,
	shown: { readonly grouping: ViewGrouping | null; readonly ordering: ViewOrdering | null },
	picked: { readonly grouping?: (value: string) => M; readonly ordering: (value: string) => M },
) =>
	Menu(h, {
		key: "display",
		props: {
			label: "Display",
			...toolbarTrigger(false),
			icon: "sliders",
			iconOnly: false,
			entries: displayEntries(shown, picked.grouping !== undefined),
		},
		onEmit: only({
			RequestedPickRadio: ({ group, value }) =>
				group === "grouping" ? picked.grouping?.(value) : picked.ordering(value),
		}),
	})
