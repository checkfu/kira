import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import * as stylex from "@stylexjs/stylex"
import { CycleName, cycleStands, daysText } from "@kira/board/Cycles"
import type { CycleField, CycleMove } from "@kira/board/Cycles"
import type { Value } from "@kira/board/Sql"
import { Day } from "@kira/board/Values"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { daysWith, daysWords, NAME_REFUSED, pointsWords, standsWords } from "./CycleWords.ts"
import { dayLabel, todayIso, dayFromIso, dayToIso } from "./Dates.ts"
import { LIST_ROW } from "./Density.ts"
import { keptDrawn } from "./Drawn.ts"
import { listFields, today, toItem } from "./fields.ts"
import {
	AddedLater,
	ALL_LABELS,
	Bots,
	botsOf,
	CloseCycle,
	CyclesOf,
	EditCycle,
	failureText,
	GetMe,
	hasMoreIssues,
	HostedBots,
	Issues,
	LabelsOf,
	loadedIssues,
	NOT_LOADED,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	readFailed,
	settledAs,
} from "./Kira.ts"
import type { CycleListed } from "./Kira.ts"
import { lostWordsToast } from "./LostWords.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { plural } from "./Plural.ts"
import { AppRoute, cyclesHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { DateField } from "./ui/uicontext/components/DateField.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { onToastAction, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// One cycle: its name and days, how much of what was planned is finished, what was put in after its
// first day, and its issues by status. Past its last day it asks where the unfinished ones go, and
// moves none until it is told; closing it is that answer.

/** Where the unfinished go, as the menu keeps the choice: nothing chosen yet, or a cycle's id. */
const UNSAID = ""
const OUT = ":out"
const STAY = ":stay"

const moveOf = (choice: string): CycleMove | undefined =>
	choice === UNSAID
		? undefined
		: choice === OUT
			? { _tag: "Out" }
			: choice === STAY
				? { _tag: "Stay" }
				: { _tag: "To", cycle: choice }

const UNDO_DELETE = "cycle:undo-delete"

const CycleMessage = UiSchema.TaggedEnum({
	TypedName: { name: Schema.String },
	LeftName: {},
	Renamed: { name: Schema.String, reason: Schema.NullOr(Schema.String) },
	PickedDay: { which: Schema.Literals(["start", "end"]), value: Schema.NullOr(Schema.String) },
	/** the days picked are kept together: they are one thing of a cycle, moved in one change */
	ClickedMove: {},
	Moved: { reason: Schema.NullOr(Schema.String) },
	ClickedKeepDays: {},
	ChoseMove: { choice: Schema.String },
	ClickedClose: {},
	ClickedReopen: {},
	ClickedDelete: {},
	Deleted: { name: Schema.String, reason: Schema.NullOr(Schema.String) },
	UndoneDelete: { id: Schema.String },
	Saved: { reason: Schema.NullOr(Schema.String) },
	RequestedMore: {},
})

const isName = Schema.is(CycleName)

// a page too narrow for its facts on one line
const NARROW = "@media (max-width: 719px)"

const styles = stylex.create({
	head: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		paddingBlock: space.lg,
		paddingInline: 16,
	},
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.md },
	name: {
		flexGrow: 1,
		flexBasis: { default: 200, [NARROW]: "100%" },
		minWidth: 0,
		maxWidth: { default: 420, [NARROW]: "none" },
	},
	facts: {
		display: "flex",
		flexWrap: "wrap",
		columnGap: space.lg,
		rowGap: space.xs,
		margin: 0,
		color: color.muted,
		fontSize: font.base,
	},
	stands: { color: color.fg, fontWeight: 500 },
	bar: {
		display: "block",
		height: 6,
		borderRadius: 3,
		overflow: "hidden",
		backgroundColor: color.hover,
	},
	filled: { display: "block", height: "100%", borderRadius: 3, backgroundColor: color.accent },
	ask: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		padding: 16,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.lineStrong,
	},
	question: { margin: 0, color: color.fg, fontSize: font.base },
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})
const fillWidth = stylex.create({ at: (percent: number) => ({ width: `${percent}%` }) })

/** How much is finished, whole percent: of its points where it has some, of its issues otherwise. */
const percentOf = ({ points, pointsDone, issues, done }: CycleListed) =>
	points > 0
		? Math.round((pointsDone / points) * 100)
		: issues > 0
			? Math.round((done / issues) * 100)
			: 0

/** The offset that puts the end of the first day at the reader's next local midnight. */
const firstDayOffset = (start: Day) => {
	const year = Math.floor(start / 10_000)
	const month = (Math.floor(start / 100) % 100) - 1
	const next = (start % 100) + 1
	return (Date.UTC(year, month, next) - new Date(year, month, next).getTime()) / 60_000
}

export const CyclePage = Html.component({
	name: "CyclePage",
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the name as typed over the cycle's, until it is sent */
		typed: Schema.NullOr(Schema.Struct({ was: Schema.String, name: Schema.String })),
		/** its days as picked over the cycle's, until they are sent or let go */
		days: Schema.NullOr(Schema.Struct({ was: Schema.String, start: Day, end: Day })),
		moving: Schema.NullOr(Schema.String),
		/** where its unfinished issues go, as chosen in the menu */
		choice: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	restore: (model) => ({ ...model, moving: null }),
	message: CycleMessage,
	queries: {
		preferences: ownKeysQuery,
		cycles: { query: CyclesOf, args: () => ({}) },
		added: {
			query: AddedLater,
			args: ({ props, queries }) => {
				const cycle = Option.getOrUndefined(stillOpen(queries.cycles))?.find(
					({ id }) => id === props.id,
				)
				return cycle === undefined
					? undefined
					: { id: cycle.id, offset: firstDayOffset(cycle.start) }
			},
		},
		issues: {
			query: Issues,
			args: ({ props }) => ({ order: "board" as const, filter: { cycle: props.id } }),
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ALL_LABELS },
	},
}).make({
	init: () => ({ typed: null, days: null, moving: null, choice: UNSAID, error: null }),
	subscriptions: () => [
		onToastAction(UNDO_DELETE, ([id]) =>
			id === undefined || id === "" ? undefined : CycleMessage.UndoneDelete({ id }),
		),
	],
	update: ($, message) => {
		const cycle = Option.getOrUndefined(stillOpen($.queries.cycles))?.find(
			({ id }) => id === $.props.id,
		)
		const saved = settledAs((reason) => CycleMessage.Saved({ reason }))
		const edit = (field: CycleField, was: Value, to: Value) =>
			EditCycle.make({ id: $.props.id, field, was, to })
		return CycleMessage.match(message, {
			TypedName: ({ name }) =>
				cycle === undefined
					? $.model
					: $.evolve({ typed: { was: $.model.typed?.was ?? cycle.name, name } }),
			LeftName: () => {
				const { typed } = $.model
				if (cycle === undefined || typed === null) {
					return $.evolve({ typed: null })
				}
				const name = typed.name.trim()
				if (name === typed.was || name === cycle.name) {
					return $.evolve({ typed: null })
				}
				return isName(name)
					? $.evolve({ typed: null, error: null }).run(
							edit("name", typed.was, name).pipe(
								settledAs((reason) => CycleMessage.Renamed({ name, reason })),
							),
						)
					: $.evolve({ typed: null, error: NAME_REFUSED })
			},
			Renamed: ({ name, reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							lostWordsToast({
								id: `cycle:${$.props.id}:name`,
								what: "the cycle name",
								words: name,
								reason,
							}),
						),
			PickedDay: ({ which, value }) => {
				const day = dayFromIso(value)
				if (cycle === undefined || day === null) {
					return $.model
				}
				const current = daysText(cycle.start, cycle.end)
				const next = daysWith($.model.days ?? { start: cycle.start, end: cycle.end }, which, day)
				return $.evolve({
					days:
						$.model.moving === null && daysText(next.start, next.end) === current
							? null
							: { ...next, was: $.model.days?.was ?? current },
					error: null,
				})
			},
			ClickedMove: () => {
				const { days } = $.model
				if (cycle === undefined || days === null || $.model.moving !== null) {
					return $.model
				}
				const moving = daysText(days.start, days.end)
				return $.evolve({ moving, error: null }).run(
					edit("days", days.was, moving).pipe(
						Command.match({
							onSuccess: () => CycleMessage.Moved({ reason: null }),
							onFailure: (failure) =>
								CycleMessage.Moved({
									reason:
										failure._tag === "Refused" && failure.tag === "Changed"
											? "Someone changed these dates. Choose Cancel to see the saved dates, then make your changes again."
											: failureText(failure),
								}),
						}),
					),
				)
			},
			Moved: ({ reason }) => {
				const { days, moving } = $.model
				if (reason !== null || moving === null || days === null) {
					return $.evolve({ moving: null, error: reason })
				}
				return $.evolve({
					moving: null,
					days: daysText(days.start, days.end) === moving ? null : { ...days, was: moving },
				})
			},
			ClickedKeepDays: () => $.evolve({ days: null, error: null }),
			ChoseMove: ({ choice }) => $.evolve({ choice, error: null }),
			ClickedClose: () => {
				const move = cycle?.unfinished === 0 ? moveOf(STAY) : moveOf($.model.choice)
				return move === undefined
					? $.model
					: $.evolve({ choice: UNSAID, error: null }).run(
							CloseCycle.make({ id: $.props.id, move }).pipe(saved),
						)
			},
			ClickedReopen: () => $.evolve({ error: null }).run(edit("closed", true, false).pipe(saved)),
			ClickedDelete: () =>
				cycle === undefined
					? $.model
					: $.evolve({ error: null }).run(
							edit("archived", false, true).pipe(
								settledAs((reason) => CycleMessage.Deleted({ name: cycle.name, reason })),
							),
						),
			Deleted: ({ name, reason }) =>
				reason === null
					? $.set($.model).send(
							ToastProvider,
							showToast({
								id: `cycle-deleted:${$.props.id}`,
								title: `Deleted the cycle ${name}`,
								variant: "success",
								action: { label: "Undo", event: UNDO_DELETE, detail: [$.props.id] },
							}),
						)
					: $.evolve({ error: reason }),
			UndoneDelete: ({ id }) =>
				id === $.props.id
					? $.evolve({ error: null }).run(edit("archived", true, false).pipe(saved))
					: $.model,
			Saved: ({ reason }) => $.evolve({ error: reason }),
			RequestedMore: () =>
				hasMoreIssues($.queries.issues) ? $.set($.model).loadMore("issues") : $.model,
		})
	},
	head: ({ props, queries }) => [
		Head.title(
			Option.getOrElse(stillOpen(queries.cycles), () => []).find(({ id }) => id === props.id)
				?.name ?? "Cycle",
		),
	],
	view: keptDrawn((h, model) => {
		const cycles = Option.getOrUndefined(stillOpen(h.queries.cycles))
		const cycle = cycles?.find(({ id }) => id === h.props.id)
		const trail = [{ label: "Cycles", href: cyclesHref() }, { label: cycle?.name ?? "Cycle" }]
		if (cycles !== undefined && cycle === undefined) {
			return NoSuchPage(h, { key: "missing", props: { what: "cycle" } })
		}
		if (cycle === undefined) {
			return Page(
				h,
				{ trail },
				readFailed(h.queries.cycles) &&
					NotLoaded(h, { key: "not-loaded", props: { what: "the cycle" } }),
			)
		}
		const looking = lookingOf(h)
		const now = today()
		const stands = cycleStands(cycle, now)
		const later = Option.getOrElse(stillOpen(h.queries.added), () => [])
		const laterPoints = later.reduce((sum, { estimate }) => sum + (estimate ?? 0), 0)
		const addedOn = new Map(later.map(({ issue, at }) => [issue, at]))
		const issues = loadedIssues(h.queries.issues)
		const row = toItem(prefixShown(h.queries.me))
		const days = model.days ?? { start: cycle.start, end: cycle.end }
		const dayField = (which: "start" | "end", label: string) =>
			DateField(h, {
				key: which,
				props: { label, hideLabel: true, value: dayToIso(days[which]) },
				onEmit: {
					Committed: ({ value }) => CycleMessage.PickedDay({ which, value }),
					RequestedOpen: () => undefined,
				},
			})
		return Page(
			h,
			{
				trail,
				actions: ButtonLink(h, AppRoute.Issues.href({ search: { cycle: cycle.id } }), {
					size: "sm",
					emphasis: "ghost",
				}).children("Open as a list"),
			},
			h.div.attrs(sx(styles.head)).children(
				looking && h.p.attrs(sx(styles.question)).children(daysWords(cycle)),
				!looking &&
					h.div.attrs(sx(styles.row)).children(
						h.span.attrs(sx(styles.name)).children(
							Input(h, { size: "sm" })
								.attrs({ "aria-label": "Cycle name", maxlength: "80" })
								.value(model.typed?.name ?? cycle.name)
								.on("input", ({ value }) => CycleMessage.TypedName({ name: value }))
								.on("blur", CycleMessage.LeftName()),
						),
						dayField("start", "First day"),
						h.span.children("to"),
						dayField("end", "Last day"),
						(days.start !== cycle.start || days.end !== cycle.end) && [
							Button(h, { size: "sm", tone: "accent" })
								.disabled(model.moving !== null)
								.on("click", CycleMessage.ClickedMove())
								.children("Save days"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.disabled(model.moving !== null)
								.on("click", CycleMessage.ClickedKeepDays())
								.children("Cancel"),
						],
						Button(h, { size: "sm", emphasis: "ghost" })
							.attr("aria-label", `Delete ${cycle.name}`)
							.on("click", CycleMessage.ClickedDelete())
							.children("Delete"),
					),
				h.span
					.attrs({
						role: "progressbar",
						"aria-label": "Finished",
						"aria-valuemin": "0",
						"aria-valuemax": "100",
						"aria-valuenow": String(percentOf(cycle)),
						...sx(styles.bar),
					})
					.children(h.span.attrs(sx(styles.filled, fillWidth.at(percentOf(cycle))))),
				h.p
					.attrs(sx(styles.facts))
					.children(
						h.span.attrs(sx(styles.stands)).children(standsWords(cycle, now)),
						h.span.children(`${cycle.done} of ${plural(cycle.issues, "issue")} done`),
						cycle.points > 0 && h.span.children(`${pointsWords(cycle)} finished`),
						later.length > 0 &&
							h.span.children(
								`Added after the first day: ${plural(later.length, "issue")}${laterPoints === 0 ? "" : `, ${plural(laterPoints, "point")}`}`,
							),
					),
				stands === "over" &&
					!looking &&
					h.section.attrs({ "aria-label": "Close this cycle", ...sx(styles.ask) }).children(
						h.p
							.attrs(sx(styles.question))
							.children(
								cycle.unfinished === 0
									? `${cycle.name} ended on ${dayLabel(cycle.end) ?? ""}, with nothing left unfinished.`
									: `${cycle.name} ended on ${dayLabel(cycle.end) ?? ""}. Where should ${cycle.unfinished === 1 ? "its unfinished issue" : `its ${cycle.unfinished} unfinished issues`} go?`,
							),
						h.div.attrs(sx(styles.row)).children(
							cycle.unfinished > 0 &&
								Select(h, { size: "sm", style: styles.fit })
									.attrs({ "aria-label": "Where the unfinished issues go" })
									.value(model.choice)
									.on("change", ({ value }) => CycleMessage.ChoseMove({ choice: value }))
									.children(
										[
											{ value: UNSAID, label: "Choose…" },
											...(cycles ?? []).flatMap((each) =>
												each.id === cycle.id || each.closed
													? []
													: [{ value: each.id, label: `To ${each.name}, ${daysWords(each)}` }],
											),
											{ value: OUT, label: "Out of this cycle, into none" },
											{ value: STAY, label: "Nowhere: leave them in this cycle" },
										].map(({ value, label }) =>
											h.option.key(value).attrs({ value }).children(label),
										),
									),
							Button(h, { size: "sm", tone: "accent" })
								.disabled(cycle.unfinished > 0 && model.choice === UNSAID)
								.on("click", CycleMessage.ClickedClose())
								.children("Close the cycle"),
						),
					),
				stands === "closed" &&
					h.div
						.attrs(sx(styles.row))
						.children(
							h.span.children("This cycle is closed: no issue is offered it."),
							!looking &&
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", CycleMessage.ClickedReopen())
									.children("Open it again"),
						),
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					key: "issues",
					props: {
						ownKeys: ownKeysOf(h),
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: `Issues in ${cycle.name}`,
						heads: "Issue",
						records: issues.map((issue) => {
							const item = row(issue)
							const at = addedOn.get(issue.id)
							return at === undefined
								? item
								: {
										...item,
										values: {
											...item.values,
											later: `Added ${dayLabel(dayFromIso(todayIso(new Date(at)))) ?? ""}`,
										},
									}
						}),
						more: hasMoreIssues(h.queries.issues),
						loading: AsyncResult.isInitial(h.queries.issues),
						fields: [
							...listFields(
								peopleOf(h.queries.people),
								projectsOf(h.queries.projects),
								botsOf(h.queries.bots, h.queries.hosted),
								Option.getOrElse(stillOpen(h.queries.labels), () => []),
							).map((field) => ({
								...field,
								readOnly: "Changed on the issue's page, or in the list",
							})),
							{
								key: "later",
								label: "Added later",
								kind: "text" as const,
								empty: "",
								readOnly: "Put in after the cycle's first day",
							},
						],
						view: { groupBy: "status", sort: [{ key: "priority", direction: "asc" }] },
						columns: [
							{ key: "priority", at: "start", iconOnly: true },
							{ key: "status", at: "start", iconOnly: true },
							...(later.length === 0 ? [] : [{ key: "later" }]),
							{ key: "project", own: true, quiet: true },
							{ key: "estimate", iconOnly: true },
							{ key: "assignee", iconOnly: true, quiet: true },
						],
						sums: { key: "estimate", one: "pt", other: "pts" },
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "issue", other: "issues" },
						empty: readFailed(h.queries.issues)
							? { title: "Couldn't load the issues", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "Nothing planned yet",
									...(looking
										? {}
										: {
												hint: "Put issues in this cycle from their pages, or select some in a list and choose Put in cycle.",
											}),
									art: "statuses",
								},
					},
					onEmit: only({ RequestedMore: () => CycleMessage.RequestedMore() }),
				}),
			),
		)
	}),
})
