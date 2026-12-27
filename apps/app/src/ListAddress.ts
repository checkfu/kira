import { Schema } from "effect"
import { Status } from "@kira/board/Issues"
import type { IssueFilter } from "@kira/board/Issues"
import { canBeNot, DUE_PRESETS, WHEN_PRESETS } from "@kira/board/IssueFilters"
import { archivedChoice, archivedPicks } from "@kira/board/ChosenFilter"
import { Chosen, FilterField } from "./FilterBar.ts"
import { LABELS_ON_AN_ISSUE as LABELS_A_FILTER } from "@kira/board/Labels"
import type { ListSearch, MineTab } from "./routes.ts"

// An issue list's filter in its address, so a filtered list can be linked to, kept over a reload,
// and drawn live in a doc: `/?status=todo,in_progress&project=proj_…`. The route takes each field
// as a plain string (`ListSearch`, in routes.ts), which never fails, so no address is an error page; `chosenOf` reads them,
// keeping only what the filter bar could have chosen and dropping the rest without a word.

/** The personal tab in a link is always read as the person opening it. */
export const mineFilter = (tab: MineTab, email: string): IssueFilter => {
	switch (tab) {
		case "assigned":
			return { assignee: email }
		case "created":
			return { createdBy: email }
		case "subscribed":
			return { followedBy: email }
		case "activity":
			return { touchedBy: email }
	}
}

/** "No one", "no project": the filter bar's word for none, and the address's. */
const NONE = ":none"
const NONE_IN_ADDRESS = "none"

/** As many values as the filter bar keeps for one field, and no longer than it keeps them. */
const MOST_VALUES = 50
const LONGEST_VALUE = 200

/** An id or an email: one word, no comma, nothing unprintable. */
const isWord = (value: string) => {
	for (const char of value) {
		const code = char.codePointAt(0) ?? 0
		if (code <= 0x20 || code === 0x7f || char === "," || /\s/u.test(char)) {
			return false
		}
	}
	return true
}

const isStatus = Schema.is(Status)
const PRIORITIES: ReadonlySet<string> = new Set(["urgent", "high", "medium", "low", "none"])

/** The values one field may hold, read from what the address said. */
const valuesOf = (said: string | undefined): ReadonlyArray<string> => {
	if (said === undefined) {
		return []
	}
	const seen = new Set<string>()
	for (const part of said.split(",")) {
		const value = part.trim()
		if (value !== "" && value.length <= LONGEST_VALUE && isWord(value)) {
			seen.add(value)
		}
		if (seen.size === MOST_VALUES) {
			break
		}
	}
	return [...seen]
}

/** Words typed, kept whole: one value, as long as a title word search takes. */
const typedOf = (said: string | undefined): ReadonlyArray<string> => {
	const words = said?.trim() ?? ""
	return words === "" || words.length > LONGEST_VALUE ? [] : [words]
}

/** A one-value field's choice: the first that reads, "none" being the filter bar's none. */
const oneOf = (said: string | undefined): ReadonlyArray<string> => {
	const first = valuesOf(said)[0]
	return first === undefined ? [] : [first === NONE_IN_ADDRESS ? NONE : first]
}

/**
 * What the filter bar has chosen, read from a list's address. A field it cannot read, or a value
 * no filter could hold (an unknown status, a second assignee), is left out.
 */
export const chosenOf = (search: ListSearch): Chosen =>
	Chosen.make({
		status: valuesOf(search.status).filter(isStatus),
		priority: valuesOf(search.priority).filter((value) => PRIORITIES.has(value)),
		assignee: oneOf(search.assignee),
		delegate: oneOf(search.delegate),
		project: oneOf(search.project),
		milestone: oneOf(search.milestone),
		cycle: oneOf(search.cycle),
		archived: archivedPicks(archivedChoice(valuesOf(search.archived))),
		parent: oneOf(search.parent),
		outside: valuesOf(search.outside)
			.filter((value) => value === "yes" || value === "no")
			.slice(0, 1),
		labels: valuesOf(search.labels).slice(0, LABELS_A_FILTER),
		creator: oneOf(search.creator),
		member: oneOf(search.member),
		due: valuesOf(search.due)
			.filter((value) => DUE_PRESETS.some((each) => each === value))
			.slice(0, 1),
		created: valuesOf(search.created)
			.filter((value) => WHEN_PRESETS.some((each) => each === value))
			.slice(0, 1),
		updated: valuesOf(search.updated)
			.filter((value) => WHEN_PRESETS.some((each) => each === value))
			.slice(0, 1),
		// words typed: one value, spaces and all
		title: typedOf(search.title),
		not: valuesOf(search.not).filter((value) => {
			const field = Schema.decodeUnknownOption(FilterField)(value)
			return field._tag === "Some" && canBeNot(field.value)
		}),
	})

/** A list's address for what is chosen: each field that narrows the list, and nothing else. */
export const searchOf = (chosen: Chosen): ListSearch => {
	const search: { [K in FilterField | "not"]?: string } = {}
	for (const field of FilterField.literals) {
		const values = chosen[field]
		if (values.length > 0) {
			search[field] = values.map((value) => (value === NONE ? NONE_IN_ADDRESS : value)).join(",")
		}
	}
	// "is not" says nothing of a field that keeps nothing
	const turned = FilterField.literals.filter(
		(field) => chosen.not.includes(field) && chosen[field].length > 0,
	)
	if (turned.length > 0) {
		search.not = turned.join(",")
	}
	return search
}

/** Whether two choices are one filter: they have one address. */
export const sameFilter = (one: Chosen, other: Chosen): boolean =>
	JSON.stringify(searchOf(one)) === JSON.stringify(searchOf(other))

/** Whether anything is chosen: a list's address with no filter is not a view of anything. */
export const narrows = (chosen: Chosen): boolean =>
	FilterField.literals.some((field) => chosen[field].length > 0)
