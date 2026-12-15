import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "../ui/uicontext/components/Button.ts"
import { linkAddress, LINK_WORDS } from "../ui/uicontext/components/canvas/ShapeLink.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// A shape's link: a small field for its address. Saving puts it on the shape, Remove takes it off,
// and only a web address, http or https, is taken. The board puts the change on the shape.

const LinkMessage = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	Submitted: {},
	Removed: {},
	Closed: {},
})

const LinkEvents = UiSchema.TaggedEnum({
	/** the address to keep, as the browser reads it */
	Saved: { address: Schema.String },
	Removed: {},
	Closed: {},
})

const styles = stylex.create({
	body: { display: "grid", gap: space.sm },
	label: { display: "grid", gap: space.xs, fontSize: font.sm, color: color.fg },
	problem: { margin: 0, fontSize: font.sm, color: color.danger },
})

export const LinkDialog = Html.component({
	name: "LinkDialog",
	props: Schema.Struct({
		/** the shape's name, for the title */
		name: Schema.String,
		/** its link now, when it has one */
		link: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({ draft: Schema.String }),
	message: LinkMessage,
	events: LinkEvents,
}).make({
	init: ($) => ({ draft: $.props.link ?? "" }),
	update: ($, message) =>
		LinkMessage.match(message, {
			Typed: ({ text }) => $.evolve({ draft: text }),
			Submitted: () => {
				const address = linkAddress($.model.draft)
				return address === null ? $.model : $.emit(LinkEvents.Saved({ address }))
			},
			Removed: () => $.emit(LinkEvents.Removed()),
			Closed: () => $.emit(LinkEvents.Closed()),
		}),
	view: (h, model) => {
		const address = linkAddress(model.draft)
		// said once something is typed, not before: an empty field is not yet wrong
		const wrong = model.draft.trim() !== "" && address === null
		return Dialog(h, {
			key: "link",
			open: true,
			onOpenChange: (open) => (open ? undefined : LinkMessage.Closed()),
			title: `Link on ${h.props.name}`,
			size: "sm",
			onSubmit: LinkMessage.Submitted(),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.body)).children(
					h.label.attrs(sx(styles.label)).children(
						"Link",
						Input(h)
							.attrs({
								placeholder: "https://",
								inputmode: "url",
								spellcheck: "false",
								autocomplete: "off",
								"aria-invalid": wrong ? "true" : undefined,
							})
							.value(model.draft)
							.on("input", ({ value }) => LinkMessage.Typed({ text: value })),
					),
					wrong && h.p.attrs({ role: "alert", ...sx(styles.problem) }).children(LINK_WORDS),
				),
			),
			footer: [
				...(h.props.link === null
					? []
					: [
							Button(h, { type: "button", emphasis: "ghost" })
								.key("remove")
								.on("click", LinkMessage.Removed())
								.children("Remove link"),
						]),
				Button(h, { type: "button" })
					.key("cancel")
					.on("click", LinkMessage.Closed())
					.children("Cancel"),
				Button(h, { type: "submit", tone: "primary" })
					.key("save")
					.disabled(address === null)
					.children("Save"),
			],
		})
	},
})

export { LinkEvents }
