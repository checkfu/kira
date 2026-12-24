import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { ComputerFontsTold, ListComputerFonts, showsComputerFonts } from "../kira/ComputerFonts.ts"
import { GoogleFonts } from "../kira/DesignFonts.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "../ui/uicontext/components/ChoicePicker.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { menuPopupStyle } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { choiceOf, fontChoices, fontName } from "./FontChoices.ts"

// A text's font: what it is drawn in, on a button that opens every font it could be, with a search
// over them. One the design has is used at once; Google's and this computer's are brought to the
// design first, which the page does.

/** What is open: nothing, the menu, or what to know before a font of this computer is shared. */
const Shown = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Open", { query: Schema.String }),
	Schema.TaggedStruct("Warned", { family: Schema.String }),
])
const SHUT: typeof Shown.Type = { _tag: "Shut" }

const FontFieldMessage = UiSchema.TaggedEnum({
	Opened: {},
	Closed: {},
	Typed: { query: Schema.String },
	Picked: { value: Schema.String },
	ToldComputer: { told: ComputerFontsTold },
	Agreed: {},
})

const FontFieldEvents = UiSchema.TaggedEnum({
	/** a font the design, or every computer, has: the stack that names it */
	Used: { stack: Schema.String },
	/** one to bring to the design, and then use */
	WantedGoogle: { family: Schema.String },
	WantedComputer: { family: Schema.String },
})

const styles = stylex.create({
	trigger: { width: "100%", justifyContent: "flex-start", fontWeight: 400 },
	// nothing is kept: what it is drawn in, as quiet as any other field's
	drawn: { color: color.muted },
	words: { margin: 0, lineHeight: 1.5 },
})

export const FontField = Html.component({
	name: "FontField",
	props: Schema.Struct({
		/** the stack the text keeps; "" when nothing is kept */
		value: Schema.String,
		/** the stack it is drawn with */
		drawn: Schema.String,
		/** the families the design carries */
		carried: Schema.Array(Schema.String),
		locked: Schema.Boolean,
		/** a missing font it picks another for, in place of a text's own font */
		replaces: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		shown: Shown,
		/** this computer's families, once told */
		computer: Schema.NullOr(Schema.Array(Schema.String)),
		/** the browser, or the person, said no to showing them */
		refused: Schema.Boolean,
	}),
	message: FontFieldMessage,
	events: FontFieldEvents,
	queries: {
		google: {
			query: GoogleFonts,
			args: ({ model }) => (model.shown._tag === "Open" ? {} : undefined),
		},
	},
	restore: false,
}).make({
	init: () => ({ shown: SHUT, computer: null, refused: false }),
	update: ($, message) =>
		FontFieldMessage.match(message, {
			Opened: () =>
				$.props.locked ? $.model : $.evolve({ shown: { _tag: "Open", query: "" }, refused: false }),
			Closed: () => $.evolve({ shown: SHUT }),
			Typed: ({ query }) => $.evolve({ shown: { _tag: "Open", query } }),
			Picked: ({ value }) => {
				const choice = choiceOf(value)
				switch (choice._tag) {
					case "Stack":
						return $.evolve({ shown: SHUT }).emit(FontFieldEvents.Used({ stack: choice.stack }))
					case "Google":
						return $.evolve({ shown: SHUT }).emit(
							FontFieldEvents.WantedGoogle({ family: choice.family }),
						)
					case "Computer":
						return $.evolve({ shown: { _tag: "Warned", family: choice.family } })
					case "AskComputer":
						return $.evolve({ refused: false }).run(
							ListComputerFonts.make({}).pipe(
								Command.map((told) => FontFieldMessage.ToldComputer({ told })),
							),
						)
				}
			},
			ToldComputer: ({ told }) =>
				ComputerFontsTold.match(told, {
					Listed: ({ families }) => $.evolve({ computer: families }),
					Refused: () => $.evolve({ refused: true }),
				}),
			Agreed: () => {
				const shown = $.model.shown
				return shown._tag === "Warned"
					? $.evolve({ shown: SHUT }).emit(FontFieldEvents.WantedComputer({ family: shown.family }))
					: $.model
			},
		}),
	view: (h, model) => {
		const { value, drawn, carried, locked, replaces } = h.props
		const { shown, computer, refused } = model
		const query = shown._tag === "Open" ? shown.query : ""
		const items =
			shown._tag === "Open"
				? fontChoices({
						query,
						now: value,
						carried,
						google: Option.getOrElse(AsyncResult.value(h.queries.google), () => []),
						computer,
						asks: !refused && showsComputerFonts(),
					})
				: []
		const name = fontName(value === "" ? drawn : value)
		return h.div.children(
			Menu(h, {
				key: "fonts",
				props: {
					open: shown._tag === "Open",
					items: [...items],
					query,
					// what matches is found here: there are far more than are drawn
					filter: null,
					autoHighlight: "always",
					side: "bottom",
					align: "start",
					sideOffset: 4,
				},
				onEmit: only({
					RequestedOpen: () => FontFieldMessage.Opened(),
					// a pick says itself what is open next
					RequestedClose: ({ reason }) =>
						reason === "item-press" ? undefined : FontFieldMessage.Closed(),
					RequestedQuery: ({ query: typed }) => FontFieldMessage.Typed({ query: typed }),
					Picked: ({ value: picked }) => FontFieldMessage.Picked({ value: picked }),
				}),
				view: (menu) =>
					h.div.children(
						menu
							.trigger({
								element: Button(h, {
									size: "sm",
									emphasis: "ghost",
									style: [replaces === undefined && styles.trigger, value === "" && styles.drawn],
								})
									.attrs({
										"aria-label":
											replaces === undefined
												? `Font: ${name === "" ? "not set" : name}`
												: `Replace ${replaces} everywhere`,
									})
									.disabled(locked),
							})
							.children(replaces === undefined ? (name === "" ? "—" : name) : "Replace…"),
						menu
							.positioner(h.div)
							.attrs(sx(menuPopupStyle.positioner))
							.children(
								menu
									.popup(h.div)
									.attrs(sx(choicePickerStyle.popup))
									.children(
										...ChoicePicker(h, menu, {
											label: "Font",
											placeholder: "Find a font…",
											items,
											none: "",
											empty: "No font by that name",
										}),
									),
							),
					),
			}),
			shown._tag === "Warned" &&
				Dialog(h, {
					key: "warned",
					open: true,
					onOpenChange: (open) => (open ? undefined : FontFieldMessage.Closed()),
					title: `Share ${shown.family} with this design?`,
					size: "sm",
					onSubmit: FontFieldMessage.Agreed(),
					children: DialogBody(
						h,
						h.p
							.attrs(sx(styles.words))
							.children(
								"A copy of the font is kept with the design, for everyone who opens it and in what is saved from it. Some fonts' licenses don't allow that: check this one's first.",
							),
					),
					footer: [
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", FontFieldMessage.Closed())
							.children("Cancel"),
						Button(h, { size: "sm", tone: "primary", type: "submit" }).children("Add the font"),
					],
				}),
		)
	},
})
