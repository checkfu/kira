import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { space } from "../ui/uicontext/components/tokens.stylex.ts"
import { PageRead, ImportWebPage, WEB_WIDTHS } from "./StyledPage.ts"

// Import from the web, in the File menu: a page's address, and how wide to lay it out. The server
// reads the page and this browser works out its layers; none of the page's scripts are run.

const styles = stylex.create({
	fields: { display: "grid", gap: space.xl },
})

const Width = Schema.Literals(["1440", "768", "390"])
const readWidth = Schema.decodeUnknownOption(Width)

const Message = UiSchema.TaggedEnum({
	Typed: { url: Schema.String },
	PickedWidth: { value: Schema.String },
	Submitted: {},
	Read: { read: PageRead },
	Failed: { reason: Schema.String },
	Closed: {},
})
const Events = UiSchema.TaggedEnum({ Closed: {}, Brought: { read: PageRead } })

/** An address as it is typed: a site's name alone is one. */
const addressTyped = (text: string): string => {
	const said = text.trim()
	return /^[a-z][a-z\d+.-]*:/iu.test(said) ? said : `https://${said}`
}

export const ImportWeb = Html.component({
	name: "ImportWeb",
	props: Schema.Struct({}),
	model: Schema.Struct({
		url: Schema.String,
		width: Width,
		reading: Schema.Boolean,
		reason: Schema.NullOr(Schema.String),
	}),
	message: Message,
	events: Events,
	restore: false,
}).make({
	init: () => ({ url: "", width: "1440" as const, reading: false, reason: null }),
	update: ($, message) =>
		Message.match(message, {
			Typed: ({ url }) => $.evolve({ url, reason: null }),
			PickedWidth: ({ value }) =>
				Option.match(readWidth(value), {
					onNone: () => $.model,
					onSome: (width) => $.evolve({ width }),
				}),
			Closed: () => $.set($.model).emit(Events.Closed()),
			Submitted: () =>
				$.model.reading || $.model.url.trim() === ""
					? $.model
					: $.evolve({ reading: true, reason: null }).run(
							ImportWebPage.make({
								url: addressTyped($.model.url),
								width: Number($.model.width),
							}).pipe(
								Command.match({
									onSuccess: (read) => Message.Read({ read }),
									onFailure: (reason) => Message.Failed({ reason }),
								}),
							),
						),
			Read: ({ read }) =>
				PageRead.match(read, {
					Unread: ({ reason }) => $.evolve({ reading: false, reason }),
					Resolved: () =>
						$.evolve({ reading: false }).emit(Events.Brought({ read })).emit(Events.Closed()),
				}),
			Failed: ({ reason }) => $.evolve({ reading: false, reason }),
		}),
	view: (h, { url, width, reading, reason }) =>
		Dialog(h, {
			key: "import-web",
			open: true,
			title: "Import from the web",
			size: "sm",
			onOpenChange: (open) => (open ? undefined : Message.Closed()),
			onSubmit: Message.Submitted(),
			children: DialogBody(h, [
				h.div.attrs(sx(styles.fields)).children(
					FormField(
						h,
						{
							id: "web-address",
							label: "Address",
							description: reading
								? "Reading the page…"
								: "A public page. It comes in as layers, as someone who isn’t signed in sees it.",
							...(reason === null ? {} : { error: reason }),
						},
						(attrs) =>
							Input(h, { size: "sm" })
								.attrs({
									...attrs,
									autofocus: "",
									autocomplete: "off",
									inputmode: "url",
									maxlength: "2000",
									placeholder: "example.com/pricing",
								})
								.value(url)
								.on("input", ({ value }) => Message.Typed({ url: value })),
					),
					SegmentedControl(h, {
						key: "width",
						label: "Width",
						size: "sm",
						fullWidth: true,
						value: width,
						options: WEB_WIDTHS.map(({ value, label }) => ({ value, label: `${label} ${value}` })),
						onChange: (value) => Message.PickedWidth({ value }),
					}),
				),
			]),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", Message.Closed())
					.children("Cancel"),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.disabled(reading || url.trim() === "")
					.children(reading ? "Importing…" : "Import"),
			],
		}),
})
