import { CodeEffort, SpendLimit } from "@kira/board/SpendLimits"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { EditProject, ProjectGet, settledAs } from "./Kira.ts"
import {
	EFFORT_NOTE,
	LIMIT_LABEL,
	LIMIT_NOTE,
	limitFrom,
	limitText,
	limitWords,
} from "./SpendWords.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { effortName } from "./ui/uicontext/components/domain/AgentDefault.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// What each new session of a project may spend and how hard its agent thinks, on the project's page.
// Two fields of the project, each saved by itself, so a change of either is a line of its history and
// is undone like any. Whoever starts a session can still say otherwise for that one. With neither set
// it is one small button.

const Writing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Writing", {
		was: Schema.Struct({ limit: Schema.NullOr(SpendLimit), effort: Schema.NullOr(CodeEffort) }),
		limit: Schema.String,
		effort: Schema.NullOr(CodeEffort),
	}),
])
const NOTHING: typeof Writing.Type = { _tag: "Nothing" }

const ProjectSpendMessage = UiSchema.TaggedEnum({
	ClickedEdit: {},
	ClickedCancel: {},
	TypedLimit: { text: Schema.String },
	PickedEffort: { value: Schema.String },
	Submitted: {},
	/** one of the two fields was saved, or was not */
	Saved: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	head: { display: "flex", alignItems: "center", gap: 8, minHeight: 32 },
	title: { margin: 0, flexGrow: 1, fontSize: font.base, fontWeight: 500, color: color.fg },
	note: { margin: 0, fontSize: font.base, color: color.muted },
	said: { margin: 0, fontSize: font.base, color: color.fg },
	form: { display: "flex", flexDirection: "column", gap: 10 },
	fields: { display: "flex", flexWrap: "wrap", gap: 16 },
	label: { display: "flex", flexDirection: "column", gap: 4, fontSize: font.sm },
	ends: { display: "flex", gap: 8 },
})

const TITLE = "What each session may spend"

/** "At most $5.00 each, high effort." */
const keptWords = (limit: number | null, effort: CodeEffort | null): string =>
	`${[
		limit === null ? "No limit" : `At most ${limitWords(limit)} each`,
		...(effort === null ? [] : [`${effortName[effort].toLowerCase()} effort`]),
	].join(", ")}.`

// the form takes the button's place and the button the form's: focus goes along
const Limit = Html.ref("ProjectSpend.limit", "input")
const Opener = Html.ref("ProjectSpend.opener", "button")

export const ProjectSpend = Html.component({
	name: "ProjectSpend",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({
		writing: Writing,
		/** how many of the two fields are being saved */
		saving: Schema.Int,
		error: Schema.NullOr(Schema.String),
	}),
	message: ProjectSpendMessage,
	queries: { detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) } },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, saving: 0 }),
}).make({
	init: () => ({ writing: NOTHING, saving: 0, error: null }),
	update: ($, message) => {
		const project = Option.getOrNull(stillOpen($.queries.detail))?.project
		const kept = { limit: project?.spend_limit ?? null, effort: project?.effort ?? null }
		const { writing } = $.model
		const saved = settledAs((reason) => ProjectSpendMessage.Saved({ reason }))
		const closed = () =>
			$.evolve({ writing: NOTHING, saving: 0, error: null }).run(
				HtmlCommand.Focus.make({ ref: Opener }).pipe(Command.asNoop),
			)
		return ProjectSpendMessage.match(message, {
			ClickedEdit: () =>
				$.evolve({
					writing: {
						_tag: "Writing",
						was: kept,
						limit: limitText(kept.limit),
						effort: kept.effort,
					},
					error: null,
				}).run(HtmlCommand.Focus.make({ ref: Limit }).pipe(Command.asNoop)),
			ClickedCancel: closed,
			TypedLimit: ({ text }) =>
				writing._tag === "Nothing"
					? $.model
					: $.evolve({ writing: { ...writing, limit: text }, error: null }),
			PickedEffort: ({ value }) =>
				writing._tag === "Nothing"
					? $.model
					: $.evolve({
							writing: { ...writing, effort: Schema.is(CodeEffort)(value) ? value : null },
						}),
			Submitted: () => {
				if (writing._tag === "Nothing" || $.model.saving > 0) {
					return $.model
				}
				const read = limitFrom(writing.limit)
				if (read._tag === "Refused") {
					return $.evolve({ error: read.why })
				}
				const limit = read._tag === "None" ? null : read.micros
				const id = $.props.project
				const changes = [
					...(limit === writing.was.limit || limit === kept.limit
						? []
						: [
								EditProject.make({
									id,
									field: "spend_limit",
									was: writing.was.limit,
									to: limit,
								}).pipe(saved),
							]),
					...(writing.effort === writing.was.effort || writing.effort === kept.effort
						? []
						: [
								EditProject.make({
									id,
									field: "effort",
									was: writing.was.effort,
									to: writing.effort,
								}).pipe(saved),
							]),
				]
				return changes.length === 0
					? closed()
					: $.evolve({ saving: changes.length, error: null }).run(...changes)
			},
			// refused, what was written stays to send again
			Saved: ({ reason }) => {
				const saving = Math.max(0, $.model.saving - 1)
				const error = $.model.error ?? reason
				return saving === 0 && error === null ? closed() : $.evolve({ saving, error })
			},
		})
	},
	view: (h, model) => {
		const detail = Option.getOrNull(stillOpen(h.queries.detail))
		if (detail === null) {
			return h.div
		}
		const { archived } = h.props
		const { writing } = model
		const limit = detail.project.spend_limit ?? null
		const effort = detail.project.effort ?? null
		const wrong =
			model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error })
		if (writing._tag === "Nothing" && limit === null && effort === null) {
			return h.div.children(
				!archived &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.ref(Opener)
						.on("click", ProjectSpendMessage.ClickedEdit())
						.children("Limit what each session may spend"),
				wrong,
			)
		}
		return h.section.attrs({ "aria-labelledby": "spend-heading", ...sx(styles.box) }).children(
			h.div
				.attrs(sx(styles.head))
				.children(
					h.h2.attrs({ id: "spend-heading", ...sx(styles.title) }).children(TITLE),
					writing._tag === "Nothing" &&
						!archived &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.ref(Opener)
							.attr("aria-label", "Edit what each session may spend")
							.on("click", ProjectSpendMessage.ClickedEdit())
							.children("Edit"),
				),
			h.p
				.attrs(sx(styles.note))
				.children(
					"For sessions on the agent service started from now on. Whoever starts one can change it for that session.",
				),
			!archived && writing._tag === "Writing"
				? h.form
						.attrs(sx(styles.form))
						.on("submit", ProjectSpendMessage.Submitted(), { preventDefault: true })
						.children(
							h.div.attrs(sx(styles.fields)).children(
								h.label.attrs(sx(styles.label)).children(
									LIMIT_LABEL,
									Input(h)
										.ref(Limit)
										.attrs({
											disabled: model.saving > 0 ? "" : undefined,
											inputmode: "decimal",
											autocomplete: "off",
											placeholder: "No limit",
										})
										.value(writing.limit)
										.on("input", ({ value }) => ProjectSpendMessage.TypedLimit({ text: value })),
								),
								h.label.attrs(sx(styles.label)).children(
									"Effort",
									Select(h)
										.attrs({ "aria-label": "Effort", disabled: model.saving > 0 ? "" : undefined })
										.on("change", ({ value }) => ProjectSpendMessage.PickedEffort({ value }))
										.children(
											(["default", ...CodeEffort.literals] as const).map((level) =>
												h.option
													.key(level)
													.attrs({
														value: level,
														...(level === (writing.effort ?? "default") ? { selected: "" } : {}),
													})
													.children(level === "default" ? "The model's own" : effortName[level]),
											),
										),
								),
							),
							h.p
								.attrs(sx(styles.note))
								.children(writing.effort === null ? LIMIT_NOTE : `${LIMIT_NOTE} ${EFFORT_NOTE}`),
							h.div.attrs(sx(styles.ends)).children(
								Button(h, { size: "sm", tone: "accent", type: "submit" })
									.disabled(model.saving > 0)
									.children("Save"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.disabled(model.saving > 0)
									.on("click", ProjectSpendMessage.ClickedCancel())
									.children("Cancel"),
							),
						)
				: h.p.attrs(sx(styles.said)).children(keptWords(limit, effort)),
			wrong,
		)
	},
})
