import { turnOf } from "./Turn.ts"

// How an element drawn on the stage lies there, read off the page.

export const isHtml = (element: Element): element is HTMLElement => "offsetWidth" in element

/** How a layer lies on the stage: its size before any turn, and its turn with its frames'. */
export const lieOf = (stage: Element, element: Element) => {
	const zoom = Number(stage.getAttribute("data-zoom") ?? "1") || 1
	let turn = 0
	for (
		let each: Element | null = element;
		each !== null && each !== stage;
		each = each.parentElement
	) {
		turn += turnOf(getComputedStyle(each).rotate)
	}
	const rect = element.getBoundingClientRect()
	const own = isHtml(element)
		? { width: element.offsetWidth * zoom, height: element.offsetHeight * zoom }
		: { width: rect.width, height: rect.height }
	return {
		width: Math.round(own.width * 100) / 100,
		height: Math.round(own.height * 100) / 100,
		turn,
	}
}
