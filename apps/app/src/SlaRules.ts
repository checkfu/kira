import { conditionWords } from "@kira/board/FieldWords"
import type { NameOf } from "@kira/board/FieldWords"
import { SLA_CONDITIONS_MOST, SLA_HOURS_MOST, slaSays, SlaTarget } from "@kira/board/Slas"
import type { NewSla, Sla } from "@kira/board/Slas"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { lookingOf, lookingSource } from "./Looking.ts"
import { conditionWith, newCondition } from "./AutomationConditionForm.ts"
import { ConditionsPart } from "./AutomationConditions.ts"
import { FormCondition, FormEdit, formConditions, writeCondition } from "./AutomationForm.ts"
import { nameIn, namesFrom } from "./AutomationNames.ts"
import { statusLabel } from "./Issue.ts"
import {
	actorsOf,
	BotNames,
	Bots,
	DropSla,
	KeepSla,
	People,
	peopleOf,
	Projects,
	projectsOf,
	readFailed,
	settledAs,
	SlasOf,
} from "./Kira.ts"
import { CyclesOf } from "./kira/Cycles.ts"
import { LabelsOf } from "./kira/Labels.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { listed } from "./ScheduleWords.ts"
import { failed, header, part, row } from "./settings/parts.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// How long an issue may take to reach a status, as rules a person writes: which issues, the status,
// and the time from when they are filed. An issue's page counts down to it, and automations start
// from one that is nearly late or late.

const styles = stylex.create({
	top: { marginBlockStart: space.xl },
	form: { display: "flex", flexDirection: "column", gap: space.sm, padding: space.md },
	line: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	amount: { inlineSize: "5rem" },
	acts: { display: "flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
	add: { marginBlockStart: space.md },
})

const UNITS = { hours: 1, days: 24 } as const

/** A rule as it is being written. */
const SlaForm = Schema.Struct({
	/** the rule it writes over; null for a new one */
	id: Schema.NullOr(Schema.String),
	/** empty for any project */
	project: Schema.String,
	conditions: Schema.Array(FormCondition),
	to: SlaTarget,
	amount: Schema.String,
	unit: Schema.Literals(["hours", "days"]),
})
type SlaForm = typeof SlaForm.Type

const BLANK: SlaForm = {
	id: null,
	project: "",
	conditions: [{ field: "priority", op: "is", value: "urgent" }],
	to: "in_progress",
	amount: "4",
	unit: "hours",
}

const slaForm = (sla: Sla): SlaForm => {
	const days = sla.hours % 24 === 0
	return {
		id: sla.id,
		project: sla.project ?? "",
		conditions: formConditions({ conditions: sla.conditions }),
		to: sla.to,
		amount: String(days ? sla.hours / 24 : sla.hours),
		unit: days ? "days" : "hours",
	}
}

/** The form as a rule, or why it can't be one yet. */
const slaWritten = (
	form: SlaForm,
): { readonly sla: Omit<NewSla, "id"> } | { readonly why: string } => {
	const amount = form.amount.trim() === "" ? Number.NaN : Number(form.amount)
	const hours = amount * UNITS[form.unit]
	if (!Number.isInteger(amount) || hours < 1 || hours > SLA_HOURS_MOST) {
		return { why: "Say how long as a whole number, a year at most." }
	}
	if (form.conditions.some((condition) => condition.incompleteDate === true)) {
		return { why: "Pick a complete date for the condition." }
	}
	return {
		sla: {
			project: form.project === "" ? null : form.project,
			conditions: form.conditions.map(writeCondition),
			to: form.to,
			hours,
		},
	}
}

/** How a rule reads: "Issues in Web reach In Progress within 4 hours, if its priority is Urgent". */
const slaWords = (sla: Omit<NewSla, "id">, nameBy: NameOf): string => {
	const where = sla.project === null ? "" : ` in ${nameBy("project", sla.project) ?? "a project"}`
	const asked =
		sla.conditions.length === 0
			? ""
			: `, if ${listed(sla.conditions.map((condition) => conditionWords("issue", condition, nameBy)))}`
	return `An issue${where} reaches ${slaSays(sla)}${asked}`
}

const SlaMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	ClickedEdit: { form: SlaForm },
	ClickedCancel: {},
	PickedProject: { project: Schema.String },
	PickedTarget: { to: Schema.String },
	TypedAmount: { amount: Schema.String },
	PickedUnit: { unit: Schema.String },
	AddedCondition: {},
	EditedConditions: { edit: FormEdit },
	ClickedSave: {},
	ClickedRemove: { id: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
	Saved: { reason: Schema.NullOr(Schema.String) },
	Removed: { reason: Schema.NullOr(Schema.String) },
})

/** A rule's conditions after one change of the kind the condition lines make. */
const conditionsAfter = (
	conditions: ReadonlyArray<FormCondition>,
	edit: FormEdit,
): ReadonlyArray<FormCondition> => {
	switch (edit._tag) {
		case "SetCondition":
			return conditions.map((each, at) =>
				at === edit.index ? conditionWith("issue", each, edit.field, edit.value) : each,
			)
		case "RemoveCondition":
			return conditions.filter((_, at) => at !== edit.index)
		default:
			return conditions
	}
}

const HowLong = Html.ref("SlaRules.howLong", "input")
const AddSla = Html.ref("SlaRules.add", "button")

export const SlaRules = Html.component({
	name: "SlaRules",
	model: Schema.Struct({
		/** the rule being written; null when none is */
		form: Schema.NullOr(SlaForm),
		/** the rule asked about before it goes; null when none is */
		removing: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: SlaMessage,
	reads: { looking: lookingSource },
	queries: {
		slas: { query: SlasOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		cycles: { query: CyclesOf, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ({ archived: true }) },
	},
}).make({
	init: () => ({ form: null, removing: null, error: null }),
	update: ($, message) => {
		const write = (change: Partial<SlaForm>) =>
			$.model.form === null
				? $.model
				: $.evolve({ form: { ...$.model.form, ...change }, error: null })
		// the form takes the button's place: focus goes with it, and the page scrolls to where it is
		const opened = (form: SlaForm) =>
			$.evolve({ form, error: null }).run(
				HtmlCommand.Focus.make({ ref: HowLong }).pipe(Command.asNoop),
			)
		const closed = () =>
			$.evolve({ form: null, error: null }).run(
				HtmlCommand.Focus.make({ ref: AddSla }).pipe(Command.asNoop),
			)
		return SlaMessage.match(message, {
			ClickedNew: () => opened(BLANK),
			ClickedEdit: ({ form }) => opened(form),
			ClickedCancel: closed,
			PickedProject: ({ project }) => write({ project }),
			PickedTarget: ({ to }) =>
				write({ to: SlaTarget.literals.find((each) => each === to) ?? BLANK.to }),
			TypedAmount: ({ amount }) => write({ amount }),
			PickedUnit: ({ unit }) => write({ unit: unit === "days" ? "days" : "hours" }),
			AddedCondition: () =>
				write({ conditions: [...($.model.form?.conditions ?? []), newCondition("issue")] }),
			EditedConditions: ({ edit }) =>
				write({ conditions: conditionsAfter($.model.form?.conditions ?? [], edit) }),
			ClickedSave: () => {
				if ($.model.form === null) {
					return $.model
				}
				const written = slaWritten($.model.form)
				return "why" in written
					? $.evolve({ error: written.why })
					: $.evolve({ error: null }).run(
							KeepSla.make({ id: $.model.form.id, sla: written.sla }).pipe(
								settledAs((reason) => SlaMessage.Saved({ reason })),
							),
						)
			},
			ClickedRemove: ({ id }) => $.evolve({ removing: id, error: null }),
			CanceledRemove: () => $.evolve({ removing: null }),
			ConfirmedRemove: () =>
				$.model.removing === null
					? $.model
					: $.evolve({ removing: null }).run(
							DropSla.make({ id: $.model.removing }).pipe(
								settledAs((reason) => SlaMessage.Removed({ reason })),
							),
						),
			// what was written stays when it couldn't be saved
			Saved: ({ reason }) => (reason === null ? closed() : $.evolve({ error: reason })),
			Removed: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const slas = Option.getOrUndefined(stillOpen(h.queries.slas))
		const looking = lookingOf(h)
		const projects = projectsOf(h.queries.projects)
		const names = namesFrom({
			people: peopleOf(h.queries.people),
			actors: actorsOf(h.queries.people, h.queries.bots, h.queries.named),
			projects,
			labels: Option.getOrElse(stillOpen(h.queries.labels), () => []),
			cycles: Option.getOrElse(stillOpen(h.queries.cycles), () => []),
			channels: [],
			tables: [],
		})
		const nameBy = nameIn(names)
		const editor = (form: SlaForm) =>
			h.div.attrs({ role: "group", "aria-label": "SLA", ...sx(part.card, styles.form) }).children(
				h.div.attrs(sx(styles.line)).children(
					h.span.attrs(sx(part.hint)).children("An issue"),
					Select(h, { size: "sm", style: styles.fit })
						.attrs({ "aria-label": "In which project" })
						.on("change", ({ value }) => SlaMessage.PickedProject({ project: value }))
						.children(
							h.option
								.key("")
								.attrs({ value: "", selected: form.project === "" ? "" : undefined })
								.children("in any project"),
							projects
								.filter((project) => !project.archived || project.id === form.project)
								.map((project) =>
									h.option
										.key(project.id)
										.attrs({
											value: project.id,
											selected: project.id === form.project ? "" : undefined,
										})
										.children(`in ${project.title}`),
								),
						),
					h.span.attrs(sx(part.hint)).children("reaches"),
					Select(h, { size: "sm", style: styles.fit })
						.attrs({ "aria-label": "Which status" })
						.on("change", ({ value }) => SlaMessage.PickedTarget({ to: value }))
						.children(
							SlaTarget.literals.map((status) =>
								h.option
									.key(status)
									.attrs({ value: status, selected: status === form.to ? "" : undefined })
									.children(statusLabel[status]),
							),
						),
					h.span.attrs(sx(part.hint)).children("within"),
					Input(h, { size: "sm", style: styles.amount })
						.ref(HowLong)
						.attrs({ type: "number", min: "1", step: "1", "aria-label": "How long" })
						.value(form.amount)
						.on("input", ({ value }) => SlaMessage.TypedAmount({ amount: value })),
					Select(h, { size: "sm", style: styles.fit })
						.attrs({ "aria-label": "Hours or days" })
						.on("change", ({ value }) => SlaMessage.PickedUnit({ unit: value }))
						.children(
							(["hours", "days"] as const).map((unit) =>
								h.option
									.key(unit)
									.attrs({ value: unit, selected: unit === form.unit ? "" : undefined })
									.children(unit),
							),
						),
					h.span.attrs(sx(part.hint)).children("of being filed"),
				),
				form.conditions.length > 0 && [
					h.span.attrs(sx(part.hint)).children("Only if:"),
					ConditionsPart(
						h,
						{ on: "issue", conditions: form.conditions },
						form.conditions,
						{},
						names,
						(edit) => SlaMessage.EditedConditions({ edit }),
					),
				],
				h.div.attrs(sx(styles.line)).children(
					form.conditions.length < SLA_CONDITIONS_MOST &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", SlaMessage.AddedCondition())
							.children(form.conditions.length === 0 ? "Only if…" : "And only if…"),
					Button(h, { size: "sm", tone: "primary" })
						.on("click", SlaMessage.ClickedSave())
						.children("Save SLA"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", SlaMessage.ClickedCancel())
						.children("Cancel"),
				),
			)
		const removing = slas?.find((each) => each.id === model.removing)
		return h.section.attrs(sx(styles.top)).children(
			...header(
				h,
				"SLAs",
				"How long an issue may take to reach a status, for issues filed after the rule is made. An issue shows the time it has left. An automation can start when three quarters of it has gone, and when it is late.",
			),
			readFailed(h.queries.slas)
				? NotLoaded(h, { key: "not-loaded", props: { what: "the SLAs" } })
				: slas !== undefined && [
						looking && slas.length === 0 && h.p.attrs(sx(part.hint)).children("There are none."),
						slas.length > 0 &&
							h.div.attrs(sx(part.card)).children(
								slas.map((sla) => {
									const words = slaWords(sla, nameBy)
									return row(
										h,
										words,
										null,
										!looking &&
											h.div.attrs(sx(styles.acts)).children(
												Button(h, { size: "sm", emphasis: "ghost" })
													.attrs({ "aria-label": `Edit: ${words}` })
													.on("click", SlaMessage.ClickedEdit({ form: slaForm(sla) }))
													.children("Edit"),
												Button(h, { size: "sm", emphasis: "ghost" })
													.attrs({ "aria-label": `Remove: ${words}` })
													.on("click", SlaMessage.ClickedRemove({ id: sla.id }))
													.children("Remove"),
											),
									)
								}),
							),
						model.form === null
							? !looking &&
								h.div
									.attrs(sx(styles.add))
									.children(
										Button(h, { size: "sm" })
											.ref(AddSla)
											.on("click", SlaMessage.ClickedNew())
											.children("Add an SLA"),
									)
							: editor(model.form),
					],
			failed(h, model.error),
			ConfirmDialog(h, {
				key: "remove-sla",
				open: removing !== undefined,
				title: "Remove this SLA?",
				description: `${removing === undefined ? "" : `${slaWords(removing, nameBy)}. `}Issues stop counting down by it. Added again, it covers only issues filed from then on.`,
				confirmLabel: "Remove SLA",
				onCancel: SlaMessage.CanceledRemove(),
				onConfirm: SlaMessage.ConfirmedRemove(),
			}),
		)
	},
})
