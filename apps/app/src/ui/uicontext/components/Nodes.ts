// What an event's target or a node of the page is, asked of the node itself: a class test would miss
// a node made in another window, and a host with no page has no such classes at all.

/** Whether an event's target is an element, which `closest` can read up from (a text node is not). */
export const isElement = (target: EventTarget | null): target is Element =>
	target !== null && "closest" in target

/** Whether an event's target is part of the page, and not the window or a request. */
export const isNode = (target: EventTarget | null): target is Node =>
	target !== null && "nodeType" in target

/** Whether it is an element of the page's own markup, and not a drawing's: it has a box, a style and focus. */
export const isHtmlElement = (target: EventTarget | null): target is HTMLElement =>
	isElement(target) && target.namespaceURI === "http://www.w3.org/1999/xhtml"

/** Whether it is the element of this name: `isTag(target, "input")`. */
export const isTag = <const Tag extends keyof HTMLElementTagNameMap>(
	target: EventTarget | null,
	tag: Tag,
): target is HTMLElementTagNameMap[Tag] => isHtmlElement(target) && target.localName === tag

/** Whether it is a shape of a drawing, which the browser can measure the box of. */
export const isSvgGraphics = (target: EventTarget | null): target is SVGGraphicsElement =>
	isElement(target) && "getBBox" in target
