import * as stylex from "@stylexjs/stylex"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import type { ErrorListed, ErrorState } from "@kira/board/Errors"
import { REFUSALS } from "@kira/board/Refused"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ageOf } from "./Code.ts"
import { LIST_ROW } from "./Density.ts"
import { assigneeField } from "./fields.ts"
import {
	AssignError,
	ErrorsOf,
	NOT_LOADED,
	People,
	peopleOf,
	readFailed,
	settledAs,
} from "./Kira.ts"
import { listToolbar } from "./ListToolbar.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { errorHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The errors from the team's own Workers, a group per kind: the open ones first, the resolved and
// ignored a tab away. Each row says how often it was seen in the last day, when last, in which
// release, and who has it; the person is picked in place. A group's own page has the rest.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const TABS: ReadonlyArray<{ readonly state: ErrorState; readonly label: string }> = [
	{ state: "open", label: "Open" },
	{ state: "resolved", label: "Resolved" },
	{ state: "ignored", label: "Ignored" },
]

const ErrorsPageMessage = UiSchema.TaggedEnum({
	ChoseTab: { state: Schema.Literals(["open", "resolved", "ignored"]) },
	RequestedEdit: { request: Schema.String, item: Schema.String, key: Schema.String, value: Value },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
})

const fieldsOf = (
	people: ReadonlyArray<Parameters<typeof assigneeField>[0][number]>,
): ReadonlyArray<Property> => [
	{
		key: "lastDay",
		label: "Last day",
		kind: "number",
		readOnly: "How many times it was seen in the last day",
	},
	{ key: "seen", label: "Last seen", kind: "text", readOnly: "When it was last seen" },
	{ key: "release", label: "Release", kind: "text", readOnly: "The release it was last seen in" },
	assigneeField(people),
]

const itemOf = (group: ErrorListed, now: number | null): Item => ({
	id: group.id,
	title: group.title,
	href: errorHref(group.id),
	note: group.source,
	values: {
		lastDay: group.lastDay,
		seen: ageOf(group.lastSeen, now),
		release: group.lastRelease,
		assignee: group.assignee,
	},
})

/** The error groups, by state. */
export const ErrorsPage = Html.component({
	name: "ErrorsPage",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({}),
	model: Schema.Struct({
		state: Schema.Literals(["open", "resolved", "ignored"]),
		outcomes: Schema.Array(Outcome),
	}),
	message: ErrorsPageMessage,
	queries: {
		errors: { query: ErrorsOf, args: ({ model }) => ({ state: model.state }) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ state: "open" as const, outcomes: [] }),
	update: ($, message) =>
		ErrorsPageMessage.match(message, {
			ChoseTab: ({ state }) => $.evolve({ state }),
			RequestedEdit: ({ request, item, key, value }) => {
				const group = AsyncResult.getOrElse($.queries.errors, () => []).find(
					(each) => each.id === item,
				)
				if (key !== "assignee" || (value !== null && typeof value !== "string")) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, "That value can't be set here.")],
					})
				}
				if (group === undefined) {
					return $.evolve({ outcomes: (o) => [...o, refused(request, REFUSALS.NotFound)] })
				}
				return $.evolve({ outcomes: (o) => [...o, pending(request)] }).run(
					AssignError.make({ id: item, was: group.assignee, to: value }).pipe(
						settledAs((reason) => ErrorsPageMessage.EditSettled({ request, reason })),
					),
				)
			},
			EditSettled: ({ request, reason }) =>
				$.evolve({
					outcomes: (o) =>
						o.map((outcome) =>
							outcome.request !== request
								? outcome
								: reason === null
									? accepted(request)
									: refused(request, reason),
						),
				}),
		}),
	head: () => [Head.title("Errors")],
	view: keptDrawn((h, model) => {
		const people = peopleOf(h.queries.people)
		const now = nowOf(h)
		const groups = AsyncResult.getOrElse(h.queries.errors, () => [])
		const failed = readFailed(h.queries.errors)
		return Page(
			h,
			{ trail: [{ label: "Errors" }] },
			h.div.attrs(sx(listToolbar.bar)).children(
				h.div.attrs(sx(listToolbar.start)).children(
					SegmentedControl(h, {
						key: "states",
						label: "States",
						size: "sm",
						value: model.state,
						options: TABS.map(({ state, label }) => ({ value: state, label })),
						onChange: (value) =>
							ErrorsPageMessage.ChoseTab({
								state: TABS.find((each) => each.state === value)?.state ?? "open",
							}),
					}),
				),
			),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Errors",
						heads: "Error",
						records: groups.map((group) => itemOf(group, now)),
						loading: AsyncResult.isInitial(h.queries.errors),
						fields: fieldsOf(people),
						columns: [
							{ key: "lastDay" },
							{ key: "seen" },
							{ key: "release" },
							{ key: "assignee", iconOnly: true },
						],
						shortcuts: [{ key: "a", field: "assignee" }],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "error", other: "errors" },
						empty: failed
							? { title: "Couldn't load the errors", hint: NOT_LOADED, art: "statuses" }
							: model.state === "open"
								? {
										title: "No open errors",
										hint: "Errors from a Worker that names Kira's collector as a tail consumer show here.",
										art: "statuses",
									}
								: { title: `No ${model.state} errors`, hint: "", art: "statuses" },
						outcomes: model.outcomes,
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "the errors" } })
							: null,
					},
					onEmit: only({ RequestedEdit: (edit) => ErrorsPageMessage.RequestedEdit(edit) }),
				}),
			),
		)
	}),
})
