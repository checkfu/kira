import type { Trigger } from "@kira/board/Automations"
import type { Filter } from "@kira/board/Questions"
import type { View } from "@kira/board/Views"
import { filterOf } from "./FilterBar.ts"
import type { Chosen } from "./FilterBar.ts"
import type { Status } from "./Issue.ts"

// "Automate…" on a saved view: a queue of the issues the list shows, each starting one run as it
// comes into it. A queue knows an issue's status, priority, assignee and project. A list narrowed
// by anything else is not offered as one, since its queue would work issues the list doesn't show.

/** The statuses a list's tab shows; undefined for every one. */
export const statusesOf = (tab: View["tab"]): ReadonlyArray<Status> | undefined =>
	tab === "all" ? undefined : tab === "backlog" ? ["backlog"] : ["todo", "in_progress", "in_review"]

/** What the filter bar narrows by that a queue can't ask, as the bar names it. */
const BEYOND = [
	["delegate", "bot"],
	["parent", "parent"],
	["outside", "outside"],
	["labels", "labels"],
	["archived", "archived"],
] as const

export type ViewQueue =
	| { readonly _tag: "Queue"; readonly trigger: Trigger }
	/** the list can't be a queue, and why */
	| { readonly _tag: "Not"; readonly why: string }

const among = (column: string, values: ReadonlyArray<string>): Filter =>
	values.length === 1 && values[0] !== undefined
		? { column, op: "eq", value: values[0] }
		: { column, op: "in", value: values }

/** The queue of what a list shows; `me` is its reader, whose issues the "mine" list holds. */
export const queueOfView = (
	list: {
		readonly home: string
		readonly tab: View["tab"]
		readonly chosen: Chosen
	},
	me: string | undefined,
): ViewQueue => {
	const asked = filterOf(list.chosen)
	const beyond = BEYOND.flatMap(([field, name]) => (asked[field] === undefined ? [] : [name]))
	if (beyond.length > 0) {
		return { _tag: "Not", why: `not with its ${beyond.join(" and ")} filter` }
	}
	const mine = list.home === "mine"
	if (mine && me === undefined) {
		return { _tag: "Not", why: "not yet" }
	}
	const tab = mine ? undefined : statusesOf(list.tab)
	const statuses =
		tab === undefined
			? asked.statuses
			: tab.filter((status) => asked.statuses === undefined || asked.statuses.includes(status))
	if (statuses?.length === 0) {
		return { _tag: "Not", why: "it shows nothing" }
	}
	const assignee = mine ? me : asked.assignee
	const project = mine || list.home === "all" ? asked.project : list.home
	const filters: ReadonlyArray<Filter> = [
		...(statuses === undefined ? [] : [among("status", statuses)]),
		...(asked.priorities === undefined ? [] : [among("priority", asked.priorities)]),
		...(assignee === undefined
			? []
			: [{ column: "assignee", op: "eq", value: assignee } satisfies Filter]),
		...(project === undefined
			? []
			: [{ column: "project", op: "eq", value: project } satisfies Filter]),
	]
	return filters.length === 0
		? { _tag: "Not", why: "filter it first" }
		: { _tag: "Queue", trigger: { kind: "queue", view: "lake_issues", filters, on: ["issue"] } }
}

/** An issue coming to a status, in the project whose board it is on when it is one's. */
export const comesTo = (status: Status, project: string | null | undefined): Trigger => ({
	kind: "event",
	on: "issue",
	...(project === undefined || project === null ? {} : { project }),
	when: { kind: "changed", field: "status" },
	conditions: [{ field: "status", is: status }],
})
