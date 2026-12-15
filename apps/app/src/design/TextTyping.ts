import type { Part, Rich } from "@kira/board/Runs"
import { elementOf } from "./Targets.ts"
import { markPart, partPicked, richIn } from "./TextDom.ts"
import type { TextMark } from "./TextMarks.ts"

/**
 * What a text being typed in says as it is typed: its words at each key, the part of them picked,
 * a mark asked for with the keys, and its words again when the typing ends.
 *
 * It ends when the caret leaves, but for one case: with part of the words picked, the caret may go
 * to the inspector to style that part. The part is shown as picked meanwhile, and the typing ends
 * once the caret, or a press, goes anywhere else.
 */
export interface TypingTo {
	readonly closed: (rich: Rich) => void
	readonly typed: (rich: Rich) => void
	readonly picked: (part: Part) => void
	readonly marked: (mark: TextMark) => void
}

/**
 * The keys that mark the words picked. The page's own ⌘B is for texts picked whole: it is not
 * heard in a text being typed in. SEEN: ⌘B on a word picked did nothing, left to the page.
 */
export const MARK_KEYS: ReadonlyMap<string, TextMark> = new Map([
	["b", "bold"],
	["i", "italic"],
	["u", "underline"],
])

/** The inspector, and what one of its fields opens over the page: a menu, a picker, a dialog. */
const STYLES_TEXT =
	'[data-styles-text], [popover], dialog, [role="dialog"], [role="menu"], [role="listbox"]'

const stylesText = (target: EventTarget | null): boolean =>
	(elementOf(target)?.closest(STYLES_TEXT) ?? null) !== null

/** Where the caret is: in the text, or away styling the part of it picked. */
type Caret = { readonly _tag: "Here" } | { readonly _tag: "Styling" }
const HERE: Caret = { _tag: "Here" }
const STYLING: Caret = { _tag: "Styling" }

/**
 * Ends the typing in a text. The caret goes to the canvas, which hears its keys only while it has
 * it: left on the page, the next Backspace or arrow would go nowhere. The text hears the caret
 * leave, and says what it holds.
 */
export const leaveText = (node: HTMLElement): void => {
	const canvas = node.closest<HTMLElement>('[role="application"]')
	if (canvas === null) {
		node.blur()
	} else {
		canvas.focus({ preventScroll: true })
	}
}

/** Hears the typing in a text's element, from when it is given the caret; answers how to stop. */
export const hearTyping = (node: HTMLElement, to: TypingTo): (() => void) => {
	let caret: Caret = HERE
	let part: Part = { from: 0, to: 0 }
	// a press on a button moves no caret in some browsers: where it landed says where it went
	let pressedStyles = false
	const close = () => {
		caret = HERE
		markPart(node, null)
		to.closed(richIn(node))
	}
	const onKey = (event: KeyboardEvent) => {
		event.stopPropagation()
		const mark =
			(event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
				? MARK_KEYS.get(event.key.toLowerCase())
				: undefined
		if (mark !== undefined) {
			event.preventDefault()
			to.marked(mark)
			return
		}
		// Escape leaves the text as ⌘Enter does, keeping what was typed: words written and then
		// lost to the key that ends the writing are the surprise; ⌘Z takes them back
		if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
			event.preventDefault()
			leaveText(node)
		}
	}
	const onBlur = (event: FocusEvent) => {
		const styling =
			part.from < part.to &&
			(stylesText(event.relatedTarget) || (event.relatedTarget === null && pressedStyles))
		if (styling) {
			caret = STYLING
			markPart(node, part)
		} else {
			close()
		}
	}
	const onFocus = () => {
		caret = HERE
		markPart(node, null)
	}
	const onElsewhere = (event: Event) => {
		const styles = stylesText(event.target)
		if (event.type === "pointerdown") {
			pressedStyles = styles
		}
		const target = elementOf(event.target)
		const inside = target !== undefined && node.contains(target)
		if (caret._tag === "Styling" && !styles && !inside) {
			close()
		}
	}
	// what is picked in a field of the inspector is not the text's: the part stays picked
	const onPick = () => {
		const now = partPicked(node)
		if (now !== null && (now.from !== part.from || now.to !== part.to)) {
			part = now
			to.picked(now)
		}
	}
	const onInput = () => to.typed(richIn(node))
	document.addEventListener("selectionchange", onPick)
	document.addEventListener("pointerdown", onElsewhere, true)
	document.addEventListener("focusin", onElsewhere)
	node.addEventListener("focus", onFocus)
	node.addEventListener("keydown", onKey)
	node.addEventListener("blur", onBlur)
	node.addEventListener("input", onInput)
	return () => {
		markPart(node, null)
		document.removeEventListener("selectionchange", onPick)
		document.removeEventListener("pointerdown", onElsewhere, true)
		document.removeEventListener("focusin", onElsewhere)
		node.removeEventListener("focus", onFocus)
		node.removeEventListener("keydown", onKey)
		node.removeEventListener("blur", onBlur)
		node.removeEventListener("input", onInput)
	}
}
