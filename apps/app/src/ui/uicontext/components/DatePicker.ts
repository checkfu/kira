import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Calendar as KitCalendar } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { DateTime, Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { sx } from "./Sx.ts"
import { DateField } from "./DateField.ts"
import {
	anchorToField,
	calendarIconPath,
	chevronPath,
	focusControl,
	focusInto,
	fromCalendarDay,
	pickerStyles,
	sheetBackdrop,
	toCalendarDay,
	todayMark,
} from "./dates/CalendarParts.ts"
import {
	boundsOf,
	clampDate,
	dateProblem,
	firstDayOfWeek,
	formatDate,
	IsoDate,
	isoOf,
	isUnavailable,
	monthNames,
	parseDate,
	dateParts,
	startOfMonth,
	UnavailableDates,
} from "./dates/DateMath.ts"

// DatePicker: a DateField with a calendar beside it. The calendar opens from its button or with
// Alt+ArrowDown: the arrow keys move by day and week, PageUp and PageDown by month (with Shift, by
// year), Home and End to the week's ends, and Enter picks. The month and year jump from their menus,
// and a box takes typed words: "tomorrow", "next fri", "in 2 weeks". On a phone the calendar is a
// sheet from the bottom.
//
// The caller owns the value (an ISO day or null) and today, which the picker never reads from the
// clock.
//
//   DatePicker(h, {
//     props: { label: "Due date", value: model.due, today: model.today },
//     onEmit: { Picked: ({ value }) => Msg.PickedDue({ value }) },
//   })
//
// With `look: "trigger"` there's no field: the caller's own button, in the `trigger` slot, opens the
// calendar, so a property row or a chip can pick a day and keep its look. Spread
// `datePickerTrigger(id)` on that button, with the same `id` as the picker's:
//
//   DatePicker(h, {
//     props: { label: "Target date", id: "target", look: "trigger", value, today },
//     onEmit: { Picked: ({ value }) => Msg.PickedTarget({ value }) },
//     slots: { trigger: h.button.attrs({ ...datePickerTrigger("target"), ...sx(styles.chip) }).children("Dec 31") },
//   })

const styles = stylex.create({
	root: { display: "grid", minInlineSize: 0 },
	// a trigger picker leaves its button where the caller put it
	contents: { display: "contents" },
	hidden: {
		position: "absolute",
		width: 1,
		height: 1,
		overflow: "hidden",
		clipPath: "inset(50%)",
		whiteSpace: "nowrap",
	},
	// the footer's buttons, side by side at its end
	actions: { display: "flex", alignItems: "center", gap: 4 },
})

export const DatePickerProps = Schema.Struct({
	/** the day, as YYYY-MM-DD, or null for none */
	value: Schema.NullOr(IsoDate),
	/** today in the reader's time zone, from the app: the calendar marks it and starts there */
	today: IsoDate,
	/** the reader's locale, for the field's order, month names and the week's first day */
	locale: Schema.optional(Schema.String),
	/** the visible label, which names the field and the calendar */
	label: Schema.String,
	/** keep the label for screen readers only */
	hideLabel: Schema.optional(Schema.Boolean),
	/** a hint under the field */
	description: Schema.optional(Schema.String),
	/** the app's message about the value; it wins over the field's own */
	error: Schema.optional(Schema.NullOr(Schema.String)),
	/** the first day allowed */
	min: Schema.optional(IsoDate),
	/** the last day allowed */
	max: Schema.optional(IsoDate),
	/** days that can't be picked: listed days and weekdays */
	unavailable: Schema.optional(UnavailableDates),
	/** the weekday weeks start on, 0 for Sunday; the locale's when left out */
	firstDayOfWeek: Schema.optional(Schema.Int),
	/** the field's id, unique on the page */
	id: Schema.optional(Schema.String),
	/** submits the value under this name in a form */
	name: Schema.optional(Schema.String),
	required: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
	readOnly: Schema.optional(Schema.Boolean),
	/** show a clear button while there's a value; on by default */
	clearable: Schema.optional(Schema.Boolean),
	/** show the box that takes typed words such as "next fri"; on by default */
	typing: Schema.optional(Schema.Boolean),
	/** "field" (the default) types the day in a field; "trigger" opens from the button in the `trigger` slot */
	look: Schema.optional(Schema.Literals(["field", "trigger"])),
})
export type DatePickerProps = typeof DatePickerProps.Type

const DatePickerModel = Schema.Struct({
	open: Schema.Boolean,
	/** the month the calendar shows, as its first day */
	month: Schema.NullOr(IsoDate),
	/** what's typed in the words box */
	text: Schema.String,
})

const DatePickerMessage = UiSchema.TaggedEnum({
	ToggledCalendar: { open: Schema.Boolean },
	CommittedField: { value: Schema.NullOr(Schema.String) },
	RequestedOpenField: {},
	PickedDay: { date: Schema.DateTimeUtc },
	RequestedMonth: { month: Schema.DateTimeUtc },
	PickedMonthOption: { month: Schema.String },
	PickedYearOption: { year: Schema.String },
	UpdatedText: { text: Schema.String },
	SubmittedText: {},
	ClickedToday: {},
	/** the footer's Clear: no day, the calendar closed, focus back on the control that opened it */
	ClickedClear: {},
	ClickedDone: {},
	/** an agent sets the date: an ISO day, words, or "" to clear */
	TypedDate: { text: Schema.String },
})
type DatePickerMessage = typeof DatePickerMessage.Type

export const DatePickerEvents = UiSchema.TaggedEnum({
	/** a day was picked, typed or cleared (null): store it and pass it back as `value` */
	Picked: { value: Schema.NullOr(IsoDate) },
})

/**
 * What a `look: "trigger"` picker's button carries: it opens the calendar, and the calendar is
 * placed under it. `id` is the picker's `id`.
 */
export const datePickerTrigger = (id: string) =>
	({
		type: "button",
		popovertarget: `${id}-calendar`,
		"aria-haspopup": "dialog",
		"data-field-control": id,
	}) as const

const idOf = (props: DatePickerProps) =>
	props.id ?? `date-${(props.name ?? props.label).toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}`

/** Whether a day set can be taken off: unless the app said not, or the picker can't change. */
const clearable = (props: DatePickerProps) =>
	props.clearable !== false &&
	props.required !== true &&
	props.readOnly !== true &&
	props.disabled !== true

const rulesOf = (props: DatePickerProps) => ({
	min: props.min,
	max: props.max,
	unavailable: props.unavailable,
})

/** The month to open on: the value's, else today's, kept inside min and max. */
const openingMonth = (props: DatePickerProps) => {
	const { min, max } = boundsOf(rulesOf(props))
	return startOfMonth(clampDate(props.value ?? props.today, min, max))
}

/** Agents read the date and its limits, and set it as a person types it. */
const DatePickerAgent = Agent.contract({
	component: "DatePicker",
	message: DatePickerMessage,
	id: (props: DatePickerProps) => `date-picker:${idOf(props)}`,
	label: (_model: typeof DatePickerModel.Type, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			value: Schema.NullOr(Schema.String),
			today: Schema.String,
			min: Schema.NullOr(Schema.String),
			max: Schema.NullOr(Schema.String),
		}),
		from: (_model, props) => ({
			value: props.value,
			today: props.today,
			min: props.min ?? null,
			max: props.max ?? null,
		}),
	},
	actions: {
		TypedDate: {
			description:
				'Set the date: an ISO day (2026-12-04), words such as "next fri", or "" to clear',
			enabled: (_model, props) => props.disabled !== true && props.readOnly !== true,
			check: (_model, props, message: { readonly text: string }) => {
				if (message.text.trim() === "") {
					return undefined
				}
				const day = parseDate(message.text, { locale: props.locale, today: props.today })
				return day === null
					? `${message.text} isn't a date.`
					: (dateProblem(day, rulesOf(props), props.locale) ?? undefined)
			},
			settled: (_model, props, message: { readonly text: string }) =>
				props.value ===
				(message.text.trim() === ""
					? null
					: parseDate(message.text, { locale: props.locale, today: props.today })),
		},
	},
})

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const
/** A weekday's number as the calendar takes it, 0 for Sunday. */
const weekday = (day: number) => WEEKDAYS.find((each) => each === day) ?? 0

export const DatePicker = Html.component({
	name: "DatePicker",
	props: DatePickerProps,
	model: DatePickerModel,
	message: DatePickerMessage,
	events: DatePickerEvents,
	slots: ["trigger"],
	restore: (model) => ({ ...model, open: false }),
}).make({
	init: () => ({ open: false, month: null, text: "" }),
	subscriptions: ($) => [DatePickerAgent($)],
	update: ($, message: DatePickerMessage) => {
		const p = $.props
		const opened = () =>
			$.evolve({ open: true, month: openingMonth(p), text: "" }).run(
				focusInto(`${idOf(p)}-calendar`),
			)
		const pick = (value: IsoDate | null) => {
			const closed = $.evolve({ open: false, text: "" })
			return value === p.value ? closed : closed.emit(DatePickerEvents.Picked({ value }))
		}
		const shown = $.model.month ?? openingMonth(p)
		switch (message._tag) {
			case "ToggledCalendar":
				if (message.open === $.model.open) {
					return $.model
				}
				return message.open ? opened() : $.evolve({ open: false })
			case "RequestedOpenField":
				return p.disabled === true || $.model.open ? $.model : opened()
			case "CommittedField":
				return message.value === p.value
					? $.model
					: $.emit(DatePickerEvents.Picked({ value: message.value }))
			case "PickedDay":
				return p.readOnly === true ? $.model : pick(fromCalendarDay(message.date))
			case "RequestedMonth":
				return $.evolve({ month: fromCalendarDay(message.month) })
			case "PickedMonthOption": {
				const { year } = dateParts(shown)
				return $.evolve({ month: isoOf(year, Number(message.month), 1) ?? shown })
			}
			case "PickedYearOption": {
				const { month } = dateParts(shown)
				return $.evolve({ month: isoOf(Number(message.year), month, 1) ?? shown })
			}
			case "UpdatedText": {
				const day = parseDate(message.text, {
					locale: p.locale,
					today: p.today,
					firstDay: p.firstDayOfWeek,
				})
				// the calendar follows what's typed, so the day shows before Enter
				return $.evolve({
					text: message.text,
					month: day === null ? $.model.month : startOfMonth(day),
				})
			}
			case "SubmittedText":
			case "TypedDate": {
				if (p.disabled === true || p.readOnly === true) {
					return $.model
				}
				const text = message._tag === "TypedDate" ? message.text : $.model.text
				if (text.trim() === "") {
					return message._tag === "TypedDate" ? pick(null) : $.model
				}
				const day = parseDate(text, {
					locale: p.locale,
					today: p.today,
					firstDay: p.firstDayOfWeek,
				})
				if (day === null || dateProblem(day, rulesOf(p), p.locale) !== null) {
					return $.model
				}
				return pick(day)
			}
			case "ClickedToday":
				return dateProblem(p.today, rulesOf(p), p.locale) === null && p.readOnly !== true
					? pick(p.today)
					: $.model
			case "ClickedClear":
				return p.value === null || !clearable(p)
					? $.model
					: $.evolve({ open: false, text: "" })
							.emit(DatePickerEvents.Picked({ value: null }))
							.run(focusControl(idOf(p)))
			case "ClickedDone":
				return $.evolve({ open: false })
		}
	},
	view: (h, model) => {
		const p = h.props
		const id = idOf(p)
		const popoverId = `${id}-calendar`
		// closed, the calendar already follows the value, so opening doesn't move it under the focus
		const month = (model.open ? model.month : null) ?? openingMonth(p)
		const { min, max } = boundsOf(rulesOf(p))
		const shownYear = dateParts(month).year
		const todayYear = dateParts(p.today).year
		const firstYear = Math.min(min === null ? todayYear - 100 : dateParts(min).year, shownYear)
		const lastYear = Math.max(max === null ? todayYear + 20 : dateParts(max).year, shownYear)
		const months = monthNames(p.locale)
		const typed =
			model.text.trim() === ""
				? null
				: parseDate(model.text, { locale: p.locale, today: p.today, firstDay: p.firstDayOfWeek })
		const typedProblem = typed === null ? null : dateProblem(typed, rulesOf(p), p.locale)
		const todayAllowed = dateProblem(p.today, rulesOf(p), p.locale) === null
		const icon = (d: string, flip = false) =>
			h.svg
				.attrs({
					width: "16",
					height: "16",
					viewBox: "0 0 16 16",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.5",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
					"aria-hidden": "true",
					...sx(flip && pickerStyles.flip),
				})
				.children(h.path.attrs({ d }))

		const trigger = h.button
			.attrs({
				type: "button",
				popovertarget: popoverId,
				"aria-label": `Choose ${p.label.toLowerCase()}`,
				"aria-haspopup": "dialog",
				"aria-expanded": model.open ? "true" : "false",
				title: "Open calendar (Alt+↓)",
				...sx(pickerStyles.trigger),
			})
			.disabled(p.disabled === true)
			.children(icon(calendarIconPath))

		return h.div.attrs(sx(p.look === "trigger" ? styles.contents : styles.root)).children(
			p.look === "trigger"
				? h.slots.trigger
				: DateField(h, {
						props: {
							value: p.value,
							today: p.today,
							label: p.label,
							id,
							...(p.locale === undefined ? {} : { locale: p.locale }),
							...(p.hideLabel === undefined ? {} : { hideLabel: p.hideLabel }),
							...(p.description === undefined ? {} : { description: p.description }),
							...(p.error === undefined ? {} : { error: p.error }),
							...(p.min === undefined ? {} : { min: p.min }),
							...(p.max === undefined ? {} : { max: p.max }),
							...(p.unavailable === undefined ? {} : { unavailable: p.unavailable }),
							...(p.name === undefined ? {} : { name: p.name }),
							...(p.required === undefined ? {} : { required: p.required }),
							...(p.disabled === undefined ? {} : { disabled: p.disabled }),
							...(p.readOnly === undefined ? {} : { readOnly: p.readOnly }),
							...(p.clearable === undefined ? {} : { clearable: p.clearable }),
						},
						onEmit: {
							Committed: ({ value }) => DatePickerMessage.CommittedField({ value }),
							RequestedOpen: () => DatePickerMessage.RequestedOpenField(),
						},
						slots: { end: trigger },
					}),
			h.div
				.attrs({
					id: popoverId,
					role: "dialog",
					"aria-label": p.label,
					...sx(pickerStyles.popover, sheetBackdrop),
				})
				.popover("auto", model.open)
				.on("toggle", ({ open }) => DatePickerMessage.ToggledCalendar({ open }))
				.onMount(anchorToField(id))
				.children(
					h.div.attrs(sx(pickerStyles.sheetHeader)).children(
						h.h2.attrs(sx(pickerStyles.sheetTitle)).children(p.label),
						h.button
							.attrs({ type: "button", ...sx(pickerStyles.text) })
							.on("click", DatePickerMessage.ClickedDone())
							.children("Done"),
					),
					h.div.attrs(sx(pickerStyles.body)).children(
						p.typing !== false &&
							p.readOnly !== true &&
							h.div.children(
								h.input
									.attrs({
										type: "text",
										placeholder: "Type a date, like “next fri”",
										"aria-label": "Type a date",
										// the calendar opens with this field focused, as its words invite: what is typed at
										// once is a date, never keys to the days, where a space picks the day in focus
										"data-autofocus": "",
										"aria-describedby": `${id}-typed`,
										enterkeyhint: "done",
										autocomplete: "off",
										spellcheck: "false",
										...sx(pickerStyles.natural),
									})
									.value(model.text)
									.on("input", ({ value }) => DatePickerMessage.UpdatedText({ text: value }))
									.on(
										"keydown",
										({ key, composing }) =>
											key === "Enter" && !composing ? DatePickerMessage.SubmittedText() : undefined,
										{ preventDefault: true },
									),
								h.p
									.attrs({
										id: `${id}-typed`,
										"aria-live": "polite",
										...sx(
											pickerStyles.naturalHint,
											model.text.trim() !== "" &&
												(typed === null || typedProblem !== null) &&
												pickerStyles.naturalWrong,
										),
									})
									.children(
										model.text.trim() === ""
											? ""
											: typed === null
												? "Not a date yet. Try “tomorrow”, “in 2 weeks” or “Mar 5”."
												: (typedProblem ??
													`${formatDate(typed, p.locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}. Press Enter to pick it.`),
									),
							),
						KitCalendar(h, {
							props: {
								value: p.value === null ? null : toCalendarDay(p.value),
								month: toCalendarDay(month),
								today: toCalendarDay(p.today),
								...(min === null ? {} : { min: toCalendarDay(min) }),
								...(max === null ? {} : { max: toCalendarDay(max) }),
								firstDayOfWeek: weekday(p.firstDayOfWeek ?? firstDayOfWeek(p.locale)),
								...(p.locale === undefined ? {} : { locale: p.locale }),
								...(p.disabled === undefined ? {} : { disabled: p.disabled }),
								...(p.readOnly === undefined ? {} : { readOnly: p.readOnly }),
							},
							onEmit: {
								Picked: ({ date }) => DatePickerMessage.PickedDay({ date }),
								RequestedMonth: ({ month: next }) =>
									DatePickerMessage.RequestedMonth({ month: next }),
							},
							view: (calendar) => {
								const [shown] = calendar.months
								return calendar.root(h.div.attrs(sx(pickerStyles.calendar))).children(
									h.div.attrs(sx(pickerStyles.header)).children(
										h.div.attrs(sx(pickerStyles.jump)).children(
											h.select
												.attrs({ "aria-label": "Month", ...sx(pickerStyles.jumpSelect) })
												.on("change", ({ value }) =>
													DatePickerMessage.PickedMonthOption({ month: value }),
												)
												.children(
													months.map((name, i) =>
														h.option
															.key(String(i))
															.attrs({ value: String(i + 1) })
															.selected(dateParts(month).month === i + 1)
															.children(name),
													),
												),
											h.select
												.attrs({ "aria-label": "Year", ...sx(pickerStyles.jumpSelect) })
												.on("change", ({ value }) =>
													DatePickerMessage.PickedYearOption({ year: value }),
												)
												.children(
													Array.from(
														{ length: lastYear - firstYear + 1 },
														(_, i) => lastYear - i,
													).map((y) =>
														h.option
															.key(String(y))
															.attrs({ value: String(y) })
															.selected(y === shownYear)
															.children(String(y)),
													),
												),
										),
										calendar
											.previous(
												h.button.attrs({
													"aria-label": "Previous month",
													"aria-keyshortcuts": "PageUp",
													...sx(pickerStyles.nav),
												}),
											)
											.children(icon(chevronPath.previous, true)),
										calendar
											.next(
												h.button.attrs({
													"aria-label": "Next month",
													"aria-keyshortcuts": "PageDown",
													...sx(pickerStyles.nav),
												}),
											)
											.children(icon(chevronPath.next, true)),
									),
									shown.heading(h.h2.attrs(sx(styles.hidden))).children(shown.title),
									shown.grid(h.table.attrs(sx(pickerStyles.grid))).children(
										h.thead(
											h.tr(
												...calendar.weekdays.map((day, index) =>
													calendar
														.weekday({ element: h.th.attrs(sx(pickerStyles.weekday)), index })
														.children(day.short),
												),
											),
										),
										h.tbody(
											...shown.weeks.map((week) =>
												h.tr
													.key(week[0] === undefined ? "" : DateTime.formatIsoDateUtc(week[0]))
													.children(
														...week.map((date) => {
															const iso = fromCalendarDay(date)
															return shown
																.cell({ element: h.td.attrs(sx(pickerStyles.cell)), date })
																.children(
																	shown
																		.day({
																			element: h.button.attrs(sx(pickerStyles.day, todayMark)),
																			date,
																			unavailable: isUnavailable(iso, p.unavailable),
																		})
																		.children(String(DateTime.getPartUtc(date, "day"))),
																)
														}),
													),
											),
										),
									),
								)
							},
						}),
						h.div.attrs(sx(pickerStyles.footer)).children(
							h.span.children(
								p.value === null
									? "No date"
									: formatDate(p.value, p.locale, {
											weekday: "short",
											month: "short",
											day: "numeric",
											year: "numeric",
										}),
							),
							h.div.attrs(sx(styles.actions)).children(
								// only with a day to take off: an empty picker has nothing to clear
								p.value !== null &&
									clearable(p) &&
									h.button
										.attrs({ type: "button", ...sx(pickerStyles.text, pickerStyles.quiet) })
										.on("click", DatePickerMessage.ClickedClear())
										.children("Clear"),
								h.button
									.attrs({ type: "button", ...sx(pickerStyles.text) })
									.disabled(!todayAllowed || p.readOnly === true || p.disabled === true)
									.on("click", DatePickerMessage.ClickedToday())
									.children("Today"),
							),
						),
					),
				),
		)
	},
})
