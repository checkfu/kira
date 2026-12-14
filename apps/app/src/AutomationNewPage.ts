import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { Builder } from "./AutomationBuilder.ts"
import type { Form as FormType } from "./AutomationForm.ts"
import {
	definitionOf,
	edited,
	Form,
	FormEdit,
	formOf,
	NOT_A_DEFINITION,
	readDefinition,
	STARTER,
	unwrittenWords,
} from "./AutomationForm.ts"
import { actorsOf, BotNames, Bots, CreateAutomation, failureText, nameOf, People } from "./Kira.ts"
import { LabelsOf } from "./kira/Labels.ts"
import { PlainWordsDraft, UNTITLED } from "./PlainWordsDraft.ts"
import { AppRoute, automationsHref } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// A new automation, before it is one: its name and its first draft, written in the builder or by a
// bot from plain words. Nothing is made until it is saved, or a bot is asked to draft it, so one
// opened and left is never made at all.

const styles = stylex.create({
	column: {
		paddingBlock: space.xl,
		paddingInline: space.md,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	heading: { margin: 0, fontSize: font.sm, fontWeight: weight.semibold },
	actions: { display: "flex", gap: space.sm },
	editor: { minBlockSize: 280, fontFamily: "ui-monospace, monospace", fontSize: font.sm },
})

const NewAutomationMessage = UiSchema.TaggedEnum({
	TypedTitle: { value: Schema.String },
	EditedForm: { edit: FormEdit },
	TypedDefinition: { text: Schema.String },
	ClickedAsText: {},
	ClickedAsForm: {},
	ClickedSave: {},
	Created: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	ClickedCancel: {},
	Went: {},
})

export const AutomationNewPage = Html.component({
	name: "AutomationNewPage",
	props: Schema.Struct({}),
	model: Schema.Struct({
		title: Schema.String,
		/** the draft in the builder; null until it is first changed, the starter until then */
		building: Schema.NullOr(Form),
		/** the draft as text, while it is written as text */
		editing: Schema.NullOr(Schema.String),
		asked: Asked,
	}),
	message: NewAutomationMessage,
	queries: {
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ({ archived: true }) },
	},
}).make({
	init: () => ({ title: "", building: null, editing: null, asked: IDLE }),
	update: ($, message) => {
		/** The draft as it stands: the starter, on the first bot, until it is changed. */
		const form = (): FormType => {
			if ($.model.building !== null) {
				return $.model.building
			}
			const bot = Option.getOrElse(AsyncResult.value($.queries.bots), () => [])[0]?.id ?? ""
			const shown = formOf(STARTER(bot))
			if (!("form" in shown)) {
				throw new Error(shown.why)
			}
			return shown.form
		}
		return NewAutomationMessage.match(message, {
			TypedTitle: ({ value }) => $.evolve({ title: value }),
			EditedForm: ({ edit }) => $.evolve({ building: edited(form(), edit), asked: IDLE }),
			TypedDefinition: ({ text }) => $.evolve({ editing: text }),
			ClickedAsText: () => {
				const written = definitionOf(form())
				return "definition" in written
					? $.evolve({ editing: JSON.stringify(written.definition, null, 2), asked: IDLE })
					: $.evolve({ asked: ended(unwrittenWords(written)) })
			},
			ClickedAsForm: () => {
				const read = readDefinition($.model.editing ?? "")
				if (Option.isNone(read)) {
					return $.evolve({ asked: ended(NOT_A_DEFINITION) })
				}
				const shown = formOf(read.value)
				return "form" in shown
					? $.evolve({ building: shown.form, editing: null, asked: IDLE })
					: $.evolve({ asked: ended(`The builder can't show this one. ${shown.why}`) })
			},
			ClickedSave: () => {
				if (isBusy($.model.asked)) {
					return $.model
				}
				let definition
				if ($.model.editing === null) {
					const written = definitionOf(form())
					if (!("definition" in written)) {
						return $.evolve({ asked: ended(unwrittenWords(written)) })
					}
					definition = written.definition
				} else {
					const read = readDefinition($.model.editing)
					if (Option.isNone(read)) {
						return $.evolve({ asked: ended(NOT_A_DEFINITION) })
					}
					definition = read.value
				}
				// made by its first save, with that save as its first version, in one change
				return $.evolve({ asked: BUSY }).run(
					CreateAutomation.make({
						automation: {
							title: $.model.title.trim() === "" ? UNTITLED : $.model.title.trim(),
							definition,
						},
					}).pipe(
						Command.match({
							onSuccess: (made) => NewAutomationMessage.Created({ id: made.id, error: null }),
							onFailure: (failure) =>
								NewAutomationMessage.Created({ id: null, error: failureText(failure) }),
						}),
					),
				)
			},
			Created: ({ id, error }) =>
				id === null
					? $.evolve({ asked: ended(error) })
					: $.evolve({ asked: IDLE }).run(
							Router.push(AppRoute, AppRoute.Automation({ params: { id } })).pipe(
								Command.as(NewAutomationMessage.Went()),
							),
						),
			ClickedCancel: () =>
				$.run(
					Router.push(AppRoute, AppRoute.Automations()).pipe(
						Command.as(NewAutomationMessage.Went()),
					),
				),
			Went: () => $.model,
		})
	},
	head: () => [Head.title("New automation")],
	view: (h, model) => {
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const labels = Option.getOrElse(AsyncResult.value(h.queries.labels), () => [])
		const shown =
			model.building ??
			(() => {
				const starter = formOf(STARTER(bots[0]?.id ?? ""))
				return "form" in starter ? starter.form : null
			})()
		const failed = failureOf(model.asked)
		const unwritten = shown !== null && failed !== null ? definitionOf(shown) : null
		const busy = isBusy(model.asked)
		return Page(
			h,
			{ trail: [{ label: "Automations", href: automationsHref() }, { label: "New automation" }] },
			PageColumn(
				h,
				{ width: "reading", style: styles.column },
				h.label.attrs(sx(styles.section)).children(
					h.span.attrs(sx(styles.heading)).children("Name"),
					Input(h)
						.attrs({ value: model.title, placeholder: UNTITLED })
						.on("input", ({ value }) => NewAutomationMessage.TypedTitle({ value })),
				),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				model.editing === null &&
					PlainWordsDraft(h, {
						key: "plain-words",
						props: { id: null, title: UNTITLED, was: 0 },
					}),
				model.editing === null && shown !== null
					? h.section
							.attrs({ "aria-labelledby": "automation-builder", ...sx(styles.section) })
							.children(
								h.h2
									.attrs({ id: "automation-builder", ...sx(styles.heading) })
									.children("Or write its first draft"),
								Builder(h, {
									form: shown,
									labels,
									bots: bots.map((bot) => ({ id: bot.id, name: nameOf(actors, bot.id) })),
									problem: unwritten !== null && "why" in unwritten ? unwritten : null,
									edit: (edit) => NewAutomationMessage.EditedForm({ edit }),
								}),
							)
					: h.section.attrs(sx(styles.section)).children(
							h.label
								.attrs({ for: "automation-definition", ...sx(styles.heading) })
								.children("First draft"),
							Textarea(h)
								.attrs({ id: "automation-definition", spellcheck: "false", ...sx(styles.editor) })
								.value(model.editing ?? "")
								.on("input", ({ value }) => NewAutomationMessage.TypedDefinition({ text: value })),
						),
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm" })
						.attrs({ disabled: busy ? "" : undefined })
						.on("click", NewAutomationMessage.ClickedSave())
						.children("Save draft"),
					model.editing === null
						? Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", NewAutomationMessage.ClickedAsText())
								.children("Edit as text")
						: Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", NewAutomationMessage.ClickedAsForm())
								.children("Edit in the builder"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", NewAutomationMessage.ClickedCancel())
						.children("Cancel"),
				),
			),
		)
	},
})
