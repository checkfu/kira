import type { Html } from "effect/ui/html"
import { Input } from "./ui/uicontext/components/FormControls.ts"

/**
 * The reason a person may give with a Deny, on the card of what an agent asks to do. Enter with a
 * reason written denies with it, as the button does; with none it does nothing, so the key never
 * answers by itself. Enter never allows.
 */
export const WhyNot = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly why: string
		/** an answer to this ask is on its way: the buttons take no press, and neither does Enter */
		readonly answering: boolean
		readonly typed: (why: string) => M
		readonly denied: M
	},
) =>
	Input(h, { size: "sm" })
		.attrs({
			type: "text",
			"aria-label": options.label,
			placeholder: "Why not (optional, sent with Deny)",
			enterkeyhint: "send",
			maxlength: "2000",
			autocomplete: "off",
		})
		.value(options.why)
		.on("input", ({ value }) => options.typed(value))
		.on("keydown", ({ key, meta, ctrl, alt, shift, composing }) =>
			key === "Enter" &&
			!(meta || ctrl || alt || shift || composing || options.answering) &&
			options.why.trim() !== ""
				? options.denied
				: undefined,
		)
