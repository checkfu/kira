import type { Answer, Question } from "@kira/board/Questions"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import type { AsyncResult } from "effect/reactivity"
import type { Html } from "effect/ui/html"
import { priorityLabel, statusLabel } from "../Issue.ts"
import {
	AutomationsOf,
	BotNames,
	CyclesOf,
	MilestonesOf,
	People,
	peopleOf,
	Projects,
	projectsOf,
} from "../Kira.ts"
import { Chart } from "../ui/uicontext/components/charts/Chart.ts"
import { Stat } from "../ui/uicontext/components/charts/Stat.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import {
	answerWords,
	inDollars,
	inOrder,
	leftOutWords,
	measureWords,
	valueWords,
} from "@kira/board/ChartWords"
import { drawnOf, numberOf } from "./Charts.ts"
import { stillOpen } from "../StillOpen.ts"

// A question's answer drawn as its question says: bars, a line, one number or a table, its labels in
// the words the rest of the app uses. A dashboard's charts and a doc's are the same ones.

const styles = stylex.create({
	figure: { padding: 0, borderWidth: 0 },
	left: { margin: 0, fontSize: font.base, color: color.muted },
	table: { width: "100%", borderCollapse: "collapse", fontSize: font.base },
	cell: {
		paddingBlock: 4,
		paddingInline: 8,
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		textAlign: "start",
	},
	number: { textAlign: "end", fontVariantNumeric: "tabular-nums" },
})

const DOLLARS = { style: "currency", currency: "USD" } as const
const EMPTY = "Nothing to count yet."

// an agent is a bot here or an AI app a person connected: the actor kind is the same for both
const KIND_WORDS = { person: "People", agent: "AI apps and bots", system: "kira" } as const

/** A status, a priority or a kind of actor, in the app's own words. */
export const wordFor = (value: string): string | undefined =>
	Object.entries(statusLabel).find(([status]) => status === value)?.[1] ??
	Object.entries(priorityLabel).find(([priority]) => priority === value)?.[1] ??
	Object.entries(KIND_WORDS).find(([kind]) => kind === value)?.[1]

/** What a page that draws answers reads to name the records in them. */
export const NAMES_READ = {
	people: { query: People, args: () => ({}) },
	projects: { query: Projects, args: () => ({}) },
	automations: { query: AutomationsOf, args: () => ({}) },
	bots: { query: BotNames, args: () => ({}) },
	milestones: { query: MilestonesOf, args: () => ({}) },
	cycles: { query: CyclesOf, args: () => ({}) },
}

type Read<A> = AsyncResult.AsyncResult<A, unknown>
interface NamesRead {
	readonly people: Parameters<typeof peopleOf>[0]
	readonly projects: Parameters<typeof projectsOf>[0]
	readonly automations: Read<ReadonlyArray<{ readonly id: string; readonly title: string }>>
	readonly bots: Read<ReadonlyArray<{ readonly id: string; readonly name: string }>>
	readonly milestones: Read<ReadonlyArray<{ readonly id: string; readonly name: string }>>
	readonly cycles: Read<ReadonlyArray<{ readonly id: string; readonly name: string }>>
}

/** Draws questions' answers, with the names that were read. */
export const figuresOf = (read: NamesRead) => {
	const people = peopleOf(read.people)
	const projects = projectsOf(read.projects)
	const automations = Option.getOrElse(stillOpen(read.automations), () => [])
	const bots = Option.getOrElse(stillOpen(read.bots), () => [])
	const milestones = Option.getOrElse(stillOpen(read.milestones), () => [])
	const cycles = Option.getOrElse(stillOpen(read.cycles), () => [])
	/** What a row's label names. */
	const labelOf =
		(column: string | undefined) =>
		(value: string | null): string =>
			value === null
				? column === "model"
					? "Not known"
					: "None"
				: (valueWords(column, value) ??
					wordFor(value) ??
					people.find((each) => each.email === value)?.name ??
					projects.find((each) => each.id === value)?.title ??
					automations.find((each) => each.id === value)?.title ??
					bots.find((each) => each.id === value)?.name ??
					milestones.find((each) => each.id === value)?.name ??
					cycles.find((each) => each.id === value)?.name ??
					value)
	const figure = <M>(
		h: Html.H<M>,
		key: string,
		title: string,
		question: Question,
		answered: ReadonlyArray<Answer>,
	) => {
		// cycles in the order they come, not that of their ids
		const answers =
			question.group === "cycle" && question.bucket === undefined && question.order === "label"
				? inOrder(
						answered,
						cycles.map((each) => each.id),
					)
				: answered
		const format = inDollars(question) ? { format: DOLLARS } : {}
		if (question.shape === "number") {
			// the chart's own card frames it and says its title
			return Stat(h, {
				label: measureWords(question),
				value: numberOf(answers),
				...format,
				style: styles.figure,
			})
		}
		const named = labelOf(question.group)
		// over time a row is a day or a week, and what splits it is its series
		const rowOf = question.bucket === undefined ? named : labelOf(undefined)
		const split = question.bucket !== undefined && question.group !== undefined
		if (question.shape === "table") {
			if (answers.length === 0) {
				return h.p.attrs(sx(styles.left)).children(EMPTY)
			}
			return h.table
				.attrs({ "aria-label": title, ...sx(styles.table) })
				.children(
					h.tbody.children(
						answers.map((row, at) =>
							h.tr
								.key(String(at))
								.children(
									h.td.attrs(sx(styles.cell)).children(rowOf(row.label)),
									split && h.td.attrs(sx(styles.cell)).children(named(row.series)),
									h.td.attrs(sx(styles.cell, styles.number)).children(answerWords(question, row)),
								),
						),
					),
				)
		}
		const chart = drawnOf(answers, rowOf, split ? named : () => measureWords(question))
		return Chart(h, {
			key,
			props: {
				type: question.shape === "line" ? "line" : "bar",
				label: title,
				series: chart.series,
				x: question.bucket === "day" ? { kind: "time", unit: "day" } : { kind: "category" },
				...format,
				horizontal: question.shape === "bar" && question.bucket === undefined,
				height: 220,
				empty: EMPTY,
			},
		})
	}
	return <M>(
		h: Html.H<M>,
		key: string,
		title: string,
		question: Question,
		answers: ReadonlyArray<Answer>,
	) => {
		const left = leftOutWords(answers)
		return [
			figure(h, key, title, question, answers),
			left !== null && h.p.attrs(sx(styles.left)).children(left),
		]
	}
}
