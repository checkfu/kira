/** The element an event was sent to; nothing when it was sent to no element, as to the window. */
export const elementOf = (target: EventTarget | null): Element | undefined =>
	target !== null && isElement(target) ? target : undefined

const isElement = (target: EventTarget): target is Element => "closest" in target
