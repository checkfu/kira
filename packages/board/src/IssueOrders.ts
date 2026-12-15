import { Schema } from "effect"

// The orders an issue list is read in: one table, read by the server that pages a list (Issues.ts),
// the saved views that keep an order (Views.ts) and the page that offers it (apps/app ListDisplay.ts).

/** What a view may order by: each is offered by Display. */
export const VIEW_ORDER_KEYS = [
	"priority",
	"newest",
	"oldest",
	"updated",
	"due",
	"title",
	"manual",
] as const

/**
 * The order of a list's rows: null is the list's own (by priority, then number). "updated" is the
 * last changed first; "due" the soonest due day first, those with none after; "title" A to Z; "manual" the order
 * people have put the issues in by hand, the ones not put anywhere yet first, newest first.
 */
export const ViewOrdering = Schema.Literals(VIEW_ORDER_KEYS)
export type ViewOrdering = typeof ViewOrdering.Type

/** What each order is called where it is offered: one for each, or this does not type. */
export const ORDER_LABELS = {
	priority: "Priority",
	newest: "Newest",
	oldest: "Oldest",
	updated: "Last updated",
	due: "Due date",
	title: "Title",
	manual: "Manual",
} as const satisfies Readonly<Record<ViewOrdering, string>>

/**
 * The orders a list is read in: those a view keeps, and the board's (status, priority), which is
 * the list's own and no view's choice.
 */
export const IssueOrder = Schema.Literals([...VIEW_ORDER_KEYS, "board"])
export type IssueOrder = typeof IssueOrder.Type
