import type { Answer, LakeView, Question } from "@kira/board/Questions"
import { columnsIn, timesIn } from "@kira/board/Questions"
import { formatCost } from "../ui/uicontext/components/domain/Format.ts"
import { ENDED } from "../AutomationWords.ts"

// What a dashboard's chart draws, worked out from the rows its question answered: small functions,
// tested beside them, so the numbers on screen are the rows' own. And the words the editor uses for
// the lake's views and columns, and the questions it offers to start from.

/** The lake's views as the editor names them. */
export const VIEWS: ReadonlyArray<{ readonly view: LakeView; readonly label: string }> = [
	{ view: "lake_issues", label: "Issues" },
	{ view: "lake_sessions", label: "Coding sessions" },
	{ view: "lake_changes", label: "Changes" },
	{ view: "lake_runs", label: "Automation runs" },
	{ view: "lake_spend", label: "Spend on models" },
]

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

/** The columns that may split a view. */
export const groupsOf = (view: Question["view"]): ReadonlyArray<string> =>
	columnsIn(view).flatMap(([column, kind]) => (kind === "text" ? [column] : []))

/** The columns that may be summed. */
export const measuresOf = (view: Question["view"]): ReadonlyArray<string> =>
	columnsIn(view).flatMap(([column, kind]) =>
		kind === "number" || kind === "money" ? [column] : [],
	)

/** The time column a question's `since` and bucket read: the one it names, or its view's first. */
export const timeColumnOf = ({ view, when }: Pick<Question, "view" | "when">): string | undefined =>
	when ?? timesIn(view)[0]

/** A question with nothing chosen yet, of a view: a count of everything in it. */
export const blankQuestion = (view: LakeView = "lake_issues"): Question => ({
	view,
	filters: [],
	measure: { count: true },
	order: "value_desc",
	limit: 100,
	shape: "bar",
})

/** Questions to start a chart from. */
export const EXAMPLES: ReadonlyArray<{ readonly title: string; readonly question: Question }> = [
	{ title: "Issues by status", question: { ...blankQuestion(), group: "status" } },
	{
		title: "Issues finished each week",
		question: {
			...blankQuestion(),
			bucket: "week",
			when: "finished_at",
			filters: [{ column: "finished_at", op: "since", value: 90 }],
			order: "label",
			limit: 1000,
		},
	},
	{
		title: "Failed runs by automation",
		question: {
			...blankQuestion("lake_runs"),
			group: "automation",
			filters: [
				{ column: "state", op: "eq", value: "failed" },
				{ column: "started_at", op: "since", value: 30 },
			],
		},
	},
	{
		title: "Spend a day",
		question: {
			...blankQuestion("lake_spend"),
			bucket: "day",
			measure: { sum: "amount" },
			filters: [{ column: "at", op: "since", value: 30 }],
			order: "label",
			limit: 1000,
		},
	},
	{
		title: "Coding sessions a day, by agent",
		question: {
			...blankQuestion("lake_sessions"),
			bucket: "day",
			group: "harness",
			filters: [{ column: "created_at", op: "since", value: 30 }],
			order: "label",
			limit: 1000,
			shape: "bar",
		},
	},
	{
		title: "Changes a day, people and bots",
		question: {
			...blankQuestion("lake_changes"),
			bucket: "day",
			group: "kind",
			filters: [{ column: "at", op: "since", value: 30 }],
			order: "label",
			limit: 1000,
			shape: "line",
		},
	},
	{
		title: "Points finished in each cycle",
		question: {
			...blankQuestion(),
			group: "cycle",
			measure: { sum: "estimate" },
			filters: [
				{ column: "cycle", op: "ne", value: null },
				{ column: "status", op: "eq", value: "done" },
			],
			order: "label",
			limit: 1000,
		},
	},
]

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

export interface Drawn {
	/** the x positions in the order the rows gave them */
	readonly xs: ReadonlyArray<string>
	/** one series per group within a bucket, or one for the whole */
	readonly series: ReadonlyArray<{
		readonly id: string
		readonly label: string
		readonly points: ReadonlyArray<{ readonly x: string; readonly y: number | null }>
	}>
}

/** Names as a chart tells them apart: two automations of one title are two bars, the second "(2)". */
const apart = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
	names.map((name, at) => {
		const before = names.slice(0, at).filter((each) => each === name).length
		return before === 0 ? name : `${name} (${before + 1})`
	})

/**
 * The rows as series to draw: each row's label an x (in the rows' order), each distinct series a
 * line or a set of bars. An x a series has no row for reads as no reading, not as zero.
 */
export const drawnOf = (
	answers: ReadonlyArray<Answer>,
	labelOf: (value: string | null) => string,
	seriesOf: (value: string | null) => string,
): Drawn => {
	const labels = [...new Set(answers.map((row) => row.label))]
	const xs = apart(labels.map(labelOf))
	const names = [...new Set(answers.map((row) => row.series))]
	const said = apart(names.map(seriesOf))
	return {
		xs,
		series: names.map((name, at) => {
			const value = new Map(
				answers.flatMap((row) => (row.series === name ? [[row.label, row.value] as const] : [])),
			)
			return {
				id: name ?? "all",
				label: said[at] ?? "",
				points: labels.map((label, x) => ({ x: xs[x] ?? "", y: value.get(label) ?? null })),
			}
		}),
	}
}

/** The one number a "number" chart shows: the first row's value, null where it is not known. */
export const numberOf = (answers: ReadonlyArray<Answer>): number | null => {
	const [first] = answers
	return first === undefined ? 0 : first.value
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
