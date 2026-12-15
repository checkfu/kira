import type { TableView } from "@kira/board/TableViews"
import { AppRoute } from "../routes.ts"

// What a table's view is called and where it is: its tab says so, and so does a doc that shows it.

/** What a view's tab says. */
export const viewName = (view: TableView): string =>
	view.name === "" ? (view.layout === "board" ? "Board" : "All rows") : view.name

/** The address of one of a table's views: the table's own for its first. */
export const viewRoute = (table: string, views: ReadonlyArray<TableView>, view: string) =>
	AppRoute.Table({
		params: { id: table },
		search: views[0]?.id === view ? {} : { view },
	})
