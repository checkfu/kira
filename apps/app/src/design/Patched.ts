import { isElement } from "../ui/uicontext/components/Nodes.ts"

// What a played frame's page holds, changed to what the design draws now without drawing it again:
// a layer still there keeps its element, and with it its scroll, its focus and what was typed.

/** What an element is known by from one drawing to the next: the layer it draws, if it draws one. */
const layerOf = (node: Node): string | null =>
	isElement(node) ? node.getAttribute("data-layer") : null

/** Whether what is there can go on as `wanted`: the same layer or neither's, and the same kind of node. */
const goesOnAs = (there: Node, wanted: Node) =>
	there.nodeName === wanted.nodeName && layerOf(there) === layerOf(wanted)

const attributesAs = (there: Element, wanted: Element) => {
	for (const name of there.getAttributeNames()) {
		if (!wanted.hasAttribute(name)) {
			there.removeAttribute(name)
		}
	}
	for (const { name, value } of wanted.attributes) {
		if (there.getAttribute(name) !== value) {
			there.setAttribute(name, value)
		}
	}
}

/** What `into` holds, made what `wanted` holds. */
export const patched = (into: Node, wanted: Node) => {
	const document = into.ownerDocument
	const layers = new Set([...wanted.childNodes].map(layerOf))
	// what is gone goes first, so what stays is not moved around it: an element moved loses its focus
	let there = into.firstChild
	while (there !== null) {
		const after = there.nextSibling
		const layer = layerOf(there)
		if (layer !== null && !layers.has(layer)) {
			there.remove()
		}
		there = after
	}
	let at = into.firstChild
	for (const next of wanted.childNodes) {
		let found = at
		while (found !== null && !goesOnAs(found, next)) {
			found = found.nextSibling
		}
		if (found === null) {
			into.insertBefore(document?.importNode(next, true) ?? next, at)
			continue
		}
		if (found === at) {
			at = at.nextSibling
		} else {
			into.insertBefore(found, at)
		}
		if (isElement(found) && isElement(next)) {
			attributesAs(found, next)
			patched(found, next)
		} else if (found.nodeValue !== next.nodeValue) {
			found.nodeValue = next.nodeValue
		}
	}
	while (at !== null) {
		const after = at.nextSibling
		at.remove()
		at = after
	}
}
