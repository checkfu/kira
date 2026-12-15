import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import { isElement, isHtmlElement } from "./Nodes.ts"

// Text cut short with "…" shows whole on hover. One listener on the document gives such text a title
// while the pointer is over it, and only while it is cut short, so text that fits never gets a
// tooltip. Pieces that truncate import this module; it installs itself once, in a browser.

const given = new WeakSet<Element>()

/** The element under the pointer, or one of its near ancestors, whose text ends in an ellipsis. */
const cutShort = (target: Element | null): HTMLElement | undefined => {
	let el = target
	for (let depth = 0; isHtmlElement(el) && depth < 4; depth++, el = el.parentElement) {
		const style = getComputedStyle(el)
		const ellipsis = style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1
		const clamped =
			style.webkitLineClamp !== "none" &&
			style.webkitLineClamp !== "" &&
			el.scrollHeight > el.clientHeight + 1
		if (ellipsis || clamped) {
			return el
		}
	}
	return undefined
}

// Reading styles and sizes on every pointerover forced a layout each time rows slid under a still
// pointer, as in a scrolling list. The check waits until the pointer has rested a moment.
const REST_MS = 120
let resting: ReturnType<typeof setTimeout> | undefined
let under: Element | null = null

const over = (event: Event) => {
	under = isElement(event.target) ? event.target : null
	if (resting !== undefined) {
		clearTimeout(resting)
	}
	resting = setTimeout(rested, REST_MS)
}

const rested = () => {
	resting = undefined
	if (under === null || !under.isConnected || !under.matches(":hover")) {
		return
	}
	const el = cutShort(under)
	// a title of its own, or around it, already says it
	if (el === undefined || el.closest("[title]") !== null) {
		return
	}
	const text = (el.textContent ?? "").replaceAll(/\s+/gu, " ").trim()
	if (text === "") {
		return
	}
	el.title = text
	given.add(el)
}

const out = (event: Event) => {
	for (let el = isElement(event.target) ? event.target : null; el !== null; el = el.parentElement) {
		if (given.has(el)) {
			el.removeAttribute("title")
			given.delete(el)
		}
	}
}

const key = Symbol.for("uicontext/truncated-title")
if (typeof document !== "undefined" && !(key in document)) {
	Object.defineProperty(document, key, { value: true })
	document.addEventListener("pointerover", over, { passive: true })
	document.addEventListener("pointerout", out, { passive: true })
}

const cell = stylex.create({
	// the label gives way, down to nothing; icons and keys beside it keep their size. Its line is as
	// tall as its letters, and cutting it short cut the tails off "g" and "y" too: the padding is
	// room for them, and the margin takes it back, so the control is no taller
	text: {
		minInlineSize: 0,
		paddingBlock: 4,
		marginBlock: -4,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
})

// A builder of this class puts each text child in a cell that can shrink. Effect UI copies a builder
// with its class, so every `.attrs`, `.on` and `.children` after `labelCell` keeps it.
const textCell = new Html.Element<never>("span").attrs(sx(cell.text))

class LabelCell<Msg, R, E, Node, Tag extends string> extends Html.Element<Msg, R, E, Node, Tag> {
	override children<This, const C extends ReadonlyArray<View.Input<Msg, unknown>>>(
		this: This,
		...inputs: C
	): View.WithRequirements<This, View.Requirements<C[number]>> {
		// a cell asks for what its text does, nothing: what the children need is what was given
		return super.children(
			...inputs.map((input) =>
				typeof input === "string" || typeof input === "number"
					? textCell.children(String(input))
					: input,
			),
		) as View.WithRequirements<This, View.Requirements<C[number]>>
	}
}

/**
 * The builder, with its text children each in a cell that ends in "…" when the element has less room
 * than its text (a button, a badge). The text stays whole in the element's name, and shows on hover.
 */
export const labelCell = <B extends object>(builder: B): B =>
	Object.assign(Object.create(LabelCell.prototype) as B, builder)
