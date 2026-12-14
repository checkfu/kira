import * as stylex from "@stylexjs/stylex"
import { EVENT_FIELDS } from "@kira/board/Automations"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Form, FormCondition, FormEdit, FormKind, FormStep } from "./AutomationForm.ts"
import { ADDABLE, KIND_WORDS, ON, stepBefore, WHAT_STARTED_IT } from "./AutomationForm.ts"
import { cronWords } from "./ScheduleWords.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// An automation's draft as a form: what starts it, its steps one after the other, its bot and
// what a run may spend. Each change is a FormEdit the page applies; the page saves what it says.

const styles = stylex.create({
	builder: { display: "flex", flexDirection: "column", gap: space.lg },
	part: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		padding: 0,
		borderStyle: "none",
		minWidth: 0,
	},
	legend: { padding: 0, fontSize: font.sm, fontWeight: weight.semibold },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	grow: { flexGrow: 1, flexBasis: "10rem", inlineSize: "auto", minInlineSize: "8rem" },
	/** a control as wide as what it says, in a line of them */
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	problem: { margin: 0, fontSize: font.sm, color: color.danger },
	label: { display: "flex", flexDirection: "column", gap: space.xs, fontSize: font.sm },
	steps: { margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: space.md },
	step: {
		listStyle: "none",
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
	},
	stepHead: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	stepName: { fontSize: font.sm, fontWeight: weight.semibold },
	text: { fontFamily: "ui-monospace, monospace", fontSize: font.sm, minHeight: "4lh" },
	conditions: { margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: space.xs },
	condition: { listStyle: "none", display: "flex", flexWrap: "wrap", gap: space.sm },
})

export interface BuilderOptions<M> {
	readonly form: Form
	/** the workspace's labels: a label condition is picked by name and kept as its id */
	readonly labels: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly archived: boolean
	}>
	/** the bots it may run as, by name */
	readonly bots: ReadonlyArray<{ readonly id: string; readonly name: string }>
	/** the step a problem is at, to say it there */
	readonly problem: { readonly step: string | null; readonly why: string } | null
	readonly edit: (edit: FormEdit) => M
}

const TRIGGER_WORDS = [
	["manual", "By hand"],
	["schedule", "On a schedule"],
	["event", "When something changes in Kira"],
	["webhook", "When its webhook is called"],
	["email", "When its address gets an email"],
] as const

const ON_WORDS = {
	issue: "An issue",
	project: "A project",
	doc: "A doc",
	row: "A table row",
	message: "A message",
} as const satisfies Record<(typeof ON)[number], string>

const WHEN_WORDS = [
	["any", "is made or changes"],
	["created", "is made"],
	["changed", "changes"],
] as const

const OP_WORDS = [
	["is", "is"],
	["has", "has"],
	["hasNot", "hasn't"],
] as const

/** The fields of a type of record a condition may name: an issue's labels too. */
const fieldsOf = (on: (typeof ON)[number]): ReadonlyArray<string> => [
	...(on === "issue" ? ["labels"] : []),
	...[...(EVENT_FIELDS.get(on) ?? [])].filter((field) => field !== "id"),
]

const options = <M>(
	h: Html.H<M>,
	all: ReadonlyArray<readonly [string, string]>,
	picked: string,
): ReadonlyArray<View.Content<M>> =>
	all.map(([value, words]) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === picked ? "" : undefined })
			.children(words),
	)

const conditionValue = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	condition: FormCondition,
	at: number,
): View.Content<M> => {
	const set = (value: string) =>
		options_.edit({ _tag: "SetCondition", index: at, field: "value", value })
	if (condition.field === "labels" && condition.op !== "is") {
		const picked = String(condition.value ?? "")
		const known = options_.labels.filter((label) => !label.archived || label.id === picked)
		return Select(h, { style: styles.fit })
			.attrs({ "aria-label": `Label for condition ${at + 1}` })
			.on("change", ({ value }) => set(value))
			.children(
				h.option
					.key("")
					.attrs({ value: "", selected: picked === "" ? "" : undefined })
					.children("Pick a label"),
				options(
					h,
					known.map((label) => [label.id, label.name] as const),
					picked,
				),
			)
	}
	if (typeof condition.value === "boolean") {
		return Select(h, { style: styles.fit })
			.attrs({ "aria-label": `Value for condition ${at + 1}` })
			.on("change", ({ value }) => set(value))
			.children(
				options(
					h,
					[
						["yes", "yes"],
						["no", "no"],
					],
					condition.value ? "yes" : "no",
				),
			)
	}
	return Input(h, { style: styles.grow })
		.attrs({
			"aria-label": `Value for condition ${at + 1}`,
			placeholder: "empty",
			value: condition.value === null ? "" : String(condition.value),
		})
		.on("input", ({ value }) => set(value))
}

const triggerPart = <M>(h: Html.H<M>, options_: BuilderOptions<M>): View.Content<M> => {
	const { trigger } = options_.form
	const set = (field: Extract<FormEdit, { _tag: "SetTrigger" }>["field"], value: string) =>
		options_.edit({ _tag: "SetTrigger", field, value })
	return h.fieldset.attrs(sx(styles.part)).children(
		h.legend.attrs(sx(styles.legend)).children("Starts"),
		h.div.attrs(sx(styles.row)).children(
			Select(h, { style: styles.fit })
				.attrs({ "aria-label": "What starts it" })
				.on("change", ({ value }) => set("kind", value))
				.children(options(h, TRIGGER_WORDS, trigger.kind)),
			trigger.kind === "event" && [
				Select(h, { style: styles.fit })
					.attrs({ "aria-label": "Which records" })
					.on("change", ({ value }) => set("on", value))
					.children(
						options(
							h,
							ON.map((on) => [on, ON_WORDS[on]] as const),
							trigger.on,
						),
					),
				Select(h, { style: styles.fit })
					.attrs({ "aria-label": "Which change" })
					.on("change", ({ value }) => set("when", value))
					.children(options(h, WHEN_WORDS, trigger.when)),
				trigger.when === "changed" &&
					Select(h, { style: styles.fit })
						.attrs({ "aria-label": "Which field changes" })
						.on("change", ({ value }) => set("whenField", value))
						.children(
							options(
								h,
								[
									["", "in any field"],
									...fieldsOf(trigger.on).map((field) => [field, `its ${field}`] as const),
								],
								trigger.whenField,
							),
						),
			],
		),
		trigger.kind === "schedule" &&
			h.div.attrs(sx(styles.row)).children(
				h.label.attrs(sx(styles.label, styles.grow)).children(
					"When, as a cron line",
					Input(h)
						.attrs({ value: trigger.cron, spellcheck: "false" })
						.on("input", ({ value }) => set("cron", value)),
				),
				h.label.attrs(sx(styles.label, styles.grow)).children(
					"Time zone",
					Input(h)
						.attrs({ value: trigger.timezone, spellcheck: "false" })
						.on("input", ({ value }) => set("timezone", value)),
				),
				h.p.attrs(sx(styles.note)).children(`Runs ${cronWords(trigger.cron)}.`),
			),
		trigger.kind === "event" &&
			trigger.conditions.length > 0 &&
			h.p.attrs(sx(styles.note)).children("Only if, after the change:"),
		trigger.kind === "event" &&
			trigger.conditions.length > 0 &&
			h.ul.attrs({ "aria-label": "Only if", ...sx(styles.conditions) }).children(
				trigger.conditions.map((condition, at) =>
					h.li
						.key(String(at))
						.attrs(sx(styles.condition))
						.children(
							Select(h, { style: styles.fit })
								.attrs({ "aria-label": `Field for condition ${at + 1}` })
								.on("change", ({ value }) =>
									options_.edit({ _tag: "SetCondition", index: at, field: "field", value }),
								)
								.children(
									options(
										h,
										[
											...(fieldsOf(trigger.on).includes(condition.field)
												? []
												: [
														[
															condition.field,
															condition.field === "" ? "Pick a field" : condition.field,
														] as const,
													]),
											...fieldsOf(trigger.on).map((field) => [field, `its ${field}`] as const),
										],
										condition.field,
									),
								),
							Select(h, { style: styles.fit })
								.attrs({ "aria-label": `How condition ${at + 1} compares` })
								.on("change", ({ value }) =>
									options_.edit({ _tag: "SetCondition", index: at, field: "op", value }),
								)
								.children(options(h, OP_WORDS, condition.op)),
							conditionValue(h, options_, condition, at),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Remove condition ${at + 1}` })
								.on("click", options_.edit({ _tag: "RemoveCondition", index: at }))
								.children("Remove"),
						),
				),
			),
		trigger.kind === "event" &&
			h.div.attrs(sx(styles.row)).children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", options_.edit({ _tag: "AddCondition" }))
					.children(trigger.conditions.length === 0 ? "Only if…" : "And only if…"),
			),
		trigger.kind === "webhook" &&
			h.p.attrs(sx(styles.note)).children("Its address is made once it's turned on."),
	)
}

/** A step's text, with what it can be filled in from at run time put at its end by a press. */
const stepText = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	field: "prompt" | "url" | "body" | "script" | "result",
	label: string,
	multiline: boolean,
): View.Content<M> => {
	const before = stepBefore(options_.form, at)
	const set = (value: string) => options_.edit({ _tag: "SetStep", index: at, field, value })
	return h.div.attrs(sx(styles.label)).children(
		h.label.attrs({ for: `step-${step.id}-${field}` }).children(label),
		multiline
			? Textarea(h)
					.attrs({
						id: `step-${step.id}-${field}`,
						spellcheck: field === "prompt" ? "true" : "false",
						...sx(styles.text),
					})
					.value(step[field])
					.on("input", ({ value }) => set(value))
			: Input(h)
					.attrs({ id: `step-${step.id}-${field}`, value: step[field], spellcheck: "false" })
					.on("input", ({ value }) => set(value)),
		field !== "script" &&
			h.div.attrs(sx(styles.row)).children(
				before !== null &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ "aria-label": `Put what the step before gave in ${step.id}'s ${field}` })
						.on("click", options_.edit({ _tag: "AppendToStep", index: at, field, text: before }))
						.children("+ What the step before gave"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-label": `Put what started it in ${step.id}'s ${field}` })
					.on(
						"click",
						options_.edit({ _tag: "AppendToStep", index: at, field, text: WHAT_STARTED_IT }),
					)
					.children("+ What started it"),
			),
	)
}

const stepFields = <M>(h: Html.H<M>, options_: BuilderOptions<M>, step: FormStep, at: number) => {
	const set = (field: Extract<FormEdit, { _tag: "SetStep" }>["field"], value: string) =>
		options_.edit({ _tag: "SetStep", index: at, field, value })
	switch (step.kind) {
		case "agent":
			return stepText(h, options_, step, at, "prompt", "What its bot is asked", true)
		case "web":
			return [
				h.div.attrs(sx(styles.row)).children(
					Select(h, { style: styles.fit })
						.attrs({ "aria-label": `${step.id}'s method` })
						.on("change", ({ value }) => set("method", value))
						.children(
							options(
								h,
								(["GET", "POST", "PUT", "PATCH", "DELETE"] as const).map(
									(each) => [each, each] as const,
								),
								step.method,
							),
						),
				),
				stepText(h, options_, step, at, "url", "Address", false),
				step.method !== "GET" && stepText(h, options_, step, at, "body", "Body", true),
			]
		case "code":
			return [
				stepText(h, options_, step, at, "script", "Script, with no network", true),
				step.tools.length > 0 &&
					h.p
						.attrs(sx(styles.note))
						.children(
							`It calls ${step.tools.map((each) => `${each.connection} · ${each.tool}`).join(", ")}.`,
						),
			]
		case "tool":
			return [
				h.div.attrs(sx(styles.row)).children(
					h.label.attrs(sx(styles.label, styles.grow)).children(
						"Connected app",
						Input(h)
							.attrs({ value: step.connection, placeholder: "filled in at run time" })
							.on("input", ({ value }) => set("connection", value)),
					),
					h.label.attrs(sx(styles.label, styles.grow)).children(
						"Tool",
						Input(h)
							.attrs({ value: step.tool, placeholder: "filled in at run time" })
							.on("input", ({ value }) => set("tool", value)),
					),
				),
				h.label.attrs(sx(styles.label)).children(
					"Input, as JSON",
					Textarea(h)
						.attrs({ spellcheck: "false", ...sx(styles.text) })
						.value(step.input)
						.on("input", ({ value }) => set("input", value)),
				),
			]
		case "wait":
			return h.label.attrs(sx(styles.label)).children(
				"Seconds to wait",
				Input(h)
					.attrs({ value: step.seconds, inputmode: "numeric" })
					.on("input", ({ value }) => set("seconds", value)),
			)
		case "end":
			return stepText(h, options_, step, at, "result", "What the run answers (optional)", false)
	}
}

const stepsPart = <M>(h: Html.H<M>, options_: BuilderOptions<M>): View.Content<M> => {
	const { steps } = options_.form
	return h.fieldset.attrs(sx(styles.part)).children(
		h.legend.attrs(sx(styles.legend)).children("Steps, in order"),
		h.ol.attrs(sx(styles.steps)).children(
			steps.map((step, at) =>
				h.li
					.key(step.id)
					.attrs({ "aria-label": `Step ${at + 1}, ${step.id}`, ...sx(styles.step) })
					.children(
						h.div.attrs(sx(styles.stepHead)).children(
							h.span.attrs(sx(styles.stepName)).children(`${at + 1}. ${step.id}`),
							Select(h, { size: "sm", style: styles.fit })
								.attrs({ "aria-label": `${step.id}'s kind` })
								.on("change", ({ value }) =>
									options_.edit({ _tag: "SetStep", index: at, field: "kind", value }),
								)
								.children(
									options(
										h,
										[...new Set<FormKind>([...ADDABLE, step.kind])].map(
											(kind) => [kind, KIND_WORDS[kind]] as const,
										),
										step.kind,
									),
								),
							at > 0 &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-label": `Move ${step.id} up` })
									.on("click", options_.edit({ _tag: "MoveStep", index: at, by: -1 }))
									.children("Up"),
							at < steps.length - 1 &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-label": `Move ${step.id} down` })
									.on("click", options_.edit({ _tag: "MoveStep", index: at, by: 1 }))
									.children("Down"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Remove ${step.id}` })
								.on("click", options_.edit({ _tag: "RemoveStep", index: at }))
								.children("Remove"),
						),
						stepFields(h, options_, step, at),
						options_.problem?.step === step.id &&
							h.p.attrs({ role: "alert", ...sx(styles.problem) }).children(options_.problem.why),
					),
			),
		),
		h.div.attrs(sx(styles.row)).children(
			h.span.attrs(sx(styles.note)).children("Add"),
			ADDABLE.map((kind) =>
				Button(h, { size: "sm", emphasis: "ghost" })
					.key(kind)
					.attrs({ "aria-label": `Add a step: ${KIND_WORDS[kind]}` })
					.on("click", options_.edit({ _tag: "AddStep", kind }))
					.children(KIND_WORDS[kind]),
			),
		),
	)
}

const runsPart = <M>(h: Html.H<M>, options_: BuilderOptions<M>): View.Content<M> => {
	const { form } = options_
	const set = (field: "bot" | "budget" | "errorLimit", value: string) =>
		options_.edit({ _tag: "Set", field, value })
	const known = options_.bots.some((bot) => bot.id === form.bot)
	return h.fieldset.attrs(sx(styles.part)).children(
		h.legend.attrs(sx(styles.legend)).children("Each run"),
		h.div.attrs(sx(styles.row)).children(
			h.label.attrs(sx(styles.label, styles.grow)).children(
				"Runs as",
				Select(h, { style: styles.fit })
					.on("change", ({ value }) => set("bot", value))
					.children(
						options(
							h,
							[
								...(known ? [] : [[form.bot, form.bot === "" ? "Pick a bot" : form.bot] as const]),
								...options_.bots.map((bot) => [bot.id, bot.name] as const),
							],
							form.bot,
						),
					),
			),
			h.label.attrs(sx(styles.label, styles.grow)).children(
				"Spends at most, in dollars",
				Input(h)
					.attrs({ value: form.budget, inputmode: "decimal" })
					.on("input", ({ value }) => set("budget", value)),
			),
			h.label.attrs(sx(styles.label, styles.grow)).children(
				"Off after this many failed runs in a row",
				Input(h)
					.attrs({ value: form.errorLimit, placeholder: "3", inputmode: "numeric" })
					.on("input", ({ value }) => set("errorLimit", value)),
			),
		),
		form.budget.trim() !== "" &&
			Number(form.budget.replace(/^\$/u, "")) === 0 &&
			h.p
				.attrs(sx(styles.note))
				.children("A budget of $0 stops every run before it spends anything."),
	)
}

/** The draft as a form: its trigger, its steps, and each run's bot and budget. */
export const Builder = <M>(h: Html.H<M>, options_: BuilderOptions<M>): View.Content<M> =>
	h.div
		.attrs(sx(styles.builder))
		.children(triggerPart(h, options_), stepsPart(h, options_), runsPart(h, options_))
