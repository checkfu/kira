// A server-rendered page shows each editor's blocks before its code runs. A press and the keys
// typed there in that time are kept: `catchEarlyInput` (inlined in the page's head, before any
// module) puts a caret where the person pressed, holds what they type, and the editor, once live,
// puts the caret in the same place and writes what was held (`EarlyInput`).

import type { EarlyInput, EarlyPoint } from "./EditorEarly.core.ts"

export type { EarlyEdit, EarlyInput, EarlyPoint } from "./EditorEarly.core.ts"

/** The page's global object, as far as it keeps what was typed in the editors' first copies. */
export type EarlyGlobal = object & { __editorEarlyInput?: EarlyInput | undefined }

/**
 * Catches presses and typing in editors' first copies (`[data-editor-static]`) until each is live.
 * Self-contained, so it can run as an inline script: `(${catchEarlyInput})()`.
 */
export function catchEarlyInput() {
	const COPY = "[data-editor-static]"
	const ELEMENT = 1
	const isElement = (node: Node): node is Element => node.nodeType === ELEMENT
	// presses and typing land on elements, never on text
	const isElementTarget = (target: EventTarget | null): target is Element =>
		target !== null && "nodeType" in target && target.nodeType === ELEMENT
	const w: EarlyGlobal = globalThis
	const copyOf = (node: Node | null): HTMLElement | null => {
		const el = node === null ? null : isElement(node) ? node : node.parentElement
		return el?.closest<HTMLElement>(COPY) ?? null
	}
	// the caret as a block and the count of the text before it; hidden glyphs aren't text
	const point = (): EarlyPoint | null => {
		const sel = document.getSelection()
		if (sel === null || sel.rangeCount === 0 || copyOf(sel.focusNode) === null) {
			return null
		}
		const node = sel.focusNode
		if (node === null) {
			return null
		}
		const blockEl = (isElement(node) ? node : node.parentElement)?.closest<HTMLElement>(
			"[data-block]",
		)
		const block = blockEl?.dataset.block
		if (blockEl === undefined || blockEl === null || block === undefined) {
			return null
		}
		const range = document.createRange()
		range.selectNodeContents(blockEl)
		range.setEnd(node, sel.focusOffset)
		let offset = 0
		const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
		for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
			if (
				!range.intersectsNode(text) ||
				(text.parentElement?.closest("[aria-hidden=true]") ?? null) !== null
			) {
				continue
			}
			const value = text.nodeValue ?? ""
			offset += text === node ? sel.focusOffset : value.length
		}
		return { block, offset }
	}
	const stateFor = (copy: HTMLElement) => {
		const editor = copy.dataset.editorStatic ?? ""
		const held = w.__editorEarlyInput
		if (held !== undefined && held.editor === editor && !held.taken) {
			return held
		}
		const fresh: EarlyInput = { editor, at: null, edits: [], taken: false }
		w.__editorEarlyInput = fresh
		return fresh
	}
	const stop = () => {
		document.removeEventListener("pointerdown", press, true)
		document.removeEventListener("beforeinput", type, true)
		document.removeEventListener("selectionchange", moved)
	}
	function press(event: Event) {
		if (w.__editorEarlyInput?.taken === true) {
			return stop()
		}
		const copy = copyOf(isElementTarget(event.target) ? event.target : null)
		if (copy === null) {
			return
		}
		stateFor(copy)
		// a caret shows where the press lands; what's typed is held, not written into this copy
		copy.contentEditable = "true"
		copy.spellcheck = false
		copy.style.outline = "none"
	}
	function moved() {
		const held = w.__editorEarlyInput
		if (held === undefined || held.taken) {
			return
		}
		const at = point()
		if (at !== null) {
			held.at = at
		}
	}
	function type(input: InputEvent) {
		const held = w.__editorEarlyInput
		const copy = copyOf(isElementTarget(input.target) ? input.target : null)
		if (held === undefined || held.taken || copy === null) {
			return
		}
		input.preventDefault()
		const at = point() ?? held.at
		const kind = input.inputType
		if (
			kind === "insertText" ||
			kind === "insertReplacementText" ||
			kind === "insertFromPaste" ||
			kind === "insertFromDrop"
		) {
			const text = input.data ?? input.dataTransfer?.getData("text/plain") ?? ""
			if (text !== "") {
				held.edits.push({ kind: "text", text, at })
			}
		} else if (kind === "insertParagraph" || kind === "insertLineBreak") {
			held.edits.push({ kind: "enter", at })
		} else if (kind === "deleteContentBackward") {
			held.edits.push({ kind: "back", at })
		}
	}
	document.addEventListener("pointerdown", press, true)
	document.addEventListener("beforeinput", type, true)
	document.addEventListener("selectionchange", moved)
}
