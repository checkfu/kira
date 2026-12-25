import { CodePrompt } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ForkCode } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

/** What the action under a turn is called, and the dialog it opens. */
export const FORK_FROM_HERE = "Fork from here"
const EDIT_AND_GO_ON = "Edit and go on from here"

const ForkMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String },
	Submitted: {},
	Canceled: {},
	Made: { id: Schema.String },
	NotMade: { reason: Schema.String },
})

export const ForkEvents = UiSchema.TaggedEnum({
	Closed: {},
	/** the new session was made: its page is next */
	Forked: { id: Schema.String },
})

/** Where the dialog is: being written (with why the last try did not go), or on its way. */
const Step = UiSchema.TaggedEnum({
	Writing: { refused: Schema.NullOr(Schema.String) },
	Making: {},
})

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

/**
 * Trying another way from the end of one turn: what to do from there, then a new session that has the
 * conversation and the files as they were. The first session is left as it is.
 */
export const ForkDialog = Html.component({
	name: "CodeFork",
	props: Schema.Struct({
		session: Schema.String,
		at: Schema.Int,
		/** the message being changed, which is sent in the new session in its place; null for a new one */
		edits: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({ draft: Schema.String, step: Step }),
	message: ForkMessage,
	events: ForkEvents,
}).make({
	init: ($) => ({ draft: $.props.edits ?? "", step: Step.Writing({ refused: null }) }),
	update: ($, message) =>
		ForkMessage.match(message, {
			Typed: ({ value }) => $.evolve({ draft: value }),
			Submitted: () =>
				$.model.step._tag === "Making" || !Schema.is(CodePrompt)($.model.draft.trim())
					? $.model
					: $.evolve({ step: Step.Making() }).run(
							ForkCode.make({
								from: $.props.session,
								at: $.props.at,
								prompt: $.model.draft,
							}).pipe(
								Command.match({
									onSuccess: ({ id }) => ForkMessage.Made({ id }),
									onFailure: (reason) => ForkMessage.NotMade({ reason }),
								}),
							),
						),
			Canceled: () => $.emit(ForkEvents.Closed()),
			Made: ({ id }) => $.emit(ForkEvents.Forked({ id })),
			NotMade: ({ reason }) => $.evolve({ step: Step.Writing({ refused: reason }) }),
		}),
	view: (h, model) => {
		const making = model.step._tag === "Making"
		return Dialog(h, {
			key: "fork",
			open: true,
			size: "sm",
			title: h.props.edits === null ? FORK_FROM_HERE : EDIT_AND_GO_ON,
			onOpenChange: (open) => (open ? undefined : ForkMessage.Canceled()),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.body)).children(
					h.p
						.attrs(sx(styles.note))
						.children(
							h.props.edits === null
								? "A new session begins from the end of this turn, with the conversation and the files as they were then. This one stays as it is."
								: "A new session begins from just before this message, with the conversation and the files as they were then, and is sent it as you change it. This one stays as it is.",
						),
					FormField(
						h,
						{
							id: "fork-prompt",
							label: h.props.edits === null ? "What to do from here" : "Your message",
						},
						(attrs) =>
							Textarea(h)
								.attrs({ ...attrs, rows: "4" })
								.value(model.draft)
								.on("input", ({ value }) => ForkMessage.Typed({ value })),
					),
					model.step._tag === "Writing" &&
						model.step.refused !== null &&
						InlineNotice(h, { tone: "danger", text: model.step.refused }),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", ForkMessage.Canceled())
					.children("Cancel"),
				Button(h, { size: "sm" })
					.disabled(making || model.draft.trim() === "")
					.on("click", ForkMessage.Submitted())
					.children(
						making
							? "Starting…"
							: h.props.edits === null
								? "Start the fork"
								: "Send in a new session",
					),
			],
		})
	},
})
