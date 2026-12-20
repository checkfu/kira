import type { TableView } from "@kira/board/TableViews"
import { AppRoute } from "../routes.ts"

// What a table's view is called and where it is: its tab says so, and so does a doc that shows it.

/** What an unnamed view is called: the first is all the rows whatever its layout, another its layout. */
const called = (view: TableView, first: boolean) =>
	view.name !== "" ? view.name : first || view.layout !== "board" ? "All rows" : "Board"

/**
 * What a view's tab says, among the table's views: its name, or for an unnamed one what it is,
 * counted ("Board 2") where a view before it is called the same, so no two tabs read alike.
 */
export const viewName = (view: TableView, views: ReadonlyArray<TableView>): string => {
	const at = views.findIndex((each) => each.id === view.id)
	const name = called(view, at === 0)
	if (view.name !== "" || at < 0) {
		return name
	}
	const before = views.slice(0, at).filter((each, index) => called(each, index === 0) === name)
	return before.length === 0 ? name : `${name} ${before.length + 1}`
}

/** The address of one of a table's views: the table's own for its first. */
export const viewRoute = (table: string, views: ReadonlyArray<TableView>, view: string) =>
	AppRoute.Table({
		params: { id: table },
		search: views[0]?.id === view ? {} : { view },
	})
