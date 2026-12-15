import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "../ui/uicontext/components/ChoicePicker.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { InputGroup } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { styles as fields } from "./InspectorStyles.ts"

// The token a field's value is, or could be. A value that is a token shows as a chip with the
// token's name in place of the field, and Backspace on it puts the plain value back. Beside the
// field, and beside the chip, a button opens the tokens of the field's kind.

/** The menu's row that takes the token off. No token is named with a colon. */
const DETACH = ":detach"

/** What is open: nothing, or the menu with what is typed in it. */
const Shown = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Open", { query: Schema.String }),
])
const SHUT: typeof Shown.Type = { _tag: "Shut" }

const TokenFieldMessage = UiSchema.TaggedEnum({
	Opened: {},
	Closed: {},
	Typed: { query: Schema.String },
	Picked: { value: Schema.String },
	Detached: {},
})

export const TokenFieldEvents = UiSchema.TaggedEnum({
	/** the field's value is this token from now on */
	Used: { token: Schema.String },
	/** the field's value is what the token is, and no token */
	Freed: {},
})

const styles = stylex.create({
	whole: { display: "flex", alignItems: "center", gap: 4, flexGrow: 1, minWidth: 0 },
	alone: { flexShrink: 0 },
	framed: { flexGrow: 1, minWidth: 0 },
	chip: {
		boxSizing: "border-box",
		display: "block",
		minWidth: 0,
		maxWidth: "100%",
		height: 20,
		marginBlock: "auto",
		marginInlineEnd: "auto",
		paddingInline: 6,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: color.selected, ":hover": color.hover },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		lineHeight: "20px",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		cursor: "pointer",
	},
	positioner: { zIndex: 50 },
})

export const TokenField = Html.component({
	name: "TokenField",
	props: Schema.Struct({
		/** what the field is called: aloud, and short inside its frame ("" for none) */
		name: Schema.String,
		caption: Schema.String,
		/** the token the value is; null for a plain value, whose own field is drawn beside this */
		token: Schema.NullOr(Schema.String),
		/** the tokens it could be, each with what it comes to */
		tokens: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
		locked: Schema.Boolean,
	}),
	model: Schema.Struct({ shown: Shown }),
	message: TokenFieldMessage,
	events: TokenFieldEvents,
	restore: false,
}).make({
	init: () => ({ shown: SHUT }),
	update: ($, message) =>
		TokenFieldMessage.match(message, {
			Opened: () => ($.props.locked ? $.model : $.evolve({ shown: { _tag: "Open", query: "" } })),
			Closed: () => $.evolve({ shown: SHUT }),
			Typed: ({ query }) => $.evolve({ shown: { _tag: "Open", query } }),
			Picked: ({ value }) =>
				$.evolve({ shown: SHUT }).emit(
					value === DETACH ? TokenFieldEvents.Freed() : TokenFieldEvents.Used({ token: value }),
				),
			Detached: () =>
				$.props.locked || $.props.token === null
					? $.model
					: $.evolve({ shown: SHUT }).emit(TokenFieldEvents.Freed()),
		}),
	view: (h, { shown }) => {
		const { name, caption, token, tokens, locked } = h.props
		const query = shown._tag === "Open" ? shown.query : ""
		const typed = query.trim().toLowerCase()
		const value = tokens.find((each) => each.name === token)?.value ?? ""
		const items = [
			...(token === null || typed !== ""
				? []
				: [{ value: DETACH, label: "Detach", hint: value, checked: false }]),
			...tokens.flatMap((each) =>
				each.name.includes(typed)
					? [{ value: each.name, label: each.name, hint: each.value, checked: each.name === token }]
					: [],
			),
		]
		return h.div.attrs(sx(token === null ? styles.alone : styles.whole)).children(
			token !== null &&
				h.div.attrs(sx(styles.framed)).children(
					InputGroup(
						h,
						{
							quiet: true,
							...(caption !== "" && { start: caption }),
							style: fields.frame,
						},
						h.button
							.attrs({
								type: "button",
								"aria-label": `${name}: ${token}`,
								title: `${token} is ${value}. Backspace takes the token off.`,
								...sx(styles.chip),
							})
							.disabled(locked)
							.on("click", TokenFieldMessage.Opened())
							.on(
								"keydown",
								({ key }) =>
									key === "Backspace" || key === "Delete"
										? TokenFieldMessage.Detached()
										: undefined,
								{ preventDefault: true },
							)
							.children(token),
					),
				),
			Menu(h, {
				key: "tokens",
				props: {
					open: shown._tag === "Open",
					items,
					query,
					// what matches is found here, where Detach is no match for anything typed
					filter: null,
					autoHighlight: "always",
					side: "bottom",
					align: "end",
					sideOffset: 4,
				},
				onEmit: only({
					RequestedOpen: () => TokenFieldMessage.Opened(),
					RequestedClose: ({ reason }) =>
						reason === "item-press" ? undefined : TokenFieldMessage.Closed(),
					RequestedQuery: ({ query: next }) => TokenFieldMessage.Typed({ query: next }),
					Picked: ({ value: picked }) => TokenFieldMessage.Picked({ value: picked }),
				}),
				view: (menu) =>
					h.div.children(
						menu
							.trigger({
								element: Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
									.attrs({
										"aria-label": `Tokens for ${name.toLowerCase()}`,
										title: "Use a token",
									})
									.disabled(locked),
							})
							.children(FrameIcon(h, "tag")),
						menu
							.positioner(h.div)
							.attrs(sx(styles.positioner))
							.children(
								menu
									.popup(h.div)
									.attrs(sx(choicePickerStyle.popup))
									.children(
										...ChoicePicker(h, menu, {
											label: "Token",
											placeholder: "Find a token…",
											items,
											none: "",
											empty: "No token by that name",
										}),
									),
							),
					),
			}),
		)
	},
})
