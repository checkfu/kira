import type { StartBranches } from "@kira/board/MachineArranging"
import type { PullToStart } from "@kira/board/PullRequests"
import { ago } from "./Dates.ts"
import { startFromOf } from "./StartFromText.ts"
import type { ChoicePickerItem } from "./ui/uicontext/components/ChoicePicker.ts"

// What the start form's "From" picker lists: the project's own base first, then the open pull
// requests kira knows of, then the branches the machine has. Each choice's value is what a person
// would type for it (StartFromText.ts), so a pick and a typed place are the same thing.

/** The project's own base branch: nothing typed. */
export const DEFAULT_BASE = ""

export interface StartPlaces {
	readonly pulls: ReadonlyArray<PullToStart>
	/** none where the session runs on the agent service, which can't be asked for them */
	readonly branches: ReadonlyArray<
		Extract<StartBranches, { readonly _tag: "Listed" }>["branches"][number]
	>
}

/** A pull request's dim words: who opened it, that it is a fork's, and checks that are not passing. */
const pullHint = ({ author, fork, checks }: PullToStart) =>
	[
		author,
		fork ? "fork" : null,
		checks === "failing" ? "checks failing" : checks === "running" ? "checks running" : null,
	]
		.filter((part) => part !== null)
		.join(" · ")

/**
 * The choices a search leaves, matched on a branch's name, or a pull request's number, title, author
 * and branch; then, for a place that is none of them by name, a row that takes it as typed.
 */
export const startChoices = (
	{ pulls, branches }: StartPlaces,
	/** what is picked now, as typed */
	picked: string,
	query: string,
	now: number | null,
): ReadonlyArray<ChoicePickerItem> => {
	const typed = query.trim()
	const wanted = typed.toLowerCase()
	const has = (...words: ReadonlyArray<string | null>) =>
		words.some((word) => word !== null && word.toLowerCase().includes(wanted))
	const listed: ReadonlyArray<ChoicePickerItem> = [
		...(has("Default branch")
			? [{ value: DEFAULT_BASE, label: "Default branch", checked: picked === DEFAULT_BASE }]
			: []),
		...pulls
			.filter((pull) => has(`#${pull.number}`, pull.title, pull.author, pull.branch))
			.map((pull) => ({
				value: `#${pull.number}`,
				label: `#${pull.number} ${pull.title}`,
				hint: pullHint(pull),
				checked: picked === `#${pull.number}`,
				group: "Pull requests",
			})),
		...branches
			.filter((branch) => has(branch.name))
			.map((branch) => ({
				value: branch.name,
				label: branch.name,
				hint: branch.here ? "only on this machine" : ago(branch.at * 1000, now),
				checked: picked === branch.name,
				group: "Branches",
			})),
	]
	return startFromOf(typed)._tag !== "From" || listed.some(({ value }) => value === typed)
		? listed
		: [...listed, { value: typed, label: typed, create: "Start from" }]
}
