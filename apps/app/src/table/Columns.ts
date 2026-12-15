import type { DataTable, TableField } from "@kira/board/DataTables"
import type { SortBy, TableView, ViewChange } from "@kira/board/TableViews"
import type { Html } from "effect/ui/html"
import type { View } from "../ui/uicontext/components/domain/Record.ts"
import { TITLE } from "../ui/uicontext/components/domain/RecordQuery.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"

// A table's view as the grid takes it, for everyone: its columns' order, their widths, which are
// hidden, and how the rows are sorted and grouped. The grid draws them and asks for the next view whole; what is kept is the part that moved.
// The grid calls the title's column `TITLE`; the board knows it by its field.

type Arranged = Pick<View, "order" | "hidden" | "widths" | "sort" | "groupBy">

/** The view a table is shown by: the one asked for, or its first when there is none like it. */
export const shownView = (table: DataTable, asked?: string): TableView =>
	table.views.find((view) => view.id === asked) ?? table.views[0]

const sameSort = (a: ReadonlyArray<SortBy>, b: ReadonlyArray<SortBy>): boolean =>
	a.length === b.length &&
	a.every(({ field, direction }, n) => b[n]?.field === field && b[n]?.direction === direction)

/** The columns a view shows, in its order; one it does not name comes after, as it was added. */
export const columnsShown = (
	view: TableView,
	fields: ReadonlyArray<TableField>,
): ReadonlyArray<TableField> => {
	const place = (field: TableField) => {
		const at = view.order.indexOf(field.id)
		return at === -1 ? view.order.length : at
	}
	return fields
		.filter((field) => !field.retired && !view.hidden.includes(field.id))
		.toSorted((a, b) => place(a) - place(b))
}

/** What the grid is told of the view. */
export const arranged = (view: TableView, title: TableField | undefined) => ({
	order: view.order,
	hidden: view.hidden,
	widths: Object.fromEntries(
		Object.entries(view.widths).map(([field, width]) => [
			field === title?.id ? TITLE : field,
			width,
		]),
	),
	sort: view.sort.map(({ field, direction }) => ({
		key: field === title?.id ? TITLE : field,
		direction,
	})),
	groupBy: view.group,
})

/** What moved between the view as it was and as the grid asks for them. */
export const columnChanges = (
	view: TableView,
	title: TableField | undefined,
	next: Arranged,
): ReadonlyArray<ViewChange> => {
	const was = arranged(view, title)
	const sort = next.sort.flatMap(({ key, direction }) => {
		const field = key === TITLE ? title?.id : key
		return field === undefined ? [] : [{ field, direction }]
	})
	const sorted: ReadonlyArray<ViewChange> = sameSort(sort, view.sort)
		? []
		: [{ _tag: "Sorted", view: view.id, sort }]
	const grouped: ReadonlyArray<ViewChange> =
		next.groupBy === view.group ? [] : [{ _tag: "Grouped", view: view.id, group: next.groupBy }]
	const widened = Object.entries(next.widths ?? {}).flatMap(([key, width]): Array<ViewChange> => {
		const field = key === TITLE ? title?.id : key
		return field === undefined || was.widths[key] === width
			? []
			: [{ _tag: "Widened", view: view.id, field, width }]
	})
	const order = next.order ?? []
	const ordered: ReadonlyArray<ViewChange> =
		order.join() === was.order.join()
			? []
			: [{ _tag: "Ordered", view: view.id, fields: [...order] }]
	const shown = (field: string): ViewChange => ({
		_tag: "Shown",
		view: view.id,
		field,
		shown: !next.hidden.includes(field),
	})
	const turned = [
		...next.hidden.filter((field) => !was.hidden.includes(field)),
		...was.hidden.filter((field) => !next.hidden.includes(field)),
	]
	return [...widened, ...ordered, ...turned.map(shown), ...sorted, ...grouped]
}

const SHOW_ALL = ":show-all"

/**
 * Properties: each column but the title's, ticked while it shows, in the order they show. A press
 * hides or shows one and leaves the menu open for the next; Show all brings every one back.
 */
export const propertiesMenu = <M>(
	h: Html.H<M>,
	{
		columns,
		view,
		disabled,
		onChange,
	}: {
		/** the columns in the view's order, hidden ones too */
		readonly columns: ReadonlyArray<TableField>
		readonly view: TableView
		readonly disabled: boolean
		readonly onChange: (changes: ReadonlyArray<ViewChange>) => M
	},
) => {
	const hidden = columns.filter((field) => view.hidden.includes(field.id))
	const turn = (field: string, shown: boolean): ViewChange => ({
		_tag: "Shown",
		view: view.id,
		field,
		shown,
	})
	return Menu(h, {
		key: "properties",
		props: {
			label: hidden.length === 0 ? "Properties" : `Properties, ${hidden.length} hidden`,
			size: "sm",
			emphasis: "ghost",
			quiet: hidden.length === 0,
			align: "end",
			title: "Properties",
			disabled: disabled || columns.length === 0,
			entries: [
				...columns.map((field) => ({
					_tag: "Checkbox" as const,
					value: field.id,
					label: field.name,
					checked: !view.hidden.includes(field.id),
				})),
				...(hidden.length === 0
					? []
					: [
							{ _tag: "Separator" as const },
							{ _tag: "Item" as const, value: SHOW_ALL, label: "Show all" },
						]),
			],
		},
		onEmit: only({
			RequestedToggle: ({ value, checked }) => onChange([turn(value, checked)]),
			RequestedPick: () => onChange(hidden.map((field) => turn(field.id, true))),
		}),
	})
}
