import { mineTab } from "@kira/board/Views"
import type { Trigger } from "@kira/board/Automations"
import type { Filter } from "@kira/board/Questions"
import { viewFilter } from "@kira/board/ChosenFilter"
import type { View } from "@kira/board/Views"
import type { Status } from "./Issue.ts"

// "Automate…" on a saved view: a queue of the issues the list shows, each starting one run as it
// comes into it. A queue knows an issue's status, priority, assignee and project. A list narrowed
// by anything else is not offered as one, since its queue would work issues the list doesn't show.

const filterNames = new Map([
	["delegate", "bot"],
	["createdBy", "creator"],
	["followedBy", "subscription"],
	["touchedBy", "activity"],
	["projectMember", "project member"],
	["without", "exclusion"],
	["due", "due date"],
	["created", "creation date"],
	["updated", "update date"],
])

type ViewQueue =
	| { readonly _tag: "Queue"; readonly trigger: Trigger }
	/** the list can't be a queue, and why */
	| { readonly _tag: "Not"; readonly why: string }

const among = (column: string, values: ReadonlyArray<string>): Filter =>
	values.length === 1 && values[0] !== undefined
		? { column, op: "eq", value: values[0] }
		: { column, op: "in", value: values }

/** The queue of what a list shows; `me` is its reader, whose issues the "mine" list holds. */
export const queueOfView = (
	list: Pick<View, "home" | "tab" | "chosen" | "display">,
	me: string | undefined,
): ViewQueue => {
	if (mineTab(list.home) !== undefined && me === undefined) {
		return { _tag: "Not", why: "not yet" }
	}
	const { statuses, priorities, project, assignee, ...rest } = viewFilter(
		list,
		me ?? "",
		new Date(),
	)
	const beyond = Object.keys(rest).map((field) => filterNames.get(field) ?? field)
	if (beyond.length > 0) {
		return { _tag: "Not", why: `not with its ${beyond.join(" and ")} filter` }
	}
	if (statuses?.length === 0) {
		return { _tag: "Not", why: "it shows nothing" }
	}
	const filters: ReadonlyArray<Filter> = [
		...(statuses === undefined ? [] : [among("status", statuses)]),
		...(priorities === undefined ? [] : [among("priority", priorities)]),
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
