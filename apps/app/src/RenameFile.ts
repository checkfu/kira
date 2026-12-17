import { Title } from "@kira/board/Values"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditDoc, failureText } from "./kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

const RenameMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String },
	Submitted: {},
	Canceled: {},
	Renamed: {},
	NotRenamed: { reason: Schema.String },
})

export const RenameEvents = UiSchema.TaggedEnum({
	/** the dialog is done with: closed, or the name was kept */
	Closed: {},
})

/** Where the dialog is: being written (with why the last try did not go), or on its way. */
const Step = UiSchema.TaggedEnum({
	Writing: { refused: Schema.NullOr(Schema.String) },
	Making: {},
})

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md },
})

/**
 * A new name for a file of a list, asked of its row's menu. It is the same change the file's own
 * title makes: guarded by the name the list showed, so a rename made elsewhere meanwhile is not
 * written over.
 */
export const RenameFileDialog = Html.component({
	name: "RenameFile",
	props: Schema.Struct({ id: Schema.String, was: Schema.String, noun: Schema.String }),
	model: Schema.Struct({ draft: Schema.String, step: Step }),
	message: RenameMessage,
	events: RenameEvents,
}).make({
	init: ({ props }) => ({ draft: props.was, step: Step.Writing({ refused: null }) }),
	update: ($, message) =>
		RenameMessage.match(message, {
			Typed: ({ value }) => $.evolve({ draft: value }),
			Submitted: () => {
				const to = $.model.draft.trim()
				return $.model.step._tag === "Making" || !Schema.is(Title)(to)
					? $.model
					: to === $.props.was
						? $.emit(RenameEvents.Closed())
						: $.evolve({ step: Step.Making() }).run(
								EditDoc.make({ id: $.props.id, field: "title", was: $.props.was, to }).pipe(
									Command.match({
										onSuccess: () => RenameMessage.Renamed(),
										onFailure: (failure) =>
											RenameMessage.NotRenamed({ reason: failureText(failure) }),
									}),
								),
							)
			},
			Canceled: () => $.emit(RenameEvents.Closed()),
			Renamed: () => $.emit(RenameEvents.Closed()),
			NotRenamed: ({ reason }) => $.evolve({ step: Step.Writing({ refused: reason }) }),
		}),
	view: (h, model) => {
		const making = model.step._tag === "Making"
		return Dialog(h, {
			key: "rename",
			open: true,
			size: "sm",
			title: `Rename the ${h.props.noun}`,
			onOpenChange: (open) => (open ? undefined : RenameMessage.Canceled()),
			children: DialogBody(
				h,
				h.form
					.attrs(sx(styles.body))
					.on("submit", RenameMessage.Submitted())
					.children(
						FormField(h, { id: "rename-title", label: "Name" }, (attrs) =>
							Input(h)
								.attrs({ ...attrs, autofocus: "" })
								.value(model.draft)
								.on("input", ({ value }) => RenameMessage.Typed({ value })),
						),
						model.step._tag === "Writing" &&
							model.step.refused !== null &&
							InlineNotice(h, { tone: "danger", text: model.step.refused }),
					),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", RenameMessage.Canceled())
					.children("Cancel"),
				Button(h, { size: "sm" })
					.disabled(making || !Schema.is(Title)(model.draft.trim()))
					.on("click", RenameMessage.Submitted())
					.children(making ? "Renaming…" : "Rename"),
			],
		})
	},
})
