import { GROUP_INSTRUCTIONS_MOST, GroupAnswers } from "@kira/board/BotGroups"
import type { GroupView } from "@kira/board/BotGroups"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { space } from "../ui/uicontext/components/tokens.stylex.ts"
import { EditGroup, GroupOf } from "./GroupCalls.ts"
import { SaveFile } from "./SaveFile.ts"

// Who answers in a conversation of several bots, and what its person asks of all of them there.

const styles = stylex.create({
	fields: { display: "flex", flexDirection: "column", gap: space.lg },
})

/** Who answers, in the words a person picks it by. */
export const answersWords = (answers: GroupAnswers, lead: string | undefined): string => {
	switch (answers) {
		case "lead":
			return `${lead ?? "The first bot"}, the lead, answers`
		case "everyone":
			return "Every bot answers, in turn"
		case "mentions":
			return "Nobody answers"
		case "automatic":
			return "kira picks who answers"
	}
}

const NOTES: Record<GroupAnswers, string> = {
	lead: "A bot you name with @ always answers, and @everyone asks all of them.",
	everyone:
		"Each bot reads what the ones before it said, then answers. Every message costs a turn of each bot.",
	mentions:
		"A message that names no bot is kept here, and no bot is told of it until you send it to one.",
	automatic:
		"kira asks a small model which bot fits, by its name and purpose. That can take up to 5 seconds and costs a little for each message. When it is unsure, the lead answers.",
}

const SettingsMessage = UiSchema.TaggedEnum({
	Opened: { open: Schema.Boolean },
	ChoseAnswers: { answers: GroupAnswers },
	Typed: { text: Schema.String },
	ClickedSave: {},
	Saved: {},
	Failed: { error: Schema.String },
})

const SettingsEvents = UiSchema.TaggedEnum({ RequestedOpen: { open: Schema.Boolean } })

export const GroupSettings = Html.component({
	name: "GroupSettings",
	props: Schema.Struct({
		group: Schema.String,
		open: Schema.Boolean,
		/** a phone: the menu opens it, and no button of its own is drawn */
		narrow: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** what is chosen and typed, until it is saved; null: as the group has it */
		answers: Schema.NullOr(GroupAnswers),
		instructions: Schema.NullOr(Schema.String),
		asked: Asked,
	}),
	message: SettingsMessage,
	events: SettingsEvents,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: { group: { query: GroupOf, args: ({ props }) => ({ id: props.group }) } },
}).make({
	init: () => ({ answers: null, instructions: null, asked: IDLE }),
	update: ($, message) =>
		SettingsMessage.match(message, {
			Opened: ({ open }) =>
				$.set({ answers: null, instructions: null, asked: IDLE }).emit(
					SettingsEvents.RequestedOpen({ open }),
				),
			ChoseAnswers: ({ answers }) => $.evolve({ answers }),
			Typed: ({ text }) => $.evolve({ instructions: text }),
			ClickedSave: () => {
				const group = Option.getOrUndefined(AsyncResult.value($.queries.group))
				if (group === undefined || isBusy($.model.asked)) {
					return $.model
				}
				const answers = $.model.answers ?? group.answers
				const instructions = ($.model.instructions ?? group.instructions).trim()
				return $.evolve({ asked: BUSY }).run(
					EditGroup.make({
						id: $.props.group,
						changes: [
							{ field: "answers" as const, was: group.answers, to: answers },
							{ field: "instructions" as const, was: group.instructions, to: instructions },
						].filter((change) => change.was !== change.to),
					}).pipe(
						Command.match({
							onSuccess: () => SettingsMessage.Saved(),
							onFailure: (error: string) => SettingsMessage.Failed({ error }),
						}),
					),
				)
			},
			Saved: () =>
				$.set({ answers: null, instructions: null, asked: IDLE }).emit(
					SettingsEvents.RequestedOpen({ open: false }),
				),
			Failed: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const group = Option.getOrUndefined(AsyncResult.value(h.queries.group))
		if (group === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const answers = model.answers ?? group.answers
		const lead = group.members.find((member) => member.bot === group.lead)?.name
		const failed = failureOf(model.asked)
		return Dialog(h, {
			key: "group-settings",
			open: h.props.open,
			onOpenChange: (open) => SettingsMessage.Opened({ open }),
			title: "How this conversation works",
			trigger: h.props.narrow
				? undefined
				: (parts) =>
						parts.trigger(Button(h, { size: "sm", emphasis: "ghost" })).children("Settings"),
			children: DialogBody(h, [
				h.div.attrs(sx(styles.fields)).children(
					FormField(
						h,
						{ id: "group-answers", label: "When you name no bot", hint: NOTES[answers] },
						(attrs) =>
							Select(h)
								.attrs(attrs)
								.value(answers)
								.on("change", ({ value }) =>
									SettingsMessage.ChoseAnswers({
										answers: GroupAnswers.literals.find((each) => each === value) ?? "lead",
									}),
								)
								.children(
									GroupAnswers.literals.map((each) =>
										h.option.key(each).attrs({ value: each }).children(answersWords(each, lead)),
									),
								),
					),
					FormField(
						h,
						{
							id: "group-instructions",
							label: "Instructions for this conversation",
							hint: "Every bot here is told this beside its own instructions. A change reaches a bot with your next message to it.",
						},
						(attrs) =>
							Textarea(h)
								.attrs({ ...attrs, maxLength: String(GROUP_INSTRUCTIONS_MOST), rows: "5" })
								.value(model.instructions ?? group.instructions)
								.on("input", ({ value }) => SettingsMessage.Typed({ text: value })),
					),
					SaveFile(h, {
						key: "file",
						props: { of: { _tag: "Group", id: h.props.group }, name: group.title },
					}),
				),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			]),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.key("cancel")
					.on("click", SettingsMessage.Opened({ open: false }))
					.children("Cancel"),
				Button(h, { size: "sm" })
					.key("save")
					.disabled(isBusy(model.asked))
					.on("click", SettingsMessage.ClickedSave())
					.children("Save"),
			],
		})
	},
})
