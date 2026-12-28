import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, font, motion, corner, space } from "../tokens.stylex.ts"
import {
	dateProblem,
	dayPeriods,
	daysInMonth,
	formatTimeOfDay,
	IsoDate,
	isIsoDate,
	isIsoTime,
	monthNames,
	parseDate,
	parseTime,
	UnavailableDates,
	uses12Hour,
} from "./DateMath.ts"
import {
	bounds,
	display,
	Draft,
	draftOf,
	editable,
	filled,
	placeholder,
	SegmentKind,
	segmentLabel,
	segmentsOf,
	settle,
	step,
	type,
	valueOf,
} from "./Segments.ts"
import type { FieldKind } from "./Segments.ts"

// A segmented date or time field: each part (month, day, year; hour, minute, AM/PM) is its own small
// spin button, in the locale's order. Type digits and the field moves on by itself; the arrow keys
// step a part, Left and Right move between parts, Backspace clears one, and a paste reads a whole
// date ("2026-03-05", "5 March", "next fri") or time ("930p", "21:30"). Alt+ArrowDown asks a picker
// around it to open.
//
// The caller owns the value, an ISO string or null. The field reports `Committed` once the parts
// make a real, allowed value, or null when every part is cleared. Until then it keeps what was
// typed and, once the person leaves, says what's wrong.

// a field's quiet line at rest, the same mix FormControls draws
const fieldLine = `color-mix(in srgb, ${color.controlLine} 35%, ${color.line})`

const styles = stylex.create({
	field: { display: "grid", gap: space.sm, minInlineSize: 0, alignContent: "start" },
	label: { fontWeight: 500, fontSize: font.sm, color: color.fg, justifySelf: "start" },
	hidden: {
		position: "absolute",
		width: 1,
		height: 1,
		overflow: "hidden",
		clipPath: "inset(50%)",
		whiteSpace: "nowrap",
	},
	control: {
		boxSizing: "border-box",
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		inlineSize: "100%",
		minInlineSize: 0,
		minBlockSize: { default: 36, "@media (pointer: coarse)": 44 },
		paddingInlineStart: space.md,
		paddingInlineEnd: space.xxs,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: {
			default: fieldLine,
			":hover:not(:focus-within)": color.controlLine,
			":focus-within": color.fg,
		},
		borderRadius: corner.control,
		backgroundColor: color.panel,
		color: color.fg,
		boxShadow: {
			default: "none",
			":focus-within": `0 0 0 3px color-mix(in srgb, ${color.focusRing} 24%, transparent)`,
		},
		transitionProperty: "border-color, box-shadow",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		cursor: "text",
	},
	controlInvalid: {
		borderColor: {
			default: color.danger,
			":hover:not(:focus-within)": color.danger,
			":focus-within": color.danger,
		},
		boxShadow: {
			default: "none",
			":focus-within": `0 0 0 3px color-mix(in srgb, ${color.danger} 20%, transparent)`,
		},
	},
	controlQuiet: {
		backgroundColor: color.raised,
		borderColor: {
			default: color.lineStrong,
			":hover:not(:focus-within)": color.lineStrong,
			":focus-within": color.fg,
		},
		cursor: "default",
	},
	controlDisabled: { color: color.muted, cursor: "not-allowed" },
	segments: {
		display: "flex",
		alignItems: "center",
		minInlineSize: 0,
		fontVariantNumeric: "tabular-nums",
		fontSize: { default: font.base, "@media (pointer: coarse)": font.lg },
		whiteSpace: "nowrap",
	},
	segment: {
		boxSizing: "content-box",
		blockSize: { default: 26, "@media (pointer: coarse)": 34 },
		paddingInline: 2,
		margin: 0,
		borderWidth: 0,
		borderRadius: 4,
		backgroundColor: { default: "transparent", ":focus": color.selected },
		color: "inherit",
		caretColor: "transparent",
		fontFamily: "inherit",
		fontSize: "inherit",
		fontVariantNumeric: "tabular-nums",
		textAlign: "center",
		// as wide as its digits or its placeholder, so "mm" and "TT" fit and "07" doesn't float
		fieldSizing: "content",
		outline: "none",
		cursor: { default: "text", ":disabled": "not-allowed", ":read-only": "default" },
		"::placeholder": { color: color.faint, opacity: 1 },
		"::selection": { backgroundColor: "transparent" },
	},
	segmentFocusedInvalid: {
		backgroundColor: {
			default: "transparent",
			":focus": `color-mix(in srgb, ${color.danger} 16%, transparent)`,
		},
	},
	literal: { color: color.faint, paddingInline: 1, userSelect: "none" },
	end: { display: "flex", alignItems: "center", flexShrink: 0 },
	// the empty end of the box: a press there goes to the first empty part
	spacer: { flexGrow: 1, alignSelf: "stretch", minInlineSize: space.xs },
	clear: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		inlineSize: { default: 28, "@media (pointer: coarse)": 40 },
		blockSize: { default: 28, "@media (pointer: coarse)": 40 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: { default: color.faint, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
		transform: { default: null, ":active": `scale(${motion.press})` },
		transitionProperty: "transform, color, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	clearHidden: { visibility: "hidden" },
	description: { margin: 0, color: color.muted, fontSize: font.sm, overflowWrap: "anywhere" },
	message: { margin: 0, color: color.danger, fontSize: font.sm, overflowWrap: "anywhere" },
})

/** Field width: each part's placeholder plus its padding, so the field never jumps as it fills. */
const segmentWidth = stylex.create({
	two: {
		inlineSize: { default: "1.9em", "@supports (field-sizing: content)": "auto" },
		minInlineSize: "2ch",
	},
	four: {
		inlineSize: { default: "2.6em", "@supports (field-sizing: content)": "auto" },
		minInlineSize: "4ch",
	},
	period: {
		inlineSize: { default: "2.6em", "@supports (field-sizing: content)": "auto" },
		minInlineSize: "2ch",
	},
})

const SegmentFieldModel = Schema.Struct({
	/** the parts being edited, or null to show the value */
	draft: Schema.NullOr(Draft),
	/** the value the draft started from: a new value from outside drops the draft */
	base: Schema.NullOr(Schema.String),
	/** digits typed into the focused part that it may still take more of */
	buffer: Schema.String,
	focused: Schema.NullOr(SegmentKind),
	/** what's wrong with the draft, shown once the person leaves the field or pastes */
	problem: Schema.NullOr(Schema.String),
	/** the person changed the field: an empty required field says so once they leave */
	edited: Schema.Boolean,
})
type SegmentFieldModel = typeof SegmentFieldModel.Type

export const SegmentFieldMessage = UiSchema.TaggedEnum({
	FocusedSegment: { segment: SegmentKind },
	LeftField: {},
	PressedKey: { segment: SegmentKind, key: Schema.String, shift: Schema.Boolean },
	TypedOnScreenKeyboard: {
		segment: SegmentKind,
		text: Schema.String,
		caret: Schema.NullOr(Schema.Finite),
		deleted: Schema.Boolean,
	},
	PastedText: { text: Schema.String },
	ClickedClear: {},
	ClickedSpace: {},
})
type SegmentFieldMessage = typeof SegmentFieldMessage.Type

export const SegmentFieldEvents = UiSchema.TaggedEnum({
	/** the parts make a new value (null when cleared): store it and pass it back as `value` */
	Committed: {
		value: Schema.NullOr(Schema.String),
		/** A form may accept a deliberate clear but not an unfinished date. */
		incomplete: Schema.optional(Schema.Literal(true)),
	},
	/** Alt+ArrowDown: a picker around the field opens its calendar or list */
	RequestedOpen: {},
})

/** The props both fields share. */
const shared = {
	/** the reader's locale, for the parts' order and the clock; the browser's when left out */
	locale: Schema.optional(Schema.String),
	/** the visible label, which names the field */
	label: Schema.String,
	/** keep the label for screen readers only, as in a toolbar */
	hideLabel: Schema.optional(Schema.Boolean),
	/** a hint under the field */
	description: Schema.optional(Schema.String),
	/** the app's message about the value ("Due date can't be before the start date"); it wins over the field's own */
	error: Schema.optional(Schema.NullOr(Schema.String)),
	/** the field's id, which its parts' ids start with; the label's text when left out */
	id: Schema.optional(Schema.String),
	/** submits the value under this name in a form */
	name: Schema.optional(Schema.String),
	required: Schema.optional(Schema.Boolean),
	/** Report null for an incomplete draft too, so a form can't submit the previous value. */
	reportIncomplete: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
	/** focusable and readable, but not editable */
	readOnly: Schema.optional(Schema.Boolean),
	/** show a clear button while the field has a value; on by default */
	clearable: Schema.optional(Schema.Boolean),
	/** today, as an ISO day: where an empty part starts when stepped, and what "tomorrow" means in a paste */
	today: Schema.optional(IsoDate),
} as const

/**
 * The props of a DateField and a TimeField. A date field takes days (YYYY-MM-DD), a time field
 * times (HH:mm, 24-hour); `unavailable` is for days, `hour12` and `minuteStep` for times.
 */
export const SegmentFieldProps = Schema.Struct({
	/** the day as YYYY-MM-DD, or the time as HH:mm on a 24-hour clock; null for none */
	value: Schema.NullOr(Schema.String),
	/** the first day or time allowed */
	min: Schema.optional(Schema.String),
	/** the last day or time allowed */
	max: Schema.optional(Schema.String),
	/** days that can't be picked: listed days and weekdays */
	unavailable: Schema.optional(UnavailableDates),
	/** a 12-hour clock with AM and PM; the locale's clock when left out */
	hour12: Schema.optional(Schema.Boolean),
	/** minutes the arrow keys step a time by; 1 by default */
	minuteStep: Schema.optional(Schema.Int),
	...shared,
})
export type SegmentFieldProps = typeof SegmentFieldProps.Type
export const DateFieldProps = SegmentFieldProps
export type DateFieldProps = SegmentFieldProps
export const TimeFieldProps = SegmentFieldProps
export type TimeFieldProps = SegmentFieldProps

type AnyProps = SegmentFieldProps

const SegmentRef = Html.ref("SegmentField.segment", "input")
const silent = () => Component.noop

const hour12Of = (kind: FieldKind, props: AnyProps) =>
	kind === "time" && (props.hour12 ?? uses12Hour(props.locale))

const idOf = (props: AnyProps) =>
	props.id ?? `field-${(props.name ?? props.label).toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}`

/** The parts on screen: the draft while it's current, the value otherwise. */
const currentDraft = (kind: FieldKind, model: SegmentFieldModel, props: AnyProps) =>
	model.draft !== null && model.base === props.value
		? model.draft
		: draftOf(kind, props.value, hour12Of(kind, props))

const fieldPattern = (kind: FieldKind, locale: string | undefined, hour12: boolean) =>
	segmentsOf(kind, locale, hour12)
		.map((s) => (s.kind === "literal" ? s.text : placeholder(s.kind, locale)))
		.join("")

/** Why a full set of parts isn't a value the field may commit, or null when it is. */
const problemOf = (kind: FieldKind, draft: Draft, props: AnyProps): string | null => {
	const hour12 = hour12Of(kind, props)
	const kinds = editable(segmentsOf(kind, props.locale, hour12))
	const count = filled(kinds, draft)
	if (count === 0) {
		return props.required === true ? `Enter a ${kind}.` : null
	}
	const value = valueOf(kind, draft, hour12)
	if (value === null) {
		if (
			kind === "date" &&
			count === kinds.length &&
			draft.month !== null &&
			draft.year !== null &&
			draft.year >= 1000
		) {
			const month = monthNames(props.locale)[draft.month - 1] ?? ""
			return `${month} ${draft.year} has ${daysInMonth(draft.year, draft.month)} days.`
		}
		return `Enter a full ${kind}, like ${fieldPattern(kind, props.locale, hour12)}.`
	}
	if (kind === "date") {
		return dateProblem(
			value,
			{
				min: isIsoDate(props.min) ? props.min : null,
				max: isIsoDate(props.max) ? props.max : null,
				unavailable: props.unavailable,
			},
			props.locale,
		)
	}
	const min = isIsoTime(props.min) ? props.min : null
	const max = isIsoTime(props.max) ? props.max : null
	const say = (t: string) => formatTimeOfDay(t, props.locale, hour12)
	if (min !== null && max !== null && min <= max && (value < min || value > max)) {
		return `Pick a time from ${say(min)} to ${say(max)}.`
	}
	if (min !== null && value < min) {
		return `Pick a time at or after ${say(min)}.`
	}
	if (max !== null && value > max) {
		return `Pick a time at or before ${say(max)}.`
	}
	return null
}

const widthOfSegment = (k: SegmentKind): Style =>
	k === "year" ? segmentWidth.four : k === "period" ? segmentWidth.period : segmentWidth.two

const focusSegment = (segment: SegmentKind) => HtmlCommand.focus(SegmentRef.at(segment), silent)

/**
 * The shared field. `kind` picks the parts; DateField and TimeField are this with their props.
 */
export const makeSegmentField = (name: string, kind: FieldKind) =>
	Html.component({
		name,
		props: SegmentFieldProps,
		model: SegmentFieldModel,
		message: SegmentFieldMessage,
		events: SegmentFieldEvents,
		slots: ["end"],
		restore: (model) => ({ ...model, buffer: "", focused: null }),
	}).make({
		init: () => ({
			draft: null,
			base: null,
			buffer: "",
			focused: null,
			problem: null,
			edited: false,
		}),
		update: ($, message: SegmentFieldMessage) => {
			const p = $.props
			const m = $.model
			const hour12 = hour12Of(kind, p)
			const kinds = editable(segmentsOf(kind, p.locale, hour12))
			const draft = currentDraft(kind, m, p)
			const locked = p.disabled === true || p.readOnly === true
			const incomplete = (next: Draft, problem: string | null, buffer = "") => {
				const base = p.reportIncomplete === true ? null : p.value
				const step = $.evolve({ draft: next, base, buffer, problem })
				return p.reportIncomplete === true
					? step.emit(SegmentFieldEvents.Committed({ value: null, incomplete: true }))
					: step
			}
			const alreadyClear = p.value === null && (p.reportIncomplete !== true || m.draft === null)

			// After an edit: commit a value the parts make, or keep the draft and say what's wrong.
			const edited = (
				next: Draft,
				buffer: string,
				options: { readonly announce?: boolean; readonly moveTo?: SegmentKind | null } = {},
			) => {
				// A date can already be valid while its day or month is only half typed.
				if (kind === "date" && buffer !== "") {
					return $.evolve({ draft: next, base: p.value, buffer, problem: null })
				}
				const value = valueOf(kind, next, hour12)
				const count = filled(kinds, next)
				// Waiting for blur can move Save and Cancel under the pointer during the click.
				const problem =
					value === null
						? (count === kinds.length || p.reportIncomplete === true) && buffer === ""
							? problemOf(kind, next, p)
							: null
						: problemOf(kind, next, p)
				const move = options.moveTo === undefined || options.moveTo === null ? null : options.moveTo
				if (count === 0 && buffer === "") {
					const step = $.evolve({
						draft: null,
						base: null,
						buffer: "",
						problem,
						edited: true,
					})
					const out = alreadyClear ? step : step.emit(SegmentFieldEvents.Committed({ value: null }))
					return move === null ? out : out.run(focusSegment(move))
				}
				if (value !== null && problem === null) {
					const step = $.evolve({ draft: null, base: null, buffer, problem: null })
					const out = value === p.value ? step : step.emit(SegmentFieldEvents.Committed({ value }))
					return move === null ? out : out.run(focusSegment(move))
				}
				const step = incomplete(
					next,
					problem ?? (options.announce === true ? problemOf(kind, next, p) : null),
					buffer,
				)
				return move === null ? step : step.run(focusSegment(move))
			}

			const neighbour = (segment: SegmentKind, by: number) =>
				kinds[kinds.indexOf(segment) + by] ?? null

			switch (message._tag) {
				case "FocusedSegment": {
					if (m.focused === message.segment) {
						return m
					}
					// leaving a part half-typed: a 2-digit year is this century
					if (m.focused !== null && m.buffer !== "" && !locked) {
						return edited(settle(draft, m.focused, m.buffer), "").evolve({
							focused: message.segment,
							buffer: "",
						})
					}
					return $.evolve({ focused: message.segment, buffer: "" })
				}
				case "LeftField": {
					const settled =
						m.focused !== null && m.buffer !== "" ? settle(draft, m.focused, m.buffer) : draft
					const left = $.evolve({ focused: null, buffer: "" })
					if (locked) {
						return left
					}
					const value = valueOf(kind, settled, hour12)
					const count = filled(kinds, settled)
					if (value !== null && problemOf(kind, settled, p) === null) {
						const step = $.evolve({
							focused: null,
							buffer: "",
							draft: null,
							base: null,
							problem: null,
						})
						return value === p.value ? step : step.emit(SegmentFieldEvents.Committed({ value }))
					}
					if (count === 0) {
						return $.evolve({
							focused: null,
							buffer: "",
							draft: null,
							base: p.value,
							problem: p.required === true && m.edited ? `Enter a ${kind}.` : null,
						})
					}
					return incomplete(settled, problemOf(kind, settled, p)).evolve({ focused: null })
				}
				case "PressedKey": {
					const { segment } = message
					// the parts always run left to right, so the arrows stay physical
					const { key } = message
					if (key === "ArrowLeft" || key === "ArrowRight") {
						const next = neighbour(segment, key === "ArrowRight" ? 1 : -1)
						return next === null ? m : $.run(focusSegment(next))
					}
					if (key === "AltArrowDown") {
						return p.disabled === true ? m : $.emit(SegmentFieldEvents.RequestedOpen())
					}
					if (locked) {
						return m
					}
					if (key === "Enter") {
						return edited(settle(draft, segment, m.buffer), "", { announce: true })
					}
					if (key === "Escape") {
						return m.draft === null
							? m
							: $.evolve({ draft: null, base: null, buffer: "", problem: null })
					}
					if (key === "ArrowUp" || key === "ArrowDown") {
						const delta = key === "ArrowUp" ? 1 : -1
						const stepped = step(draft, segment, delta, {
							hour12,
							today: p.today,
							minuteStep: kind === "time" ? (p.minuteStep ?? 1) : 1,
						})
						return edited(stepped, "", { announce: true })
					}
					if (key === "PageUp" || key === "PageDown") {
						const size =
							segment === "year"
								? 10
								: segment === "minute"
									? 10
									: segment === "hour"
										? 3
										: segment === "day"
											? 7
											: 3
						let stepped = draft
						for (let i = 0; i < size; i++) {
							stepped = step(stepped, segment, key === "PageUp" ? 1 : -1, {
								hour12,
								today: p.today,
							})
						}
						return edited(stepped, "", { announce: true })
					}
					if (key === "Home" || key === "End") {
						if (segment === "year") {
							return m
						}
						const { min, max } = bounds(segment, draft, hour12)
						return edited({ ...draft, [segment]: key === "Home" ? min : max }, "", {
							announce: true,
						})
					}
					if (key === "Backspace" || key === "Delete") {
						if (m.buffer.length > 1) {
							const buffer = m.buffer.slice(0, -1)
							return edited({ ...draft, [segment]: Number(buffer) || null }, buffer)
						}
						const empty = draft[segment] === null && m.buffer === ""
						const cleared = { ...draft, [segment]: null }
						// Backspace in an empty part goes back to the one before
						const back = key === "Backspace" && empty ? neighbour(segment, -1) : null
						return edited(cleared, "", { moveTo: back })
					}
					const lower = key.toLowerCase()
					if (kind === "time" && hour12 && (lower === "a" || lower === "p")) {
						return edited({ ...draft, period: lower === "a" ? 0 : 1 }, "")
					}
					if (/^\d$/u.test(key)) {
						if (segment === "period") {
							return m
						}
						const typed = type(draft, segment, m.buffer, key, { hour12 })
						const next = typed.advance ? neighbour(segment, 1) : null
						return edited(typed.draft, typed.buffer, { moveTo: next })
					}
					// the separators and a space move on, as they would in a typed date or time
					if ([" ", "/", ".", "-", ":", ",", "h"].includes(key)) {
						const next = neighbour(segment, 1)
						if (next === null || (m.buffer === "" && draft[segment] === null)) {
							return m
						}
						const settled = settle(draft, segment, m.buffer)
						return edited(settled, "", { moveTo: next })
					}
					return m
				}
				case "TypedOnScreenKeyboard": {
					if (locked) {
						return m
					}
					if (message.deleted) {
						return edited({ ...draft, [message.segment]: null }, "")
					}
					// an on-screen keyboard that sends no key names: read the character it inserted
					const at = message.caret ?? message.text.length
					const char = message.text.slice(Math.max(0, at - 1), at)
					const lower = char.toLowerCase()
					if (kind === "time" && hour12 && (lower === "a" || lower === "p")) {
						return edited({ ...draft, period: lower === "a" ? 0 : 1 }, "")
					}
					if (!/^\d$/u.test(char) || message.segment === "period") {
						return $.evolve({ buffer: m.buffer })
					}
					const typed = type(draft, message.segment, m.buffer, char, { hour12 })
					return edited(typed.draft, typed.buffer, {
						moveTo: typed.advance ? neighbour(message.segment, 1) : null,
					})
				}
				case "PastedText": {
					if (locked) {
						return m
					}
					const text = message.text.trim()
					if (text === "") {
						return m
					}
					const parsed =
						kind === "date"
							? parseDate(text, { locale: p.locale, today: p.today })
							: parseTime(text)
					if (parsed === null) {
						const shown = text.length > 24 ? `${text.slice(0, 24)}…` : text
						// a real month with a day it doesn't have: say so, rather than "can't read"
						const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/u.exec(text)
						const month = iso === null ? 0 : Number(iso[2])
						const problem =
							kind === "date" && iso !== null && month >= 1 && month <= 12
								? `${monthNames(p.locale)[month - 1]} ${Number(iso[1])} has ${daysInMonth(Number(iso[1]), month)} days.`
								: `“${shown}” isn't a ${kind} this field can read.`
						if (p.reportIncomplete === true) {
							return incomplete(draftOf(kind, null, hour12), problem).evolve({ edited: true })
						}
						return $.evolve({
							problem,
							base: p.value,
							draft: m.draft ?? draftOf(kind, p.value, hour12),
						})
					}
					return edited(draftOf(kind, parsed, hour12), "", { announce: true })
				}
				case "ClickedSpace": {
					if (p.disabled === true) {
						return m
					}
					const target = kinds.find((k) => draft[k] === null) ?? kinds.at(-1)
					return target === undefined ? m : $.run(focusSegment(target))
				}
				case "ClickedClear": {
					if (locked) {
						return m
					}
					const first = kinds[0]
					const cleared = $.evolve({
						draft: null,
						base: null,
						buffer: "",
						problem: null,
						edited: true,
					})
					const step = first === undefined ? cleared : cleared.run(focusSegment(first))
					return alreadyClear ? step : step.emit(SegmentFieldEvents.Committed({ value: null }))
				}
			}
		},
		view: (h, model) => {
			const p = h.props
			const hour12 = hour12Of(kind, p)
			const segments = segmentsOf(kind, p.locale, hour12)
			const kinds = editable(segments)
			const draft = currentDraft(kind, model, p)
			const periods = dayPeriods(p.locale)
			const id = idOf(p)
			const labelId = `${id}-label`
			const descriptionId = p.description === undefined ? undefined : `${id}-description`
			// the field's own problem, while it's about the value on screen
			const shown =
				p.error ?? (model.problem !== null && model.base === p.value ? model.problem : null)
			const messageId = `${id}-message`
			const invalid = shown !== null && shown !== undefined
			const disabled = p.disabled === true
			const readOnly = p.readOnly === true
			const describedBy =
				[descriptionId, invalid ? messageId : undefined].filter(Boolean).join(" ") || undefined
			const empty = filled(kinds, draft) === 0 && model.buffer === ""
			const valueText = (k: SegmentKind) => {
				const v = draft[k]
				if (v === null) {
					return "Empty"
				}
				if (k === "month") {
					return `${v} – ${monthNames(p.locale)[v - 1]}`
				}
				if (k === "period") {
					return periods[v] ?? ""
				}
				return String(v)
			}
			const segment = (k: SegmentKind, index: number) => {
				const { min, max } = bounds(k, draft, hour12)
				const text =
					model.focused === k
						? display(k, draft, model.buffer, periods)
						: display(k, draft, "", periods)
				return h.input
					.key(k)
					.ref(SegmentRef.at(k))
					.attrs({
						id: index === 0 ? `${id}-first` : `${id}-${k}`,
						type: "text",
						role: "spinbutton",
						inputmode: k === "period" ? "text" : "numeric",
						enterkeyhint: "next",
						autocomplete: "off",
						autocorrect: "off",
						spellcheck: "false",
						placeholder: placeholder(k, p.locale),
						"aria-label": segmentLabel(k),
						"aria-valuemin": String(min),
						"aria-valuemax": String(max),
						"aria-valuenow": draft[k] === null ? undefined : String(draft[k]),
						"aria-valuetext": valueText(k),
						"aria-invalid": invalid ? "true" : undefined,
						"aria-describedby": describedBy,
						"aria-required": p.required === true ? "true" : undefined,
						"data-segment": k,
						...sx(styles.segment, widthOfSegment(k), invalid && styles.segmentFocusedInvalid),
					})
					.disabled(disabled)
					.attr("readonly", readOnly ? "" : undefined)
					.value(text)
					.on("focus", SegmentFieldMessage.FocusedSegment({ segment: k }))
					.on(
						"keydown",
						({ key, shift, ctrl, meta, alt, composing }) => {
							if (composing || ctrl || meta) {
								return undefined
							}
							if (alt) {
								return key === "ArrowDown"
									? SegmentFieldMessage.PressedKey({ segment: k, key: "AltArrowDown", shift })
									: undefined
							}
							if (key === "Escape" && model.draft === null) {
								return undefined
							}
							return key.length === 1 ||
								key.startsWith("Arrow") ||
								(key === "Enter" && kind === "date" && model.buffer !== "") ||
								["Backspace", "Delete", "Home", "End", "PageUp", "PageDown", "Escape"].includes(key)
								? SegmentFieldMessage.PressedKey({ segment: k, key, shift })
								: undefined
						},
						{ preventDefault: true },
					)
					.on("input", ({ value, selectionStart, inputType }) =>
						SegmentFieldMessage.TypedOnScreenKeyboard({
							segment: k,
							text: value,
							caret: selectionStart,
							deleted: inputType.startsWith("delete"),
						}),
					)
					.on("paste", ({ text: pasted }) => SegmentFieldMessage.PastedText({ text: pasted }), {
						preventDefault: true,
					})
			}
			let index = 0
			return h.div
				.attrs({ "data-invalid": invalid ? "" : undefined, ...sx(styles.field) })
				.children(
					h.label
						.attrs({
							id: labelId,
							for: `${id}-first`,
							...sx(styles.label, p.hideLabel === true && styles.hidden),
						})
						.children(p.label),
					h.div
						.attrs({
							role: "group",
							"aria-labelledby": labelId,
							"aria-describedby": describedBy,
							"aria-disabled": disabled ? "true" : undefined,
							"data-field-control": id,
							...sx(
								styles.control,
								(readOnly || disabled) && styles.controlQuiet,
								disabled && styles.controlDisabled,
								invalid && styles.controlInvalid,
							),
						})
						.on("focusout", ({ within }) => (within ? undefined : SegmentFieldMessage.LeftField()))
						.children(
							// numbers read left to right even on a right-to-left page
							h.div.attrs({ dir: "ltr", ...sx(styles.segments) }).children(
								segments.map((s, i) =>
									s.kind === "literal"
										? h.span
												.key(`lit-${i}`)
												.attrs({ "aria-hidden": "true", ...sx(styles.literal) })
												.children(s.text)
										: segment(s.kind, index++),
								),
							),
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.spacer) })
								.on("click", SegmentFieldMessage.ClickedSpace()),
							p.clearable !== false &&
								!disabled &&
								!readOnly &&
								h.button
									.attrs({
										type: "button",
										tabindex: "-1",
										"aria-label": `Clear ${p.label.toLowerCase()}`,
										title: "Clear",
										...sx(styles.clear, empty && styles.clearHidden),
									})
									.on("click", SegmentFieldMessage.ClickedClear())
									.children(
										h.svg
											.attrs({
												width: "14",
												height: "14",
												viewBox: "0 0 16 16",
												fill: "none",
												stroke: "currentColor",
												"stroke-width": "1.6",
												"stroke-linecap": "round",
												"aria-hidden": "true",
											})
											.children(h.path.attrs({ d: "M4 4l8 8M12 4l-8 8" })),
									),
							h.div.attrs(sx(styles.end)).children(h.slots.end),
						),
					p.description === undefined
						? null
						: h.p.attrs({ id: descriptionId, ...sx(styles.description) }).children(p.description),
					h.p
						.attrs({
							id: messageId,
							"aria-live": "polite",
							...sx(invalid ? styles.message : styles.hidden),
						})
						.children(invalid ? shown : ""),
					p.name === undefined
						? null
						: h.input
								.attrs({
									type: "hidden",
									name: p.name,
									value: kind === "date" || kind === "time" ? (p.value ?? "") : "",
								})
								.disabled(disabled),
				)
		},
	})
