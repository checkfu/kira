import * as stylex from "@stylexjs/stylex"
import { columnsIn, Filter, RecordView } from "@kira/board/Questions"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import type { FormEdit } from "./AutomationForm.ts"
import {
	columnName,
	fixedValues,
	MOST_FILTERS,
	opsFor,
	opWords,
	valuesOf,
	VIEW_NOUN,
	writeQueue,
} from "./AutomationQueueForm.ts"
import type { FormFilter, FormQueue, QueueEdit } from "./AutomationQueueForm.ts"
import { QuestionAnswerOf } from "./kira/Dashboards.ts"
import { botsOf, peopleOf } from "./kira/Selectors.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { DateField } from "./ui/uicontext/components/DateField.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// The builder's lines for a start from a queue: which records, what each must be, and how many
// are so now. Each one that comes to match starts one run, once.

const styles = stylex.create({
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	list: {
		margin: 0,
		padding: 0,
		listStyle: "none",
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
	},
	/** a control as wide as what it says, in a line of them */
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	grow: { flexGrow: 1, flexBasis: "10rem", inlineSize: "auto", minInlineSize: "8rem" },
	days: { inlineSize: "5rem" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

type Choice = readonly [value: string, words: string]

/** Who and what a filter may name. */
interface QueueChoices {
	readonly people: ReadonlyArray<{ readonly id: string; readonly name: string }>
	readonly projects: ReadonlyArray<{
		readonly id: string
		readonly title: string
		readonly archived: boolean
	}>
	readonly cycles: ReadonlyArray<{ readonly id: string; readonly name: string }>
}

/** Everyone and the reader's bots, by the id an issue keeps its assignee as. */
export const queuePeople = (
	people: Parameters<typeof peopleOf>[0],
	bots: Parameters<typeof botsOf>[0],
): QueueChoices["people"] => [
	...peopleOf(people).map(({ email, name }) => ({ id: email, name })),
	...botsOf(bots).map(({ id, client }) => ({ id, name: client })),
]

const options = <M>(
	h: Html.H<M>,
	all: ReadonlyArray<Choice>,
	picked: string,
): ReadonlyArray<View.Content<M>> =>
	all.map(([value, words]) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === picked ? "" : undefined })
			.children(words),
	)

/** What a column's value is picked from; null for one that is typed. */
const choicesFor = (
	column: string,
	{ people, projects, cycles }: QueueChoices,
	chosen: ReadonlyArray<string>,
): ReadonlyArray<Choice> | null =>
	column === "assignee" || column === "owner"
		? people.map(({ id, name }) => [id, name] as const)
		: column === "project"
			? projects
					.filter((project) => !project.archived || chosen.includes(project.id))
					.map(({ id, title }) => [id, title] as const)
			: column === "cycle"
				? cycles.map(({ id, name }) => [id, name] as const)
				: fixedValues(column, chosen)

/** How many records the filters match now: asked again as they change. */
const QueueCount = Html.component({
	name: "AutomationQueueCount",
	props: Schema.Struct({ view: RecordView, filters: Schema.Array(Filter) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		count: {
			query: QuestionAnswerOf,
			args: ({ props }) => ({
				question: {
					view: props.view,
					filters: props.filters,
					measure: { count: true as const },
					order: "value_desc" as const,
					limit: 1,
					shape: "number" as const,
				},
			}),
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { count } = h.queries
		const noun = VIEW_NOUN[h.props.view]
		const answered = Option.getOrUndefined(stillOpen(count))
		const many = answered?.[0]?.value ?? 0
		return h.p
			.attrs({ role: "status", ...sx(styles.note) })
			.children(
				answered !== undefined
					? `${many} ${many === 1 ? `${noun} matches` : `${noun}s match`} now. When you turn it on, you choose whether it starts with ${many === 1 ? "it" : "these"} or only with new ones.`
					: AsyncResult.isFailure(count)
						? "How many match now couldn't be read."
						: "Counting what matches now…",
			)
	},
})

const filterValue = <M>(
	h: Html.H<M>,
	filter: FormFilter,
	at: number,
	choices: QueueChoices,
	edit: (edit: QueueEdit) => M,
): View.Input<M, never> => {
	const set = (value: string) => edit({ _tag: "SetFilter", index: at, field: "value", value })
	const label = `Value for filter ${at + 1}`
	switch (filter.op) {
		case "empty":
		case "filled":
			return null
		case "lastDays":
			return [
				Input(h, { style: styles.days })
					.attrs({ type: "number", min: "1", "aria-label": label })
					.value(filter.value)
					.on("input", ({ value }) => set(value)),
				h.span.attrs(sx(styles.note)).children("days"),
			]
		case "before":
		case "after":
		case "from":
			return DateField(h, {
				key: label,
				props: {
					label,
					hideLabel: true,
					reportIncomplete: true,
					value: filter.value === "" ? null : filter.value,
				},
				onEmit: { Committed: ({ value }) => set(value ?? ""), RequestedOpen: () => undefined },
			})
		case "is":
		case "isNot":
		case "oneOf": {
			const several = filter.op === "oneOf"
			const chosen = several ? valuesOf(filter.value) : [filter.value]
			const all = choicesFor(filter.column, choices, chosen)
			if (all === null) {
				return Input(h, { style: styles.grow })
					.attrs({ "aria-label": label, placeholder: several ? "with commas between" : "its name" })
					.value(filter.value)
					.on("input", ({ value }) => set(value))
			}
			const nameOf = (id: string) => all.find(([value]) => value === id)?.[1] ?? id
			if (several) {
				return [
					...chosen.map((value) =>
						Button(h, { size: "sm" })
							.key(value)
							.attrs({ "aria-label": `Take out ${nameOf(value)}` })
							.on("click", edit({ _tag: "ToggleValue", index: at, value }))
							.children(nameOf(value), FrameIcon(h, "close")),
					),
					Select(h, { style: styles.fit })
						.key(`add:${chosen.join(",")}`)
						.attrs({ "aria-label": `Add a value to filter ${at + 1}` })
						.on("change", ({ value }) => edit({ _tag: "ToggleValue", index: at, value }))
						.children(
							options(h, [["", "Add…"], ...all.filter(([value]) => !chosen.includes(value))], ""),
						),
				]
			}
			return Select(h, { style: styles.fit })
				.attrs({ "aria-label": label })
				.on("change", ({ value }) => set(value))
				.children(
					options(
						h,
						[
							// none picked yet, or one not read yet or gone: kept until another is picked
							...(all.some(([value]) => value === filter.value)
								? []
								: [[filter.value, filter.value === "" ? "Pick one" : filter.value] as const]),
							...all,
						],
						filter.value,
					),
				)
		}
	}
}

/** What a page showing a queue's filters has to provide: the count of what matches now. */
export type QueueNeeds = QuestionAnswerOf

export const QueuePart = <M>(
	h: Html.H<M>,
	queue: FormQueue,
	choices: QueueChoices,
	onEdit: (edit: FormEdit) => M,
): View.Children<M, QueueNeeds> => {
	const edit = (each: QueueEdit) => onEdit({ _tag: "SetQueue", edit: each })
	const written = writeQueue(queue)
	return [
		h.div.attrs(sx(styles.row)).children(
			Select(h, { style: styles.fit })
				.attrs({ "aria-label": "Which records" })
				.on("change", ({ value }) => edit({ _tag: "SetView", value }))
				.children(
					options(
						h,
						RecordView.literals.map((view) => [view, `Each ${VIEW_NOUN[view]}`] as const),
						queue.view,
					),
				),
			h.span
				.attrs(sx(styles.note))
				.children(queue.filters.length === 0 ? "there is" : "where all of these are so:"),
		),
		queue.filters.length > 0 &&
			h.ul.attrs({ "aria-label": "Filters", ...sx(styles.list) }).children(
				queue.filters.map((filter, at) =>
					h.li
						.key(String(at))
						.attrs(sx(styles.row))
						.children(
							Select(h, { style: styles.fit })
								.attrs({ "aria-label": `Field for filter ${at + 1}` })
								.on("change", ({ value }) =>
									edit({ _tag: "SetFilter", index: at, field: "column", value }),
								)
								.children(
									options(
										h,
										columnsIn(queue.view).flatMap(([column]) =>
											// a workspace that plans in no cycles isn't asked about them
											column === "cycle" && choices.cycles.length === 0 && filter.column !== "cycle"
												? []
												: [[column, `its ${columnName(column)}`] as const],
										),
										filter.column,
									),
								),
							Select(h, { style: styles.fit })
								.attrs({ "aria-label": `How filter ${at + 1} compares` })
								.on("change", ({ value }) =>
									edit({ _tag: "SetFilter", index: at, field: "op", value }),
								)
								.children(
									options(
										h,
										opsFor(queue.view, filter).map(
											(op) => [op, opWords(filter.column, op)] as const,
										),
										filter.op,
									),
								),
							filterValue(h, filter, at, choices, edit),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									"aria-label": `Remove filter ${at + 1}`,
									title: `Remove filter ${at + 1}`,
								})
								.on("click", edit({ _tag: "RemoveFilter", index: at }))
								.children(FrameIcon(h, "trash")),
						),
				),
			),
		h.div.attrs(sx(styles.row)).children(
			queue.filters.length < MOST_FILTERS
				? Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", edit({ _tag: "AddFilter" }))
						.children(queue.filters.length === 0 ? "Only those where…" : "And where…")
				: h.p.attrs(sx(styles.note)).children(`A queue takes at most ${MOST_FILTERS} filters.`),
		),
		"why" in written
			? h.p.attrs({ role: "status", ...sx(styles.note) }).children(written.why)
			: QueueCount(h, {
					key: "queue-count",
					props: { view: written.view, filters: written.filters },
				}),
		h.p
			.attrs(sx(styles.note))
			.children("One run for each, once: a record already worked never starts another."),
	]
}
