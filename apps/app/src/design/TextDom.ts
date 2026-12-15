import { piecesOf, richOf } from "@kira/board/Runs"
import type { Part, Piece, Rich } from "@kira/board/Runs"
import { Option, Schema } from "effect"

/**
 * A text's words in the element they are typed in: read out of it with how each part is drawn,
 * put back in it when a part is drawn another way, and the part of them picked, in letters.
 *
 * Each part drawn differently is one span that says what it holds in `data-run`: the browser
 * writes a style back in its own words (a color as rgb), which would read as a change.
 */

const RUN = "data-run"
const Held = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))
const heldOf = Schema.decodeUnknownOption(Held)
const writeHeld = Schema.encodeSync(Held)

/** What the span of a part carries, for its words to be read back with how they are drawn. */
export const runAttrs = (styles: ReadonlyMap<string, string>) => ({
	[RUN]: writeHeld(Object.fromEntries(styles)),
})

/** A run of letters in the element, or a line's break. */
interface Stretch extends Piece {
	readonly node: Text | HTMLBRElement
}

const isText = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE
const isBreak = (node: Node): node is HTMLBRElement => node.nodeName === "BR"

const stretchesIn = (root: Node): ReadonlyArray<Stretch> => {
	const found: Array<Stretch> = []
	const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
	for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
		if (!(isText(node) || isBreak(node))) {
			continue
		}
		const held = heldOf(node.parentElement?.closest(`[${RUN}]`)?.getAttribute(RUN) ?? "{}")
		found.push({
			node,
			text: isText(node) ? node.data : "\n",
			styles: new Map(Object.entries(Option.getOrElse(held, () => ({})))),
		})
	}
	return found
}

/** The words an element holds, and how parts of them are drawn. */
export const richIn = (node: HTMLElement): Rich => richOf(stretchesIn(node))

/** How many letters of `node` come before a place in it. */
const lettersTo = (node: HTMLElement, place: Node, offset: number): number => {
	const range = document.createRange()
	range.selectNodeContents(node)
	range.setEnd(place, offset)
	return stretchesIn(range.cloneContents()).reduce((count, each) => count + each.text.length, 0)
}

/** The part of the element's words picked now; null while what is picked is not all in it. */
export const partPicked = (node: HTMLElement): Part | null => {
	const selection = globalThis.getSelection()
	if (selection === null || selection.rangeCount === 0) {
		return null
	}
	const range = selection.getRangeAt(0)
	return node.contains(range.startContainer) && node.contains(range.endContainer)
		? {
				from: lettersTo(node, range.startContainer, range.startOffset),
				to: lettersTo(node, range.endContainer, range.endOffset),
			}
		: null
}

/** A part of the element's words as the browser picks one. */
const rangeOf = (node: HTMLElement, part: Part): Range => {
	const range = document.createRange()
	range.selectNodeContents(node)
	let at = 0
	let started = false
	for (const { node: each, text } of stretchesIn(node)) {
		const end = at + text.length
		// it starts in the stretch after a seam and ends in the one before it
		if (!started && (part.from < end || part.from === part.to) && part.from <= end) {
			started = true
			if (isText(each)) {
				range.setStart(each, part.from - at)
			} else {
				range.setStartBefore(each)
			}
		}
		if (part.to <= end) {
			if (isText(each)) {
				range.setEnd(each, part.to - at)
			} else if (part.to === end) {
				range.setEndAfter(each)
			} else {
				range.setEndBefore(each)
			}
			break
		}
		at = end
	}
	return range
}

const MARK = "design-text-part"

/**
 * Shows a part of the words as picked while the caret is elsewhere, in a field that styles it;
 * null stops showing one. A browser that can't highlight shows nothing.
 */
export const markPart = (node: HTMLElement, part: Part | null): void => {
	if (!("highlights" in CSS)) {
		return
	}
	if (part === null) {
		CSS.highlights.delete(MARK)
		return
	}
	if (!CSS.highlights.has(MARK)) {
		const sheet = new CSSStyleSheet()
		sheet.replaceSync(
			`::highlight(${MARK}) { background-color: color-mix(in srgb, Highlight 60%, transparent) }`,
		)
		if (!document.adoptedStyleSheets.some((each) => each.cssRules[0]?.cssText.includes(MARK))) {
			document.adoptedStyleSheets.push(sheet)
		}
	}
	CSS.highlights.set(MARK, new Highlight(rangeOf(node, part)))
}

/**
 * Draws the words of the text being typed another way, keeping the part picked as it was. Words
 * the page has not heard of yet are left as they are: they are said next, and drawn then.
 */
export const drawText = (layer: string, rich: Rich, part: Part | null): void => {
	const node = document.querySelector<HTMLElement>(
		`[contenteditable][data-layer="${CSS.escape(layer)}"]`,
	)
	if (node === null || richIn(node).content !== rich.content) {
		return
	}
	node.replaceChildren(
		...piecesOf(rich).map(({ text, styles }) => {
			if (styles.size === 0) {
				return document.createTextNode(text)
			}
			const span = document.createElement("span")
			for (const [name, value] of Object.entries(runAttrs(styles))) {
				span.setAttribute(name, value)
			}
			for (const [prop, value] of styles) {
				span.style.setProperty(prop, value)
			}
			span.textContent = text
			return span
		}),
	)
	if (part === null) {
		return
	}
	if (document.activeElement === node) {
		const range = rangeOf(node, part)
		globalThis
			.getSelection()
			?.setBaseAndExtent(
				range.startContainer,
				range.startOffset,
				range.endContainer,
				range.endOffset,
			)
	} else {
		markPart(node, part)
	}
}
