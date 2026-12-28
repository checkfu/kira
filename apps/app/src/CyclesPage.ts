import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import * as stylex from "@stylexjs/stylex"
import { CycleName, cycleStands } from "@kira/board/Cycles"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	cycleDayProps,
	DraftDays,
	daysWords,
	NAME_REFUSED,
	nextCycle,
	pickedDay,
	pointsWords,
	standsWords,
} from "./CycleWords.ts"
import { LIST_ROW } from "./Density.ts"
import { keptDrawn } from "./Drawn.ts"
import { today } from "./fields.ts"
import { CreateCycle, CyclesOf, failureText, NOT_LOADED, readFailed } from "./Kira.ts"
import type { CycleListed } from "./Kira.ts"
import { NewInHeader, newInHeaderLabel } from "./ListToolbar.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute, cycleHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { DateField } from "./ui/uicontext/components/DateField.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { FormField, Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// Cycles: the periods the workspace plans its issues into, each with its days, where it stands and
// how far along it is. New cycle offers the next two weeks. The sidebar names this page once there
// is a cycle; until then Search leads here.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
	form: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		paddingInline: 25,
		paddingBlock: "4px 20px",
	},
	days: { display: "flex", flexWrap: "wrap", gap: space.lg },
	create: { alignSelf: "flex-end" },
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "stands", label: "Stands", kind: "text", readOnly: "Worked out from its days" },
	{ key: "days", label: "Days", kind: "text", readOnly: "Set on the cycle's page" },
	{ key: "done", label: "Issues done", kind: "text", readOnly: "Worked out from its issues" },
	{ key: "points", label: "Points finished", kind: "text", readOnly: "Worked out from its issues" },
]

const itemOf = (cycle: CycleListed): Item => ({
	id: cycle.id,
	title: cycle.name,
	href: cycleHref(cycle.id),
	values: {
		stands: standsWords(cycle, today()),
		days: daysWords(cycle),
		done: `${cycle.done} of ${cycle.issues} done`,
		points: cycle.points === 0 ? "" : pointsWords(cycle),
	},
})

/** What a new cycle holds until it is made. */
const Draft = Schema.Struct({
	name: Schema.String,
	...DraftDays.fields,
	/** on its way to the board */
	sending: Schema.Boolean,
	error: Schema.NullOr(Schema.String),
})

const CyclesMessage = UiSchema.TaggedEnum({
	ToggledNew: { open: Schema.Boolean },
	TypedName: { name: Schema.String },
	PickedDay: { which: Schema.Literals(["start", "end"]), value: Schema.NullOr(Schema.String) },
	Submitted: {},
	Settled: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
})

const isName = Schema.is(CycleName)

export const CyclesPage = Html.component({
	name: "CyclesPage",
	reads: { looking: lookingSource, locale: localeSource },
	model: Schema.Struct({ draft: Schema.NullOr(Draft) }),
	message: CyclesMessage,
	// one that was on its way is not sent again by Back or a reload
	restore: ({ draft }) => ({ draft: draft === null ? null : { ...draft, sending: false } }),
	queries: { cycles: { query: CyclesOf, args: () => ({}) }, preferences: ownKeysQuery },
}).make({
	init: () => ({ draft: null }),
	update: ($, message) => {
		const { draft } = $.model
		const cycles = Option.getOrElse(stillOpen($.queries.cycles), () => [])
		return CyclesMessage.match(message, {
			ToggledNew: ({ open }) =>
				$.evolve({
					draft: open
						? { ...nextCycle(cycles, today()), incomplete: [], sending: false, error: null }
						: null,
				}),
			TypedName: ({ name }) =>
				draft === null ? $.model : $.evolve({ draft: { ...draft, name, error: null } }),
			PickedDay: ({ which, value }) =>
				draft === null
					? $.model
					: $.evolve({
							draft: { ...draft, ...pickedDay(draft, which, value), error: null },
						}),
			Submitted: () => {
				if (draft === null || draft.sending || draft.incomplete.length > 0) {
					return $.model
				}
				const name = draft.name.trim()
				return isName(name)
					? $.evolve({ draft: { ...draft, sending: true, error: null } }).run(
							CreateCycle.make({ name, start: draft.start, end: draft.end }).pipe(
								Command.match({
									onSuccess: ({ id }) => CyclesMessage.Settled({ id, reason: null }),
									onFailure: (failure) =>
										CyclesMessage.Settled({ id: null, reason: failureText(failure) }),
								}),
							),
						)
					: $.evolve({ draft: { ...draft, error: NAME_REFUSED } })
			},
			Settled: ({ id, reason }) =>
				id === null
					? $.evolve({ draft: draft === null ? null : { ...draft, sending: false, error: reason } })
					: $.evolve({ draft: null }).run(
							Router.push(AppRoute, AppRoute.Cycle({ params: { id } })).pipe(Command.asNoop),
						),
		})
	},
	head: () => [Head.title("Cycles")],
	view: keptDrawn((h, { draft }) => {
		const failed = readFailed(h.queries.cycles)
		const now = today()
		// the open ones first, each lot in the order of its days
		const cycles = Option.getOrElse(stillOpen(h.queries.cycles), () => []).toSorted(
			(a, b) => Number(a.closed) - Number(b.closed),
		)
		const dayField = (which: "start" | "end", label: string, days: typeof DraftDays.Type) =>
			DateField(h, {
				key: which,
				props: { label, ...cycleDayProps(days, which) },
				onEmit: {
					Committed: ({ value }) => CyclesMessage.PickedDay({ which, value }),
					RequestedOpen: () => undefined,
				},
			})
		return Page(
			h,
			{
				trail: [{ label: "Cycles" }],
				actions:
					!lookingOf(h) &&
					Dialog(h, {
						key: "new-cycle",
						open: draft !== null,
						onOpenChange: (open) => CyclesMessage.ToggledNew({ open }),
						title: "New cycle",
						trigger: (dialog) =>
							dialog.trigger(NewInHeader(h)).children(...newInHeaderLabel(h, "New cycle")),
						onSubmit: CyclesMessage.Submitted(),
						children: h.div.attrs(sx(styles.form)).children(
							draft !== null && [
								FormField(h, { id: "cycle-name", label: "Name" }, (attrs) =>
									Input(h, { size: "sm" })
										.attrs({ ...attrs, maxlength: "80", autofocus: "" })
										.value(draft.name)
										.on("input", ({ value }) => CyclesMessage.TypedName({ name: value })),
								),
								h.div
									.attrs(sx(styles.days))
									.children(
										dayField("start", "First day", draft),
										dayField("end", "Last day", draft),
									),
								draft.error !== null && InlineNotice(h, { tone: "danger", text: draft.error }),
								Button(h, { tone: "primary", type: "submit", style: styles.create })
									.disabled(
										draft.sending || draft.incomplete.length > 0 || draft.name.trim() === "",
									)
									.children(draft.sending ? "Making…" : "Make cycle"),
							],
						),
					}),
			},
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					key: "cycles",
					props: {
						ownKeys: ownKeysOf(h),
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Cycles",
						heads: "Cycle",
						records: cycles.map(itemOf),
						loading: AsyncResult.isInitial(h.queries.cycles),
						fields: FIELDS,
						columns: [
							{ key: "stands", quiet: cycles.every((each) => cycleStands(each, now) !== "over") },
							{ key: "days" },
							{ key: "done" },
							{ key: "points" },
						],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "cycle", other: "cycles" },
						empty: failed
							? { title: "Couldn't load the cycles", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No cycles yet",
									hint: "A cycle is a period the team plans its issues into, two weeks say. Make one with New cycle, then put issues in it from their pages or a list.",
									art: "statuses",
								},
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "the cycles" } })
							: null,
					},
				}),
			),
		)
	}),
})
