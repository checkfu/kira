import { VERSION_LABEL_MOST } from "@kira/board/Designs"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { NameVersion } from "../kira/Designs.ts"
import { failureText } from "../kira/Selectors.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"

// A label for a version of a design: the one shown, from the File menu's "Save a version", or one of
// the list's. A version with a label is kept until the label is taken off.

/** The version a label is asked for: the one shown when no mark says which. */
export const Labelling = Schema.Struct({
	mark: Schema.optional(Schema.Int),
	/** the label it has */
	was: Schema.String,
})

const Message = UiSchema.TaggedEnum({
	Typed: { label: Schema.String },
	Submitted: {},
	Closed: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})
const Events = UiSchema.TaggedEnum({ Closed: {} })

export const LabelVersion = Html.component({
	name: "LabelVersion",
	props: Schema.Struct({ id: Schema.String, version: Labelling }),
	model: Schema.Struct({
		label: Schema.String,
		saving: Schema.Boolean,
		reason: Schema.NullOr(Schema.String),
	}),
	message: Message,
	events: Events,
	restore: false,
}).make({
	init: ($) => ({ label: $.props.version.was, saving: false, reason: null }),
	update: ($, message) => {
		const { was, mark } = $.props.version
		const label = $.model.label.trim()
		return Message.match(message, {
			Typed: (typed) => $.evolve({ label: typed.label, reason: null }),
			Closed: () => $.set($.model).emit(Events.Closed()),
			Submitted: () => {
				if ($.model.saving) {
					return $.model
				}
				return label === was
					? $.set($.model).emit(Events.Closed())
					: $.evolve({ saving: true, reason: null }).run(
							NameVersion.make({ id: $.props.id, label, mark }).pipe(
								Command.match({
									onSuccess: () => Message.Settled({ reason: null }),
									onFailure: (failure) => Message.Settled({ reason: failureText(failure) }),
								}),
							),
						)
			},
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({ saving: false })
							.send(
								ToastProvider,
								showToast({
									id: "version:labelled",
									title: label === "" ? "Label taken off" : `Version saved: ${label}`,
								}),
							)
							.emit(Events.Closed())
					: $.evolve({ saving: false, reason }),
		})
	},
	view: (h, { label, saving, reason }) => {
		const { was } = h.props.version
		return Dialog(h, {
			key: "label-version",
			open: true,
			title: h.props.version.mark === undefined ? "Save a version" : "Label this version",
			size: "sm",
			onOpenChange: (open) => (open ? undefined : Message.Closed()),
			onSubmit: Message.Submitted(),
			children: DialogBody(
				h,
				FormField(
					h,
					{
						id: "version-label",
						label: "Label",
						description:
							was === ""
								? "It is kept with its label, however many changes come after."
								: "With no label it is kept only as long as other versions are.",
						...(reason === null ? {} : { error: reason }),
					},
					(attrs) =>
						Input(h, { size: "sm" })
							.attrs({
								...attrs,
								autofocus: "",
								autocomplete: "off",
								maxlength: String(VERSION_LABEL_MOST),
								placeholder: "What it is, or who it was shown to",
							})
							.disabled(saving)
							.value(label)
							.on("input", ({ value }) => Message.Typed({ label: value })),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", Message.Closed())
					.children("Cancel"),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.disabled(saving || (label.trim() === "" && was === ""))
					.children("Save"),
			],
		})
	},
})
