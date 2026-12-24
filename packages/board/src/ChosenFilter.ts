import { Schema } from "effect"
import { canBeNot } from "./IssueFilters.ts"
import type { FilterField } from "./IssueFilters.ts"
import { Status } from "./Issues.ts"
import type { IssueFilter } from "./Issues.ts"
import type { Day, Priority } from "./Values.ts"
import type { View, ViewChosen } from "./Views.ts"

// What a list's filter bar has chosen, as the board's own filter: a list's page and an agent that
// opens a saved view ask the same question. A pick is a value, or ":none" for "No one".

export const NONE = ":none"

// The ready-made spans of the filter's date fields, worked out from the clock when the filter is
// built, so a saved view that says "this week" always means the week it is opened in. Weeks run
// Monday to Sunday.

/** A day as the board keeps it: 2026-12-20 is 20261220. */
export const dayOf = (at: Date): Day =>
	at.getFullYear() * 10_000 + (at.getMonth() + 1) * 100 + at.getDate()

const plusDays = (at: Date, days: number): Date =>
	new Date(at.getFullYear(), at.getMonth(), at.getDate() + days)

/** The weekday a week starts on, for a calendar that asks: Monday. */
export const WEEK_STARTS_ON = 1

/** The Monday of the week a day falls in. */
const mondayOf = (at: Date): Date => plusDays(at, -((at.getDay() + 6) % 7))

/** What each due-date choice asks of the board: overdue still owed, due this week, or no due day. */
export const dueSpan = (preset: string, now: Date) => {
	switch (preset) {
		case "overdue":
			return { to: dayOf(plusDays(now, -1)), open: true as const }
		case "week":
			return { from: dayOf(mondayOf(now)), to: dayOf(plusDays(mondayOf(now), 6)) }
		case "none":
			return { none: true as const }
		default:
			return undefined
	}
}

/** When a day starts, in milliseconds. */
const startOf = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()

/** What each filed-or-changed choice asks of the board: a span of milliseconds, whole days. */
export const timeSpan = (preset: string, now: Date) => {
	switch (preset) {
		case "today":
			return { from: startOf(now), to: startOf(plusDays(now, 1)) - 1 }
		case "week":
			return { from: startOf(mondayOf(now)), to: startOf(plusDays(mondayOf(now), 7)) - 1 }
		case "month":
			return {
				from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
				to: new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime() - 1,
			}
		default:
			return undefined
	}
}

/** What a list does with archived issues: one choice of three, hiding them unless asked. */
export const ArchivedChoice = Schema.Literals(["hide", "show", "only"])
type ArchivedChoice = typeof ArchivedChoice.Type

/**
 * Each archived choice's words, and what the filter holds for it: nothing for the list's own
 * (hide). "shown" is the word saved views and addresses have held for "show" since before "only".
 */
export const ARCHIVED: Readonly<
	Record<ArchivedChoice, { readonly label: string; readonly picks: ReadonlyArray<string> }>
> = {
	hide: { label: "Hide archived", picks: [] },
	show: { label: "Show archived", picks: ["shown"] },
	only: { label: "Only archived", picks: ["only"] },
}

/** The archived choice the filter's values hold; anything else (none, ":none", unknown) is hide. */
export const archivedChoice = (picks: ReadonlyArray<string>): ArchivedChoice =>
	ArchivedChoice.literals.find((choice) => ARCHIVED[choice].picks[0] === picks[0]) ?? "hide"

/** What the filter holds for an archived choice. */
export const archivedPicks = (choice: ArchivedChoice): ReadonlyArray<string> =>
	ARCHIVED[choice].picks

export const decodeArchived = Schema.decodeUnknownOption(ArchivedChoice)

/**
 * What a list keeps of the board's answer for the filter's archived values: with "Only archived",
 * the archived issues alone. The board reads archived ones too or none, so "only" narrows here.
 */
export const keptBy = <I extends { readonly archived: boolean }>(
	archived: ReadonlyArray<string>,
	issues: ReadonlyArray<I>,
): ReadonlyArray<I> =>
	archivedChoice(archived) === "only" ? issues.filter((issue) => issue.archived) : issues

const decodeStatuses = Schema.decodeUnknownOption(Schema.Array(Status))
const decodePriorities = Schema.decodeUnknownOption(
	Schema.Array(Schema.Literals(["urgent", "high", "medium", "low", "none"])),
)

/** A one-value field's choice: its value, or null for "no one" or "no project". */
const one = (values: ReadonlyArray<string>) => (values[0] === NONE ? null : values[0])

/**
 * The board's filter for what is chosen: statuses and priorities, an assignee, a project, the dates
 * and words. A field turned round ("is not") goes in `without`, or flips its span. `now` is the
 * clock the ready-made date spans are worked from.
 */
export const filterOf = (chosen: ViewChosen, now: Date) => {
	const statuses = decodeStatuses(chosen.status)
	const priorities = decodePriorities(chosen.priority)
	const not = (field: FilterField) => chosen.not.includes(field) && canBeNot(field)
	const hasStatuses = chosen.status.length > 0 && statuses._tag === "Some"
	const hasPriorities = chosen.priority.length > 0 && priorities._tag === "Some"
	const due = chosen.due[0] === undefined ? undefined : dueSpan(chosen.due[0], now)
	const created = chosen.created[0] === undefined ? undefined : timeSpan(chosen.created[0], now)
	const updated = chosen.updated[0] === undefined ? undefined : timeSpan(chosen.updated[0], now)
	const words = chosen.title[0]?.trim() ?? ""
	const without = {
		...(hasStatuses && not("status") && statuses._tag === "Some"
			? { statuses: statuses.value satisfies ReadonlyArray<Status> }
			: {}),
		...(hasPriorities && not("priority") && priorities._tag === "Some"
			? { priorities: priorities.value satisfies ReadonlyArray<Priority> }
			: {}),
		...(chosen.assignee.length > 0 && not("assignee")
			? { assignees: [one(chosen.assignee) ?? null] }
			: {}),
		...(chosen.delegate.length > 0 && not("delegate")
			? { delegates: [one(chosen.delegate) ?? null] }
			: {}),
		...(chosen.project.length > 0 && not("project")
			? { projects: [one(chosen.project) ?? null] }
			: {}),
		...(chosen.milestone.length > 0 && not("milestone")
			? { milestones: [one(chosen.milestone) ?? null] }
			: {}),
		...(chosen.cycle.length > 0 && not("cycle") ? { cycles: [one(chosen.cycle) ?? null] } : {}),
		...(chosen.parent.length > 0 && not("parent") ? { parents: [one(chosen.parent) ?? null] } : {}),
		...(chosen.labels.length > 0 && not("labels") ? { labels: chosen.labels } : {}),
		...(chosen.creator.length > 0 && not("creator") && one(chosen.creator) !== null
			? { creators: [one(chosen.creator) ?? ""] }
			: {}),
	}
	return {
		...(hasStatuses && !not("status") && statuses._tag === "Some"
			? { statuses: statuses.value satisfies ReadonlyArray<Status> }
			: {}),
		...(hasPriorities && !not("priority") && priorities._tag === "Some"
			? { priorities: priorities.value satisfies ReadonlyArray<Priority> }
			: {}),
		...(chosen.assignee.length > 0 && !not("assignee")
			? { assignee: one(chosen.assignee) ?? null }
			: {}),
		...(chosen.delegate.length > 0 && !not("delegate")
			? { delegate: one(chosen.delegate) ?? null }
			: {}),
		...(chosen.project.length > 0 && !not("project")
			? { project: one(chosen.project) ?? null }
			: {}),
		...(chosen.milestone.length > 0 && !not("milestone")
			? { milestone: one(chosen.milestone) ?? null }
			: {}),
		...(chosen.cycle.length > 0 && !not("cycle") ? { cycle: one(chosen.cycle) ?? null } : {}),
		...(chosen.creator.length > 0 && !not("creator") && one(chosen.creator) !== null
			? { createdBy: one(chosen.creator) ?? "" }
			: {}),
		...(chosen.member.length > 0 && one(chosen.member) !== null
			? { projectMember: one(chosen.member) ?? "" }
			: {}),
		...(Object.keys(without).length > 0 ? { without } : {}),
		...(due === undefined
			? {}
			: { due: { ...due, ...(not("due") ? { not: true as const } : {}) } }),
		...(created === undefined
			? {}
			: { created: { ...created, ...(not("created") ? { not: true as const } : {}) } }),
		...(updated === undefined
			? {}
			: { updated: { ...updated, ...(not("updated") ? { not: true as const } : {}) } }),
		...(words === ""
			? {}
			: { title: { text: words, ...(not("title") ? { not: true as const } : {}) } }),
		// the board answers archived ones too or not at all: "only" is narrowed by the list (`keptBy`)
		...(archivedChoice(chosen.archived) === "hide" ? {} : { archived: true }),
		...(chosen.parent.length > 0 && !not("parent") ? { parent: one(chosen.parent) ?? null } : {}),
		...(chosen.outside[0] === "yes" || chosen.outside[0] === "no"
			? { outside: chosen.outside[0] === "yes" }
			: {}),
		// read by the board, so the filter holds past the first page
		...(chosen.labels.length > 0 && !not("labels") ? { labels: chosen.labels } : {}),
	}
}

/** The statuses a list's tab shows, of those its filter keeps; undefined for every one. */
export const statusesOn = (
	tab: View["tab"],
	asked: ReadonlyArray<Status> | undefined,
): ReadonlyArray<Status> | undefined => {
	if (tab === "all") {
		return asked
	}
	const shown: ReadonlyArray<Status> =
		tab === "backlog" ? ["backlog"] : ["todo", "in_progress", "in_review"]
	return asked === undefined ? shown : shown.filter((status) => asked.includes(status))
}

/** The issues a saved view shows, as its page asks the board for them: `me` is whose "mine" it is. */
export const viewFilter = (
	view: Pick<View, "home" | "tab" | "chosen" | "display">,
	me: string,
	now: Date,
): IssueFilter => {
	const asked = filterOf(view.chosen, now)
	const mine = view.home === "mine"
	// a person's own issues are listed whole, without tabs
	const statuses = mine ? asked.statuses : statusesOn(view.tab, asked.statuses)
	return {
		...asked,
		...(statuses === undefined ? {} : { statuses }),
		...(mine ? { assignee: me } : view.home === "all" ? {} : { project: view.home }),
		...(view.display?.subIssues === false && view.chosen.parent.length === 0
			? { parent: null }
			: {}),
	}
}
