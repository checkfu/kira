import type { EndedHow } from "./AutomationRunTypes.ts"
import { columnsIn } from "./Questions.ts"
import type { Answer, Question } from "./Questions.ts"

// The words a chart is said in: its columns, their values, what it measures. The app's charts say
// them, and so does the page a guest is given of a doc.

/** How a run ended, in a word. */
export const ENDED: Readonly<Record<EndedHow, string>> = {
	done: "Done",
	failed: "Failed",
	stopped: "Stopped",
	over_budget: "Over budget",
}

/** "$0.42", "$12", "<$0.01": a cost in dollars. */
export const formatCost = (dollars: number, locale?: string): string => {
	if (!Number.isFinite(dollars) || dollars < 0) {
		return "—"
	}
	if (dollars > 0 && dollars < 0.01) {
		return "<$0.01"
	}
	const digits = dollars < 100 ? 2 : 0
	return new Intl.NumberFormat(locale ?? "en-US", {
		style: "currency",
		currency: "USD",
		maximumFractionDigits: digits,
		minimumFractionDigits: digits,
	}).format(dollars)
}

/** The editor's word for each column. */
const COLUMN_WORDS = new Map<string, string>(
	Object.entries({
		status: "Status",
		priority: "Priority",
		assignee: "Assignee",
		project: "Project",
		owner: "Started by",
		harness: "Agent",
		model: "Model",
		type: "Record",
		field: "Field",
		by: "By",
		kind: "Person or bot",
		milestone: "Milestone",
		cycle: "Cycle",
		estimate: "Estimate",
		automation: "Automation",
		bot: "Bot",
		person: "Whose",
		state: "How it went",
		seconds: "Seconds taken",
		purpose: "What kira asked for",
		billed: "Who pays",
		amount: "Cost",
		input_tokens: "Tokens in",
		output_tokens: "Tokens out",
		cached_tokens: "Tokens read from cache",
		created_at: "Made",
		updated_at: "Last changed",
		finished_at: "Finished",
		due: "Due",
		started_at: "Started",
		at: "When it happened",
	}),
)

/** The words of a column's own values, where they are kira's: by the column, then the value. */
const VALUE_WORDS = new Map<string, ReadonlyMap<string, string>>(
	Object.entries({
		state: {
			...ENDED,
			queued: "Queued",
			running: "Running",
			waiting: "Waiting",
			filtered: "Filtered out",
		},
		kind: {
			session: "Coding sessions",
			bot: "Chats with bots",
			automation: "Automations",
			kira: "kira itself",
		},
		purpose: {
			title: "Naming sessions",
			pick: "Choosing which bot answers a group",
			notes: "Keeping what bots learn",
		},
		billed: { workspace: "The workspace", own_plan: "A person's own plan" },
	}).map(([column, words]) => [column, new Map(Object.entries(words))]),
)
export const valueWords = (column: string | undefined, value: string): string | undefined =>
	column === undefined ? undefined : VALUE_WORDS.get(column)?.get(value)

/** A column's name as the editor shows it. */
export const columnWords = (column: string, view?: Question["view"]): string =>
	view === "lake_spend" && column === "kind" ? "What for" : (COLUMN_WORDS.get(column) ?? column)

/** Rows by where their labels stand in `order`; one it doesn't have goes after the rest. */
export const inOrder = (
	answers: ReadonlyArray<Answer>,
	order: ReadonlyArray<string>,
): ReadonlyArray<Answer> => {
	const placeOf = ({ label }: Answer) => {
		const at = label === null ? -1 : order.indexOf(label)
		return at === -1 ? order.length : at
	}
	return answers.toSorted((a, b) => placeOf(a) - placeOf(b))
}

const measuredColumn = ({ measure }: Question): string | null =>
	"count" in measure ? null : "sum" in measure ? measure.sum : measure.avg

/** What a question measures, in words: "Count", "Sum of count". */
export const measureWords = (question: Question): string => {
	const column = measuredColumn(question)
	return column === null
		? "Count"
		: `${"sum" in question.measure ? "Sum of" : "Average"} ${columnWords(column).toLowerCase()}`
}

/** Whether a question's answers are dollars. */
export const inDollars = (question: Question): boolean =>
	columnsIn(question.view).some(
		([column, kind]) => kind === "money" && column === measuredColumn(question),
	)

/** A row's value in words, as a table shows it: an amount nobody priced is not known, never $0. */
export const answerWords = (question: Question, { value, unpriced }: Answer): string => {
	if (!inDollars(question)) {
		return value === null ? "None" : String(value)
	}
	if (value === null) {
		return unpriced > 0 ? "Not known" : "None"
	}
	return unpriced > 0 && "sum" in question.measure
		? `At least ${formatCost(value)}`
		: formatCost(value)
}

/** What a chart of amounts leaves out: said under it, so what is drawn is not read as all of it. */
export const leftOutWords = (answers: ReadonlyArray<Answer>): string | null => {
	const unpriced = answers.reduce((sum, row) => sum + row.unpriced, 0)
	return unpriced === 0
		? null
		: `The agent service gave no price for ${unpriced === 1 ? "one request" : `${unpriced.toLocaleString("en")} requests`}: ${unpriced === 1 ? "it is" : "they are"} left out here.`
}
