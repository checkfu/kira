import type { DataTable, TableField } from "@kira/board/DataTables"
import type { TableView, ViewChange } from "@kira/board/TableViews"
import type { Html } from "effect/ui/html"
import type { View } from "../ui/uicontext/components/domain/Record.ts"
import { TITLE } from "../ui/uicontext/components/domain/RecordQuery.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"

// A table's columns as its view keeps them, for everyone: their order, their widths and which are
// hidden. The grid draws them and asks for the next view whole; what is kept is the part that moved.
// The grid calls the title's column `TITLE`; the board knows it by its field.

type Arranged = Pick<View, "order" | "hidden" | "widths">

/** The view a table is shown by: its first. */
export const shownView = (table: DataTable): TableView => table.views[0]

/** What the grid is told of the columns. */
export const arranged = (view: TableView, title: TableField | undefined) => ({
	order: view.order,
	hidden: view.hidden,
	widths: Object.fromEntries(
		Object.entries(view.widths).map(([field, width]) => [
			field === title?.id ? TITLE : field,
			width,
		]),
	),
})

/** What moved between the columns as they were and as the grid asks for them. */
export const columnChanges = (
	view: TableView,
	title: TableField | undefined,
	next: Arranged,
): ReadonlyArray<ViewChange> => {
	const was = arranged(view, title)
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
	return [...widened, ...ordered, ...turned.map(shown)]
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
