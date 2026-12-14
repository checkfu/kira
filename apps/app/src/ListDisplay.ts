import type { IssueGroup, IssueOrder } from "@kira/board/Issues"
import type { ViewGrouping, ViewOrdering } from "@kira/board/Views"
import type { Html } from "effect/ui/html"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"

// How a list shows its rows: what keeps them together (grouping) and their order. Null is the
// list's own: grouped by status, by priority then number. The board reads in the same order, so
// a group's rows come in together as the reader scrolls.

const GROUPINGS: ReadonlyArray<{ readonly value: ViewGrouping; readonly label: string }> = [
	{ value: "none", label: "No grouping" },
	{ value: "status", label: "Status" },
	{ value: "project", label: "Project" },
	{ value: "assignee", label: "Assignee" },
	{ value: "priority", label: "Priority" },
]
const ORDERINGS: ReadonlyArray<{ readonly value: ViewOrdering; readonly label: string }> = [
	{ value: "priority", label: "Priority" },
	{ value: "newest", label: "Newest" },
	{ value: "oldest", label: "Oldest" },
	{ value: "updated", label: "Last updated" },
	{ value: "due", label: "Due date" },
]

/** A list's two layouts: rows, or a column per status. */
type Layout = "list" | "board"
const LAYOUTS: ReadonlyArray<{ readonly value: Layout; readonly label: string }> = [
	{ value: "list", label: "List" },
	{ value: "board", label: "Board" },
]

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

/** How the list draws what it holds: the field its groups are by, and the sort within them. */
export const shownOf = (grouping: ViewGrouping | null, ordering: ViewOrdering | null) => ({
	groupBy: grouping === "none" ? null : (grouping ?? "status"),
	// newest, oldest, last updated and due are the board's order as it came; priority is sorted
	// again as rows move
	sort:
		(ordering ?? "priority") === "priority" ? [{ key: "priority", direction: "asc" as const }] : [],
})

/**
 * The list toolbar's Display menu: Grouping and Ordering, each one choice among a few. A board's
 * columns are its groups: without `picked.grouping` the menu offers the ordering alone.
 */
export const DisplayMenu = <M>(
	h: Html.H<M>,
	shown: { readonly grouping: ViewGrouping | null; readonly ordering: ViewOrdering | null },
	picked: { readonly grouping?: (value: string) => M; readonly ordering: (value: string) => M },
	/**
	 * A narrow frame's toolbar: the button is its icon alone, and the menu holds the List and
	 * Board switch that has no room beside it.
	 */
	narrow?: { readonly layout: Layout; readonly chose: (layout: Layout) => M },
) =>
	Menu(h, {
		key: "display",
		props: {
			label: "Display",
			emphasis: "ghost",
			size: "sm",
			icon: "sliders",
			iconOnly: narrow !== undefined,
			entries: [
				...(narrow === undefined
					? []
					: [
							{
								_tag: "Radio" as const,
								group: "layout",
								label: "Layout",
								value: narrow.layout,
								options: LAYOUTS,
							},
							{ _tag: "Separator" as const },
						]),
				...(picked.grouping === undefined
					? []
					: [
							{
								_tag: "Radio" as const,
								group: "grouping",
								label: "Grouping",
								value: shown.grouping ?? "status",
								options: GROUPINGS,
							},
							{ _tag: "Separator" as const },
						]),
				{
					_tag: "Radio" as const,
					group: "ordering",
					label: "Ordering",
					value: shown.ordering ?? "priority",
					options: ORDERINGS,
				},
			],
		},
		onEmit: only({
			RequestedPickRadio: ({ group, value }) =>
				group === "layout"
					? narrow?.chose(value === "board" ? "board" : "list")
					: group === "grouping"
						? picked.grouping?.(value)
						: picked.ordering(value),
		}),
	})
