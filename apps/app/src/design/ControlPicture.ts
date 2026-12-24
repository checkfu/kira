import { bareOf, elementOf, wordsIn } from "@kira/board/Control"
import type { Control } from "@kira/board/Control"
import type { Html } from "effect/ui/html"

/**
 * A control as the canvas shows it: the browser's own element, filling its layer and inert. The layer
 * around it holds its styles and is what a press picks, so it is moved and sized as any other is, and
 * nothing on the canvas ever has the keys but the canvas. An empty field holds its placeholder as its
 * words, since the layer has the placeholder's look (standing).
 */
export const ControlPicture = <M>(
	h: Html.H<M>,
	control: Control,
	styles: ReadonlyMap<string, string>,
) => {
	const filled = "placeholder" in control ? { ...control, placeholder: "" } : control
	const { tag, attrs } = elementOf(
		filled._tag === "Field" && filled.value === "" ? { ...filled, type: "text" } : filled,
	)
	const words =
		control._tag === "Field" || control._tag === "Area"
			? wordsIn(control)
			: control._tag === "Range"
				? String(control.value)
				: undefined
	const all = {
		...Object.fromEntries(attrs),
		inert: "",
		tabindex: "-1",
	}
	const style = {
		...Object.fromEntries(bareOf(control, styles)),
		display: "block",
		width: "100%",
		// a height of its own would have a browser forget the words' line height
		"min-height": "100%",
		"max-height": "100%",
		"box-sizing": "border-box",
	}
	// an element takes what it holds only as it is made: a new value is a new element
	const key = JSON.stringify(control)
	switch (tag) {
		case "textarea":
			return h.textarea
				.key(key)
				.attrs(all)
				.style(style)
				.value(words ?? "")
		case "select":
			return h.select
				.key(key)
				.attrs(all)
				.style(style)
				.children(
					control._tag === "Select"
						? h.option.attrs({ selected: "" }).children(control.value)
						: undefined,
				)
		case "input":
			return h.input
				.key(key)
				.attrs({
					...all,
					value: words,
					checked: "checked" in control && control.checked ? "" : undefined,
				})
				.style(style)
	}
}
