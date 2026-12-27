import type { TableView } from "@kira/board/TableViews"
import { AppRoute } from "../routes.ts"

/** The address of one of a table's views: the table's own for its first. */
export const viewRoute = (table: string, views: ReadonlyArray<TableView>, view: string) =>
	AppRoute.Table({
		params: { id: table },
		search: views[0]?.id === view ? {} : { view },
	})
