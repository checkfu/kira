import { Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { EMAIL_FIELDS, labelledValues, markAt, pullName } from "./domain/EmailParser.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// A sample email to mark values in, on any host: a person selects a value (or taps a labelled
// line), names it, and asks to mark it; the app keeps the mark and pulls that field out of every
// email like it (domain/EmailParser.ts). The browser's view is SampleEmail.ts, the phone's
// native/SampleEmail.ts.

export const SampleEmailPart = /* @__PURE__ */ Schema.Literals(["subject", "body"])
export type SampleEmailPart = typeof SampleEmailPart.Type

export const SampleEmailProps = /* @__PURE__ */ Schema.Struct({
	from: Schema.String,
	subject: Schema.String,
	body: Schema.String,
	/** fields already marked, by label and the value they read here */
	marked: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
	/** shows the email without marking */
	disabled: Schema.optional(Schema.Boolean),
})
export type SampleEmailProps = typeof SampleEmailProps.Type

export const SampleEmailModel = /* @__PURE__ */ Schema.Struct({
	name: Schema.String,
	/** the person typed the name; a selection on a labelled line names it until then */
	named: Schema.Boolean,
	/** the selection to mark */
	part: Schema.NullOr(SampleEmailPart),
	start: Schema.Number,
	end: Schema.Number,
	/** a line opened to mark (phones): where it sits */
	line: Schema.NullOr(
		Schema.Struct({ part: SampleEmailPart, start: Schema.Number, end: Schema.Number }),
	),
	/** the open line's value as typed */
	value: Schema.String,
	problem: Schema.NullOr(
		Schema.Struct({
			key: Schema.Literals(["selectFirst", "nameIt", "everyEmail", "taken", "repeats", "fromLine"]),
			name: Schema.String,
		}),
	),
})
export type SampleEmailModel = typeof SampleEmailModel.Type

export const SampleEmailMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	TypedName: { value: Schema.String },
	/** the selection moved in the subject or the body */
	Selected: { part: SampleEmailPart, start: Schema.Number, end: Schema.Number },
	ClickedMark: {},
	/** mark a labelled line's value under its label */
	ClickedLabelled: { part: SampleEmailPart, start: Schema.Number },
	/** open a line to mark part of it (phones) */
	PressedLine: { part: SampleEmailPart, start: Schema.Number, end: Schema.Number },
	/** the value typed for the open line: what of it to mark */
	TypedValue: { value: Schema.String },
	ClosedLine: {},
})
export type SampleEmailMessage = typeof SampleEmailMessage.Type

export const SampleEmailEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** mark `value`, found from `start` to `end` of the part, as the field `label` */
	RequestedMark: {
		label: Schema.String,
		part: SampleEmailPart,
		start: Schema.Number,
		end: Schema.Number,
		value: Schema.String,
	},
})

export const textOf = (p: Pick<SampleEmailProps, "subject" | "body">, part: SampleEmailPart) =>
	(part === "subject" ? p.subject : p.body).replaceAll("\r\n", "\n")

/** The selection's text, trimmed; "" when nothing is selected. */
export const selectedOf = (
	p: SampleEmailProps,
	m: Pick<SampleEmailModel, "part" | "start" | "end">,
) => (m.part === null ? "" : textOf(p, m.part).slice(m.start, m.end).trim())

/** "Label: value" lines to mark at a tap, each saying whether a field reads it already. */
export const labelledOf = (p: SampleEmailProps) =>
	(["subject", "body"] as const).flatMap((part) =>
		labelledValues(textOf(p, part)).map((v) => ({
			...v,
			part,
			marked: p.marked.some((m) => m.value === v.value || pullName(m.label) === pullName(v.label)),
		})),
	)

/** The lines of a part with where each starts, blank ones left out. */
export const linesOf = (p: SampleEmailProps, part: SampleEmailPart) => {
	const text = textOf(p, part)
	let at = 0
	return text.split("\n").flatMap((line) => {
		const start = at
		at += line.length + 1
		return line.trim() === "" ? [] : [{ text: line, start, end: start + line.length }]
	})
}

export type MarkProblem = NonNullable<SampleEmailModel["problem"]>

/** Why marking can't happen as asked, or undefined; a view words it (`sampleEmail.<key>`). */
export const markProblem = (
	p: SampleEmailProps,
	label: string,
	part: SampleEmailPart | null,
	start: number,
	end: number,
): MarkProblem | undefined => {
	const name = pullName(label)
	if (part === null || textOf(p, part).slice(start, end).trim() === "") {
		return { key: "selectFirst", name }
	}
	if (name === "") {
		return { key: "nameIt", name }
	}
	if ((EMAIL_FIELDS as ReadonlyArray<string>).includes(name)) {
		return { key: "everyEmail", name }
	}
	if (p.marked.some((m) => pullName(m.label) === name)) {
		return { key: "taken", name: label.trim() }
	}
	if (markAt(textOf(p, part), start, end) === null) {
		return { key: "repeats", name }
	}
	return undefined
}

/** The label a selection inside a labelled line suggests, or undefined. */
const labelAt = (p: SampleEmailProps, part: SampleEmailPart, start: number, end: number) =>
	labelledValues(textOf(p, part)).find((v) => start >= v.start && end <= v.end)?.label

const SampleEmailDefinition = /* @__PURE__ */ Component.define({
	name: "SampleEmail",
	props: SampleEmailProps,
	model: SampleEmailModel,
	message: SampleEmailMessage,
	events: SampleEmailEvents,
	reads: { locale: localeSource, theme: themeSource },
})

const cleared = {
	name: "",
	named: false,
	part: null,
	start: 0,
	end: 0,
	line: null,
	value: "",
	problem: null,
} as const

export const SampleEmailLogic = /* @__PURE__ */ SampleEmailDefinition.logic({
	init: () => cleared,
	update: ($, message) => {
		const p = $.props
		const mark = (label: string, part: SampleEmailPart | null, start: number, end: number) => {
			if (p.disabled === true) {
				return $.model
			}
			const problem = markProblem(p, label, part, start, end)
			if (problem !== undefined || part === null) {
				return $.evolve({ problem: problem ?? null })
			}
			const value = textOf(p, part).slice(start, end).trim()
			return $.evolve(cleared).emit(
				SampleEmailEvents.RequestedMark({ label: label.trim(), part, start, end, value }),
			)
		}
		return SampleEmailMessage.match(message, {
			TypedName: ({ value }) =>
				$.evolve({ name: value, named: value.trim() !== "", problem: null }),
			Selected: ({ part, start, end }) => {
				if (end <= start) {
					return part === $.model.part ? $.evolve({ part: null, start: 0, end: 0 }) : $.model
				}
				const label = $.model.named ? undefined : labelAt(p, part, start, end)
				return $.evolve({
					part,
					start,
					end,
					problem: null,
					...(label === undefined ? {} : { name: label }),
				})
			},
			ClickedMark: () =>
				$.model.line !== null && $.model.end <= $.model.start && $.model.value.trim() !== ""
					? $.evolve({ problem: { key: "fromLine", name: "" } })
					: mark($.model.name, $.model.part, $.model.start, $.model.end),
			ClickedLabelled: ({ part, start }) => {
				const v = labelledValues(textOf(p, part)).find((x) => x.start === start)
				return v === undefined ? $.model : mark(v.label, part, v.start, v.end)
			},
			PressedLine: ({ part, start, end }) => {
				if (p.disabled === true) {
					return $.model
				}
				// a labelled line offers its value; another line, all of it
				const v = labelledValues(textOf(p, part)).find((x) => x.start >= start && x.end <= end)
				return $.evolve({
					line: { part, start, end },
					part,
					start: v?.start ?? start,
					end: v?.end ?? end,
					problem: null,
					value: textOf(p, part)
						.slice(v?.start ?? start, v?.end ?? end)
						.trim(),
					...($.model.named ? {} : { name: v?.label ?? "" }),
				})
			},
			TypedValue: ({ value }) => {
				const line = $.model.line
				if (line === null) {
					return $.model
				}
				const text = textOf(p, line.part).slice(line.start, line.end)
				const wanted = value.trim()
				const at = wanted === "" ? -1 : text.indexOf(wanted)
				return at < 0
					? $.evolve({ value, part: line.part, start: line.start, end: line.start, problem: null })
					: $.evolve({
							value,
							part: line.part,
							start: line.start + at,
							end: line.start + at + wanted.length,
							problem: null,
						})
			},
			ClosedLine: () => $.evolve(cleared),
		})
	},
})
