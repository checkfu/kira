import { Schema } from "effect"
import type { IssueGroup } from "./IssueGroups.ts"
import type { IssueOrder } from "./IssueOrders.ts"
import type { Status } from "./Issues.ts"

// Where an issue stands in a list ("6 / 215"), read in the order the list itself is paged in
// (Issues.ts `place`), with the issues around it: what its page goes on to without the list.

/** An issue of a list, as far as its address needs it. */
export const IssueStop = Schema.Struct({ number: Schema.Int, title: Schema.String })
export type IssueStop = typeof IssueStop.Type

/** How many issues are told on each side of the one asked about. */
export const PLACE_REACH = 50

export const PlaceInList = Schema.Struct({
	/** from 1; null when the list does not hold the issue */
	place: Schema.NullOr(Schema.Int),
	/** how many issues the list holds in all */
	of: Schema.Int,
	/** the issue itself and those up to `PLACE_REACH` before and after it, in the list's order */
	near: Schema.Array(IssueStop),
})
export type PlaceInList = typeof PlaceInList.Type

/** The order a list is read in. */
export interface PlaceRead {
	readonly order?: IssueOrder
	readonly group?: IssueGroup
	/** a board's statuses, as its columns stand: read column by column, in place of `group` */
	readonly columns?: ReadonlyArray<Status>
}
