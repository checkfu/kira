import type { Answer, LakeView, Question } from "@kira/board/Questions"
import { columnsIn } from "@kira/board/Questions"

// What a dashboard's chart draws, worked out from the rows its question answered: small functions,
// tested beside them, so the numbers on screen are the rows' own. And the words the editor uses for
// the lake's views and columns, and the questions it offers to start from.

/** The lake's views as the editor names them. */
export const VIEWS: ReadonlyArray<{ readonly view: LakeView; readonly label: string }> = [
	{ view: "lake_issues", label: "Issues" },
	{ view: "lake_sessions", label: "Coding sessions" },
	{ view: "lake_changes", label: "Changes" },
	{ view: "lake_error_counts", label: "Errors" },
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
		source: "Worker",
		release: "Release",
		count: "Count",
	}),
)

/** A column's name as the editor shows it. */
export const columnWords = (column: string): string => COLUMN_WORDS.get(column) ?? column

/** A view's columns of a kind: what may split it, or be summed. */
export const columnsOf = (view: LakeView, kind: "text" | "number"): ReadonlyArray<string> =>
	columnsIn(view).flatMap(([column, each]) => (each === kind ? [column] : []))

/** The view's time column, which `since` and a bucket read. */
export const timeColumnOf = (view: LakeView): string | undefined =>
	columnsIn(view).find(([, each]) => each === "time")?.[0]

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
		title: "Errors a day, by Worker",
		question: {
			...blankQuestion("lake_error_counts"),
			bucket: "day",
			group: "source",
			measure: { sum: "count" },
			filters: [{ column: "at", op: "since", value: 14 }],
			order: "label",
			limit: 1000,
			shape: "line",
		},
	},
]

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

/**
 * The rows as series to draw: each row's label an x (in the rows' order), each distinct series a
 * line or a set of bars. An x a series has no row for reads as no reading, not as zero.
 */
export const drawnOf = (
	answers: ReadonlyArray<Answer>,
	labelOf: (value: string | null) => string,
	measure: string,
): Drawn => {
	const xs = [...new Set(answers.map((row) => labelOf(row.label)))]
	const names = [...new Set(answers.map((row) => row.series))]
	return {
		xs,
		series: names.map((name) => {
			const value = new Map(
				answers.flatMap((row) =>
					row.series === name ? [[labelOf(row.label), row.value] as const] : [],
				),
			)
			return {
				id: name ?? "all",
				label: name === null ? measure : labelOf(name),
				points: xs.map((x) => ({ x, y: value.get(x) ?? null })),
			}
		}),
	}
}

/** The one number a "number" chart shows: the first row's value, or nothing. */
export const numberOf = (answers: ReadonlyArray<Answer>): number => answers[0]?.value ?? 0

/** What a question measures, in words: "Count", "Sum of count". */
export const measureWords = (question: Question): string =>
	"count" in question.measure
		? "Count"
		: "sum" in question.measure
			? `Sum of ${columnWords(question.measure.sum).toLowerCase()}`
			: `Average ${columnWords(question.measure.avg).toLowerCase()}`
